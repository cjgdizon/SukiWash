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
import { formatFullName } from '@/lib/validation';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  account: AccountRow | null;
  customer: CustomerRow | null;
  role: UserRole | null;
  loading: boolean;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<AccountRow | null>;
  signUpCustomer: (params: {
    email: string;
    password: string;
    surname: string;
    firstName: string;
    phone: string;
    captchaToken?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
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
    const client = supabase;
    if (!client) {
      setLoading(false);
      return;
    }

    let active = true;
    client.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const initialSession = data.session;
      if (initialSession) {
        const tokenExpired =
          typeof initialSession.expires_at === 'number' &&
          initialSession.expires_at * 1000 <= Date.now();
        const { data: sessionActive, error: activeErr } = tokenExpired
          ? { data: false, error: null }
          : await client.rpc('is_session_active');
        if (tokenExpired || (!activeErr && sessionActive === false)) {
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
          if (active) {
            clearSessionState();
            setLoading(false);
          }
          return;
        }
      }
      setSession(initialSession);
      await loadAccountAndCustomer(initialSession?.user?.id);
      if (active) setLoading(false);
    });

    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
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
    async (email: string, password: string, captchaToken?: string) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
        options: captchaToken ? { captchaToken } : undefined,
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
      surname,
      firstName,
      phone,
      captchaToken,
    }: {
      email: string;
      password: string;
      surname: string;
      firstName: string;
      phone: string;
      captchaToken?: string;
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const cleanSurname = surname.trim();
      const cleanFirstName = firstName.trim();
      const formattedName = formatFullName(cleanSurname, cleanFirstName);
      const cleanPhone = phone.trim();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          captchaToken,
          data: {
            surname: cleanSurname,
            first_name: cleanFirstName,
            full_name: formattedName,
            display_name: formattedName,
            phone: cleanPhone,
          },
        },
      });
      if (error) throw error;
      // Supabase returns an obfuscated user with empty identities[] when the email already exists
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error('EMAIL_ALREADY_REGISTERED');
      }
      if (data.session) {
        setSession(data.session);
        await loadAccountAndCustomer(data.user?.id);
      }
    },
    [loadAccountAndCustomer],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      clearSessionState();
    }
  }, [clearSessionState]);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    if (!supabase) return false;
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session) return false;
    setSession(data.session);
    return true;
  }, []);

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
        refreshSession,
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
