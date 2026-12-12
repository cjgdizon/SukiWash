import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ProtectedRoute } from '@/components/suki/protected-route';
import { VisitorTracker } from '@/components/suki/visitor-tracker';
import { ThemeProvider } from '@/components/theme-provider';
import { ToastProvider } from '@/components/ui/toast';
import { AuthProvider } from '@/lib/auth';
import { CatalogPage } from '@/pages/CatalogPage';
import { HomePage } from '@/pages/HomePage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SignupPage } from '@/pages/SignupPage';
import { StylePreviewPage } from '@/pages/StylePreviewPage';

const VehiclesPage = lazy(() =>
  import('@/pages/customer/VehiclesPage').then((m) => ({ default: m.VehiclesPage })),
);
const BookWashPage = lazy(() =>
  import('@/pages/customer/BookWashPage').then((m) => ({ default: m.BookWashPage })),
);
const BookingsPage = lazy(() =>
  import('@/pages/customer/BookingsPage').then((m) => ({ default: m.BookingsPage })),
);
const NotificationsPage = lazy(() =>
  import('@/pages/customer/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const CashierBoardPage = lazy(() =>
  import('@/pages/cashier/CashierBoardPage').then((m) => ({ default: m.CashierBoardPage })),
);
const AttendantHomePage = lazy(() =>
  import('@/pages/attendant/AttendantHomePage').then((m) => ({ default: m.AttendantHomePage })),
);
const OwnerReportsPage = lazy(() =>
  import('@/pages/owner/OwnerReportsPage').then((m) => ({ default: m.OwnerReportsPage })),
);
const OwnerSettingsPage = lazy(() =>
  import('@/pages/owner/OwnerSettingsPage').then((m) => ({ default: m.OwnerSettingsPage })),
);
const OwnerStaffPage = lazy(() =>
  import('@/pages/owner/OwnerStaffPage').then((m) => ({ default: m.OwnerStaffPage })),
);
const OwnerInventoryPage = lazy(() =>
  import('@/pages/owner/OwnerInventoryPage').then((m) => ({ default: m.OwnerInventoryPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});

function RouteFallback() {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-page text-ink-muted gap-2 text-[14px]">
      <Loader2 className="size-4 animate-spin stroke-[1.5]" />
      <span>Loading view</span>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <VisitorTracker />
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  {/* Public */}
                  <Route path="/" element={<HomePage />} />
                  <Route path="/catalog" element={<CatalogPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/signup" element={<SignupPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/style-preview" element={<StylePreviewPage />} />

                  {/* Shared authenticated profile */}
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute allowedRoles={['customer', 'attendant', 'cashier', 'owner']}>
                        <ProfilePage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Customer */}
                  <Route
                    path="/vehicles"
                    element={
                      <ProtectedRoute allowedRoles={['customer']}>
                        <VehiclesPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/bookings"
                    element={
                      <ProtectedRoute allowedRoles={['customer']}>
                        <BookingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/bookings/new"
                    element={
                      <ProtectedRoute allowedRoles={['customer']}>
                        <BookWashPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/notifications"
                    element={
                      <ProtectedRoute allowedRoles={['customer']}>
                        <NotificationsPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Cashier */}
                  <Route
                    path="/cashier"
                    element={
                      <ProtectedRoute allowedRoles={['cashier']}>
                        <CashierBoardPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Attendant */}
                  <Route
                    path="/attendant"
                    element={
                      <ProtectedRoute allowedRoles={['attendant']}>
                        <AttendantHomePage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Owner */}
                  <Route
                    path="/owner"
                    element={
                      <ProtectedRoute allowedRoles={['owner']}>
                        <OwnerReportsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/owner/settings"
                    element={
                      <ProtectedRoute allowedRoles={['owner']}>
                        <OwnerSettingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/owner/staff"
                    element={
                      <ProtectedRoute allowedRoles={['owner']}>
                        <OwnerStaffPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/owner/inventory"
                    element={
                      <ProtectedRoute allowedRoles={['owner']}>
                        <OwnerInventoryPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
