import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { roleHomePath, useAuth } from '@/lib/auth';
import { savePendingBookingRedirect } from '@/lib/booking-intent';
import type { UserRole } from '@/lib/types';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-page text-ink-muted gap-2 text-[14px]">
        <Loader2 className="size-4 animate-spin stroke-[1.5]" />
        <span>Loading session</span>
      </div>
    );
  }

  if (!user) {
    const requestedPath = location.pathname + location.search;
    savePendingBookingRedirect(requestedPath);
    return <Navigate to="/login" replace state={{ from: requestedPath }} />;
  }

  if (!role || !allowedRoles.includes(role)) {
    return <Navigate to={roleHomePath(role)} replace />;
  }

  return <>{children}</>;
}
