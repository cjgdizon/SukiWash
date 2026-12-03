import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Car, Calendar, LogOut, Menu, User, X } from 'lucide-react';
import { BrandMark } from '@/components/suki/brand-mark';
import { ChatbotWidget } from '@/components/suki/chatbot-widget';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { requireSupabase } from '@/lib/api';
import { roleHomePath, useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';

interface PublicShellProps {
  children: ReactNode;
  hideChatbot?: boolean;
}

export function PublicShell({ children, hideChatbot = false }: PublicShellProps) {
  const { user, account, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isCustomer = role === 'customer';
  const isStaff = role === 'cashier' || role === 'attendant' || role === 'owner';

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['unread-notifications-count', user?.id],
    enabled: Boolean(user && isCustomer),
    refetchInterval: 20_000,
    queryFn: async () => {
      const client = requireSupabase();
      const { count } = await client
        .from('notifications')
        .select('notification_id', { count: 'exact', head: true })
        .is('read_at', null);
      return count ?? 0;
    },
  });

  const handleSignOut = async () => {
    await signOut();
    setMobileMenuOpen(false);
    navigate('/');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'rounded-[8px] px-3 py-1.5 text-[14px] font-medium transition-colors duration-150',
      isActive ? 'bg-raised text-ink' : 'text-ink-secondary hover:bg-raised/70 hover:text-ink',
    );

  return (
    <div className="min-h-dvh flex flex-col bg-page text-ink">
      <header className="sticky top-0 z-30 h-16 border-b border-hairline bg-page/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-6">
            <Link to="/" className="shrink-0" aria-label="SukiWash home">
              <BrandMark />
            </Link>

            <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
              <NavLink to="/catalog" className={navLinkClass}>
                Packages
              </NavLink>
              {isCustomer && (
                <>
                  <NavLink to="/bookings" end className={navLinkClass}>
                    My bookings
                  </NavLink>
                  <NavLink to="/vehicles" className={navLinkClass}>
                    My cars
                  </NavLink>
                </>
              )}
              {isStaff && (
                <NavLink to={roleHomePath(role)} className={navLinkClass}>
                  Open {role} view
                </NavLink>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />

            {isCustomer && (
              <Link
                to="/notifications"
                aria-label="Notifications"
                className="relative inline-flex size-9 items-center justify-center rounded-[9px] text-ink-secondary hover:bg-raised hover:text-ink transition-colors duration-150"
              >
                <Bell className="size-4 stroke-[1.5]" />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-accent font-mono text-[10px] font-medium text-accent-foreground">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Link>
            )}

            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                {isCustomer && (
                  <Link to="/bookings/new">
                    <Button variant="primary" size="sm">
                      Book a wash
                    </Button>
                  </Link>
                )}
                <Link
                  to="/profile"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-hairline bg-surface px-2.5 text-[13px] font-medium text-ink hover:bg-raised transition-colors duration-150"
                >
                  <User className="size-3.5 text-ink-muted stroke-[1.5]" />
                  <span className="max-w-[120px] truncate">
                    {account?.display_name ?? 'Account'}
                  </span>
                </Link>
                <Button variant="ghost" size="icon" onClick={handleSignOut} title="Sign out" aria-label="Sign out">
                  <LogOut />
                </Button>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-3">
                <Link
                  to="/login"
                  className="text-[14px] font-medium text-ink-secondary hover:text-ink transition-colors duration-150"
                >
                  Log in
                </Link>
                <Link to="/bookings/new">
                  <Button variant="primary" size="sm">
                    Book a wash
                  </Button>
                </Link>
              </div>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X /> : <Menu />}
            </Button>
          </div>
        </div>

        {/* Mobile menu drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-hairline bg-surface px-5 py-4 space-y-2 shadow-[var(--shadow-float)]">
            <NavLink
              to="/catalog"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[14px] font-medium text-ink hover:bg-raised"
            >
              Packages and prices
            </NavLink>
            {isCustomer && (
              <>
                <NavLink
                  to="/bookings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[14px] font-medium text-ink hover:bg-raised"
                >
                  <Calendar className="size-4 text-ink-muted stroke-[1.5]" />
                  My bookings
                </NavLink>
                <NavLink
                  to="/vehicles"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[14px] font-medium text-ink hover:bg-raised"
                >
                  <Car className="size-4 text-ink-muted stroke-[1.5]" />
                  My cars
                </NavLink>
                <NavLink
                  to="/bookings/new"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center rounded-[9px] bg-accent px-3 py-2.5 text-[14px] font-medium text-accent-foreground"
                >
                  Book a wash
                </NavLink>
              </>
            )}
            {isStaff && (
              <NavLink
                to={roleHomePath(role)}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-[9px] bg-accent px-3 py-2.5 text-[14px] font-medium text-accent-foreground"
              >
                Open {role} view
              </NavLink>
            )}
            <div className="pt-2 border-t border-hairline flex items-center justify-between gap-2">
              {user ? (
                <>
                  <Link
                    to="/profile"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[14px] font-medium text-ink-secondary hover:text-ink"
                  >
                    {account?.display_name ?? 'Profile'}
                  </Link>
                  <Button variant="ghost" size="sm" onClick={handleSignOut}>
                    Sign out
                  </Button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[14px] font-medium text-ink-secondary hover:text-ink"
                  >
                    Log in or staff login
                  </Link>
                  <Link to="/signup" onClick={() => setMobileMenuOpen(false)}>
                    <Button variant="secondary" size="sm">
                      Create account
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {!isSupabaseConfigured && (
        <div
          role="status"
          className="border-b border-warning/30 bg-warning-soft px-5 py-2.5 text-[13px] text-warning"
        >
          <div className="mx-auto max-w-[1440px]">
            Supabase keys are not configured yet. Add <code className="font-mono">SUPABASE_URL</code> and{' '}
            <code className="font-mono">SUPABASE_ANON_KEY</code> to <code className="font-mono">.env.local</code>{' '}
            (or <code className="font-mono">web/.env.local</code>) and restart Vite to load live catalog and logins.
          </div>
        </div>
      )}

      <div className="flex-1">{children}</div>

      <footer className="border-t border-hairline bg-page">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-5 py-6 pb-20 text-[13px] text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:pb-6 sm:pr-24">
          <div className="flex items-center gap-3">
            <BrandMark />
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/catalog" className="hover:text-ink transition-colors duration-150">
              Packages
            </Link>
            <Link to="/bookings/new" className="hover:text-ink transition-colors duration-150">
              Book a wash
            </Link>
            <Link to="/login" className="hover:text-ink transition-colors duration-150">
              Staff login
            </Link>
          </div>
        </div>
      </footer>

      {!hideChatbot && !isStaff && <ChatbotWidget />}
    </div>
  );
}
