import type { ReactNode } from 'react';
import { BarChart3, Boxes, SlidersHorizontal, Users } from 'lucide-react';
import { StaffShell, type StaffNavItem } from '@/components/suki/staff-shell';

const OWNER_NAV: StaffNavItem[] = [
  { to: '/owner', label: 'Reports', icon: <BarChart3 />, end: true },
  { to: '/owner/settings', label: 'Shop and catalog', icon: <SlidersHorizontal /> },
  { to: '/owner/staff', label: 'Staff accounts', icon: <Users /> },
  { to: '/owner/inventory', label: 'Inventory', icon: <Boxes /> },
];

export function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <StaffShell roleLabel="Owner" navItems={OWNER_NAV} withSidebar>
      <div className="mx-auto max-w-[1440px] px-5 py-6 sm:px-8 sm:py-8">{children}</div>
    </StaffShell>
  );
}
