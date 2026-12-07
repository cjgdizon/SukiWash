import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  Calendar,
  CalendarPlus,
  Car,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  User,
  X,
} from 'lucide-react';
import { BrandMark } from '@/components/suki/brand-mark';
import { ChatbotWidget } from '@/components/suki/chatbot-widget';
import { SocialIcons } from '@/components/suki/social-icons';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { requireSupabase } from '@/lib/api';
import { roleHomePath, useAuth } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';

interface PublicShellProps {
  children: ReactNode;
  hideChatbot?: boolean;
  /** Hide the mobile bottom tab bar on screens with their own pinned bottom action bar (e.g. BookWashPage). */
  hideMobileNav?: boolean;
}

export function PublicShell({
  children,
  hideChatbot = false,
  hideMobileNav = false,
}: PublicShellProps) {
  const { user, account, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isCustomer = role === 'customer';
  const isStaff = role === 'cashier' || role === 'attendant' || role === 'owner';
  const showMobileBottomNav = !hideMobileNav && !isStaff;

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

  const pillNavLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'rounded-full px-4 py-1.5 text-[13.5px] font-medium transition-all duration-150 ease-[var(--ease-suki)]',
      isActive
        ? 'bg-raised text-ink shadow-[var(--shadow-sm)]'
        : 'text-ink-secondary hover:bg-raised/60 hover:text-ink',
    );

  const mobileTabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[12px] px-1 py-1.5 text-[11px] font-medium transition-colors duration-150',
      isActive ? 'text-accent' : 'text-ink-muted active:bg-raised/70',
    );

  return (
    <div className="min-h-dvh flex flex-col bg-page text-ink">
      <header className="sticky top-0 z-30 border-b border-hairline/70 bg-page/85 backdrop-blur-xl pt-[env(safe-area-inset-top)]">
        <div className="mx-auto grid h-14 md:h-[72px] max-w-[1440px] grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-8">
          {/* Left: Brand */}
          <div className="flex items-center">
            <Link to="/" className="shrink-0 py-1" aria-label="SukiWash home">
              <BrandMark />
            </Link>
          </div>

          {/* Center: Desktop floating frosted pill navigation */}
          <nav
            className="hidden md:inline-flex items-center gap-1 rounded-full border border-hairline bg-surface/90 p-1.5 shadow-[var(--shadow-sm)] backdrop-blur-md"
            aria-label="Primary"
          >
            <NavLink to="/" end className={pillNavLinkClass}>
              Home
            </NavLink>
            <a
              href="/#about"
              className="rounded-full px-4 py-1.5 text-[13.5px] font-medium text-ink-secondary hover:bg-raised/60 hover:text-ink transition-all duration-150 ease-[var(--ease-suki)]"
            >
              About us
            </a>
            <NavLink to="/catalog" className={pillNavLinkClass}>
              Packages
            </NavLink>
            {isCustomer && (
              <>
                <NavLink to="/bookings" end className={pillNavLinkClass}>
                  My bookings
                </NavLink>
                <NavLink to="/vehicles" className={pillNavLinkClass}>
                  My cars
                </NavLink>
              </>
            )}
            {isStaff && (
              <NavLink to={roleHomePath(role)} className={pillNavLinkClass}>
                Open {role} view
              </NavLink>
            )}
          </nav>

          {/* Right: Actions & pill CTA */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2">
            <ThemeToggle />

            {isCustomer && (
              <Link
                to="/notifications"
                aria-label="Notifications"
                className="relative inline-flex size-10 md:size-9 items-center justify-center rounded-full border border-hairline bg-surface/80 text-ink-secondary hover:bg-raised hover:text-ink transition-colors duration-150"
              >
                <Bell className="size-4 stroke-[1.5]" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-accent font-mono text-[10px] font-medium text-accent-foreground">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Link>
            )}

            {user ? (
              <div className="hidden md:flex items-center gap-2">
                {isCustomer && (
                  <Link to="/bookings/new">
                    <Button variant="primary" size="sm" className="rounded-full h-9 px-4">
                      Book now
                      <ArrowRight />
                    </Button>
                  </Link>
                )}
                <Link
                  to="/profile"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium text-ink hover:bg-raised transition-colors duration-150"
                >
                  <User className="size-3.5 text-ink-muted stroke-[1.5]" />
                  <span className="max-w-[110px] truncate">
                    {account?.display_name ?? 'Account'}
                  </span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  onClick={handleSignOut}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut />
                </Button>
              </div>
            ) : (
              <div className="hidden md:flex items-center gap-2.5">
                <Link
                  to="/login"
                  className="rounded-full px-3.5 py-1.5 text-[13.5px] font-medium text-ink-secondary hover:bg-raised/70 hover:text-ink transition-colors duration-150"
                >
                  Log in
                </Link>
                <Link to="/bookings/new">
                  <Button variant="primary" size="sm" className="rounded-full h-9 px-4">
                    Book now
                    <ArrowRight />
                  </Button>
                </Link>
              </div>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="md:hidden size-10 rounded-full"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X /> : <Menu />}
            </Button>
          </div>
        </div>

        {/* Mobile menu drawer (account, sign out, secondary links) */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-hairline bg-surface/98 backdrop-blur-md px-4 py-4 space-y-2 shadow-[var(--shadow-float)]">
            <NavLink
              to="/"
              end
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
            >
              <Home className="size-4 text-ink-muted stroke-[1.5]" />
              Home
            </NavLink>
            <a
              href="/#about"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
            >
              <User className="size-4 text-ink-muted stroke-[1.5]" />
              About us
            </a>
            <NavLink
              to="/catalog"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
            >
              <LayoutGrid className="size-4 text-ink-muted stroke-[1.5]" />
              Packages and prices
            </NavLink>
            {isCustomer && (
              <>
                <NavLink
                  to="/bookings"
                  end
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
                >
                  <Calendar className="size-4 text-ink-muted stroke-[1.5]" />
                  My bookings
                </NavLink>
                <NavLink
                  to="/vehicles"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
                >
                  <Car className="size-4 text-ink-muted stroke-[1.5]" />
                  My cars
                </NavLink>
                <NavLink
                  to="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-ink hover:bg-raised"
                >
                  <User className="size-4 text-ink-muted stroke-[1.5]" />
                  {account?.display_name ?? 'My profile'}
                </NavLink>
              </>
            )}
            {isStaff && (
              <NavLink
                to={roleHomePath(role)}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center justify-center gap-2.5 rounded-full bg-accent px-4 py-2.5 text-[15px] font-medium text-accent-foreground"
              >
                Open {role} view
              </NavLink>
            )}
            <div className="pt-3 border-t border-hairline flex items-center justify-between gap-3">
              {user ? (
                <>
                  <span className="text-[13px] text-ink-muted truncate">
                    Signed in as {account?.display_name ?? 'Account'}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-[40px] rounded-full px-4 shrink-0"
                    onClick={handleSignOut}
                  >
                    <LogOut />
                    Sign out
                  </Button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-hairline bg-page px-4 text-[14px] font-medium text-ink"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/signup"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-accent px-4 text-[14px] font-medium text-accent-foreground"
                  >
                    Create account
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
          className="border-b border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning"
        >
          <div className="mx-auto max-w-[1440px]">
            Supabase keys are not configured yet. Add <code className="font-mono">SUPABASE_URL</code> and{' '}
            <code className="font-mono">SUPABASE_ANON_KEY</code> to <code className="font-mono">.env.local</code>{' '}
            (or <code className="font-mono">web/.env.local</code>) and restart Vite to load live catalog and logins.
          </div>
        </div>
      )}

      <div className="flex-1">{children}</div>

      <footer
        className={cn(
          'border-t border-hairline bg-surface/70',
          showMobileBottomNav && 'pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0',
        )}
      >
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-5 py-8 text-[13.5px] text-ink-muted sm:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <BrandMark />
              <p className="text-[13px] text-ink-secondary">
                1191 Pablo Ocampo Sr. Extension, Brgy. Sta. Cruz, Makati City
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link to="/" className="py-1 hover:text-ink transition-colors duration-150">
                Home
              </Link>
              <a href="/#about" className="py-1 hover:text-ink transition-colors duration-150">
                About us
              </a>
              <Link to="/catalog" className="py-1 hover:text-ink transition-colors duration-150">
                Packages
              </Link>
              <Link to="/bookings/new" className="py-1 hover:text-ink transition-colors duration-150">
                Book a wash
              </Link>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-hairline pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12.5px] text-ink-muted">
              Open daily 7:00 AM to 7:00 PM · Appointments and walk-ins
            </p>
            <SocialIcons />
          </div>
        </div>
      </footer>

      {/* Thumbs-first mobile bottom tab bar for phone customers & guests */}
      {showMobileBottomNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 backdrop-blur-xl px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(22,36,54,0.06)]"
        >
          <div className="mx-auto flex max-w-[500px] items-center justify-around gap-1">
            <NavLink to="/" end className={mobileTabClass}>
              <Home className="size-5 stroke-[1.7]" />
              <span>Home</span>
            </NavLink>

            <NavLink to="/catalog" className={mobileTabClass}>
              <LayoutGrid className="size-5 stroke-[1.7]" />
              <span>Packages</span>
            </NavLink>

            <Link
              to="/bookings/new"
              className="flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-accent-foreground shadow-[var(--shadow-sm)] active:scale-[0.97] transition-transform"
            >
              <CalendarPlus className="size-4 stroke-[1.9]" />
              <span>Book</span>
            </Link>

            {isCustomer ? (
              <>
                <NavLink to="/bookings" end className={mobileTabClass}>
                  <Calendar className="size-5 stroke-[1.7]" />
                  <span>Tickets</span>
                </NavLink>
                <NavLink to="/vehicles" className={mobileTabClass}>
                  <Car className="size-5 stroke-[1.7]" />
                  <span>Cars</span>
                </NavLink>
              </>
            ) : (
              <NavLink to="/login" className={mobileTabClass}>
                <LogIn className="size-5 stroke-[1.7]" />
                <span>Log in</span>
              </NavLink>
            )}
          </div>
        </nav>
      )}

      {!hideChatbot && !isStaff && <ChatbotWidget />}
    </div>
  );
}
