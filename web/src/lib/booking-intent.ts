const STORAGE_KEY = 'sukiwash:pending_booking_redirect';

export function savePendingBookingRedirect(path: string | null | undefined): void {
  if (typeof window === 'undefined' || !path) return;
  if (!path.startsWith('/bookings/new')) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, path);
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

export function readPendingBookingRedirect(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY);
    return value && value.startsWith('/bookings/new') ? value : null;
  } catch {
    return null;
  }
}

export function consumePendingBookingRedirect(): string | null {
  const value = readPendingBookingRedirect();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return value;
}
