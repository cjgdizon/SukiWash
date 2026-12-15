import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AccountRow, CustomerRow, UserRole } from '@/lib/types';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  account: AccountRow | null;
  customer: CustomerRow | null;
  role: UserRole | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<AccountRow | null>;
  signUpCustomer: (params: {
    email: string;
    password: string;
    fullName: string;
    surname?: string;
    firstName?: string;
    phone: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function roleHomePath(role: UserRole | null | undefined): string {
  switch (role) {
    case 'owner':
      return '/owner';
    case 'cashier':
      return '/cashier';
    case 'attendant':
      return '/attendant';
    case 'customer':
      return '/bookings';
    default:
      return '/';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<AccountRow | null>(null);
  const [customer, setCustomer] = useState<CustomerRow | null>(null);
  const [loading, setLoading] = useState(true);

  const clearSessionState = useCallback(
    (clearPrivateQueries = true) => {
      setSession(null);
      setAccount(null);
      setCustomer(null);
      if (clearPrivateQueries) {
        queryClient.removeQueries({
          predicate: (query) => query.queryKey[0] !== 'public-catalog',
        });
      }
    },
    [queryClient],
  );

  const loadAccountAndCustomer = useCallback(async (userId: string | undefined) => {
    if (!supabase || !userId) {
      setAccount(null);
      setCustomer(null);
      return null;
    }

    const { data: acct, error } = await supabase
      .from('accounts')
      .select('*')
      .eq('account_id', userId)
      .maybeSingle();

    if (error || !acct) {
      setAccount(null);
      setCustomer(null);
      return null;
    }

    const typedAccount = acct as AccountRow;
    if (!typedAccount.is_active) {
      await supabase.auth.signOut();
      clearSessionState();
      return typedAccount;
    }
    setAccount(typedAccount);

    if (typedAccount.role === 'customer') {
      const { data: cust } = await supabase
        .from('customers')
        .select('*')
        .eq('account_id', userId)
        .maybeSingle();
      setCustomer((cust as CustomerRow | null) ?? null);
    } else {
      setCustomer(null);
    }

    return typedAccount;
  }, [clearSessionState]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadAccountAndCustomer(data.session?.user?.id);
      if (active) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!nextSession) {
        clearSessionState(event === 'SIGNED_OUT');
        setLoading(false);
        return;
      }
      setSession(nextSession);
      void loadAccountAndCustomer(nextSession.user.id).finally(() => {
        setLoading(false);
      });
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [clearSessionState, loadAccountAndCustomer]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;
      setSession(data.session);
      const acct = await loadAccountAndCustomer(data.user.id);
      if (acct && !acct.is_active) {
        await supabase.auth.signOut();
        throw new Error('This account has been deactivated. Contact the shop owner.');
      }
      return acct;
    },
    [loadAccountAndCustomer],
  );

  const signUpCustomer = useCallback(
    async ({
      email,
      password,
      fullName,
      surname,
      firstName,
      phone,
    }: {
      email: string;
      password: string;
      fullName: string;
      surname?: string;
      firstName?: string;
      phone: string;
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();
      const displayName =
        firstName && surname ? `${firstName.trim()} ${surname.trim()}` : cleanName;
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: cleanName,
            ...(surname ? { surname: surname.trim() } : {}),
            ...(firstName ? { first_name: firstName.trim() } : {}),
            display_name: displayName,
            phone: cleanPhone,
          },
        },
      });
      if (error) throw error;
      if (data.session) {
        setSession(data.session);
        await loadAccountAndCustomer(data.user?.id);
      }
    },
    [loadAccountAndCustomer],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    clearSessionState();
  }, [clearSessionState]);

  const refreshProfile = useCallback(async () => {
    await loadAccountAndCustomer(session?.user?.id);
  }, [loadAccountAndCustomer, session?.user?.id]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        account,
        customer,
        role: account?.role ?? null,
        loading,
        signIn,
        signUpCustomer,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
