import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogOut, User } from 'lucide-react';
import { BrandMark } from '@/components/suki/brand-mark';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

export interface StaffNavItem {
  to: string;
  label: string;
  icon?: ReactNode;
  end?: boolean;
}

interface StaffShellProps {
  roleLabel: string;
  navItems?: StaffNavItem[];
  headerRight?: ReactNode;
  children: ReactNode;
  /** Desktop sidebar layout for Owner; compact topbar for Cashier/Attendant. */
  withSidebar?: boolean;
}

/**
 * Quiet operational shell for Cashier, Attendant, and Owner screens.
 * Never renders the customer chatbot widget.
 */
export function StaffShell({
  roleLabel,
  navItems = [],
  headerRight,
  children,
  withSidebar = false,
}: StaffShellProps) {
  const { account, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  if (withSidebar) {
    return (
      <div className="min-h-dvh flex bg-page text-ink">
        {/* Desktop sidebar (248px) */}
        <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-r border-hairline bg-deep/60">
          <div className="flex h-16 items-center justify-between px-5 border-b border-hairline">
            <Link to="/owner" aria-label="SukiWash owner home">
              <BrandMark />
            </Link>
            <span className="rounded-[5px] bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
              {roleLabel}
            </span>
          </div>

          <nav className="flex-1 p-3 space-y-1" aria-label="Owner navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center gap-2.5 rounded-[8px] px-3 text-[14px] font-medium transition-colors duration-150',
                    isActive
                      ? 'bg-surface text-ink border border-hairline shadow-[var(--shadow-sm)]'
                      : 'text-ink-secondary hover:bg-raised/70 hover:text-ink',
                  )
                }
              >
                {item.icon && <span className="[&_svg]:size-4 [&_svg]:stroke-[1.5] text-ink-muted">{item.icon}</span>}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-hairline p-3 space-y-2">
            <div className="flex items-center justify-between px-2">
              <Link
                to="/profile"
                className="flex items-center gap-2 text-[13px] font-medium text-ink-secondary hover:text-ink truncate"
              >
                <User className="size-4 text-ink-muted stroke-[1.5] shrink-0" />
                <span className="truncate">{account?.display_name ?? roleLabel}</span>
              </Link>
              <ThemeToggle />
            </div>
            <Button variant="ghost" size="sm" onClick={handleSignOut} className="w-full justify-start">
              <LogOut />
              Sign out
            </Button>
          </div>
        </aside>

        {/* Main column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile / tablet topbar for Owner */}
          <header className="lg:hidden sticky top-0 z-30 border-b border-hairline bg-page/95 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between px-4">
              <BrandMark />
              <div className="flex items-center gap-1">
                <ThemeToggle />
                <Link
                  to="/profile"
                  aria-label="Profile"
                  className="inline-flex size-8 items-center justify-center rounded-[8px] text-ink-secondary hover:bg-raised hover:text-ink"
                >
                  <User className="size-4 stroke-[1.5]" />
                </Link>
                <Button variant="ghost" size="icon" onClick={handleSignOut} aria-label="Sign out">
                  <LogOut />
                </Button>
              </div>
            </div>
            <nav className="flex gap-1 overflow-x-auto px-4 pb-2.5" aria-label="Owner sections">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'shrink-0 rounded-[8px] px-3 py-1.5 text-[13px] font-medium',
                      isActive ? 'bg-accent text-accent-foreground' : 'bg-surface text-ink-secondary border border-hairline',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </header>

          <div className="flex-1">{children}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-page text-ink">
      <header className="sticky top-0 z-30 h-15 border-b border-hairline bg-page/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark />
            <span className="rounded-[6px] border border-hairline bg-surface px-2 py-0.5 text-[12px] font-medium text-ink-secondary">
              {roleLabel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {headerRight}
            <ThemeToggle />
            <Link
              to="/profile"
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-hairline bg-surface px-2.5 text-[13px] font-medium text-ink hover:bg-raised"
            >
              <User className="size-3.5 text-ink-muted stroke-[1.5]" />
              <span className="max-w-[110px] truncate">{account?.display_name ?? roleLabel}</span>
            </Link>
            <Button variant="ghost" size="icon" onClick={handleSignOut} title="Sign out" aria-label="Sign out">
              <LogOut />
            </Button>
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
