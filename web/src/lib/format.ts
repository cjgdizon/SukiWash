const PHP_FORMATTER = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PHP_WHOLE_FORMATTER = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const MANILA_TIME_FORMATTER = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const MANILA_DATE_FORMATTER = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const MANILA_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

/** Formats a numeric amount in Philippine Pesos (e.g. ₱1,250.00 or ₱1,250 when decimals=0). */
export function formatPhp(
  amount: number | string | null | undefined,
  options?: { decimals?: 0 | 2 },
): string {
  const num = typeof amount === 'string' ? Number(amount) : (amount ?? 0);
  const whole = options?.decimals === 0;
  if (!Number.isFinite(num)) return whole ? '₱0' : '₱0.00';
  return `₱${(whole ? PHP_WHOLE_FORMATTER : PHP_FORMATTER).format(num)}`;
}

/** Formats an ISO timestamp in Asia/Manila 12-hour clock (e.g. 2:30 PM). */
export function formatManilaTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '--';
  return MANILA_TIME_FORMATTER.format(date);
}

/** Formats an ISO timestamp as a Manila calendar date (e.g. Dec 3, 2026). */
export function formatManilaDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '--';
  return MANILA_DATE_FORMATTER.format(date);
}

/** Formats an ISO timestamp as weekday + short date (e.g. Thu, Dec 3). */
export function formatManilaShortDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '--';
  return MANILA_SHORT_DATE_FORMATTER.format(date);
}

/** Formats duration in minutes cleanly (e.g. 45 min, 1 hr 15 min). */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 min';
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

/** Formats a Philippine plate cleanly with spacing between letters and digits (e.g. ABC 1234). */
export function formatPlate(plate: string): string {
  const clean = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = clean.match(/^([A-Z]{2,3})(\d{3,4})$/);
  if (match) return `${match[1]} ${match[2]}`;
  return plate.trim().toUpperCase();
}
