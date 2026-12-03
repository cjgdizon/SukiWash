import { formatSqlTime, WEEKDAY_NAMES } from '@/lib/api';
import { formatDuration, formatManilaTime, formatPhp } from '@/lib/format';
import type { CatalogData, JobTrackerRow } from '@/lib/types';

export interface OfflineFaqAnswer {
  reply: string;
  links?: Array<{ label: string; to: string }>;
}

const STATUS_PLAIN: Record<string, string> = {
  waiting: 'checked in and waiting for an open bay',
  in_progress: 'currently in the wash bay',
  ready_for_pickup: 'ready for pickup at the counter',
  completed: 'completed and released',
};

/**
 * Instant offline FAQ matcher powered by the already-loaded catalog and customer tracker.
 * Returns null when the question needs the live `chatbot-query` Edge Function.
 */
export function matchOfflineFaq(params: {
  question: string;
  catalog: CatalogData | undefined;
  isSignedIn: boolean;
  activeTracker?: JobTrackerRow | null;
}): OfflineFaqAnswer | null {
  const q = params.question.trim().toLowerCase();
  const { catalog, isSignedIn, activeTracker } = params;

  // 1. Where's my car / status
  if (
    q.includes("where's my car") ||
    q.includes('where is my car') ||
    q.includes('wash status') ||
    q.includes('my car status') ||
    q.includes('track my wash') ||
    q.includes('ready yet')
  ) {
    if (!isSignedIn) {
      return {
        reply: 'Sign in to your customer account to view live bay status, assigned attendant, and estimated pickup time on your ticket.',
        links: [{ label: 'Sign in', to: '/login' }],
      };
    }
    if (activeTracker) {
      const stage = STATUS_PLAIN[activeTracker.status] ?? activeTracker.status;
      const eta = activeTracker.estimated_pickup_at
        ? ` Estimated finish is around ${formatManilaTime(activeTracker.estimated_pickup_at)}.`
        : '';
      const att = activeTracker.attendant_display_name
        ? ` Attendant: ${activeTracker.attendant_display_name}.`
        : '';
      return {
        reply: `Your vehicle is ${stage}.${att}${eta}`,
        links: [{ label: 'Open live tracker', to: '/bookings' }],
      };
    }
    return {
      reply: 'You have no active wash in progress right now. Open My bookings to check upcoming tickets or book a new bay.',
      links: [
        { label: 'My bookings', to: '/bookings' },
        { label: 'Book a wash', to: '/bookings/new' },
      ],
    };
  }

  // 2. Operating hours
  if (
    q.includes('opening hours') ||
    q.includes('open') ||
    q.includes('close') ||
    q.includes('schedule') ||
    q.includes('what time') ||
    q.includes('hours')
  ) {
    if (!catalog || catalog.hours.length === 0) {
      return {
        reply: 'SukiWash is open daily, Monday to Sunday, 7:00 AM to 7:00 PM (Asia/Manila).',
        links: [{ label: 'Book a slot', to: '/bookings/new' }],
      };
    }
    const lines = catalog.hours.map((h) => {
      const day = WEEKDAY_NAMES[h.weekday] ?? `Day ${h.weekday}`;
      return h.is_closed
        ? `${day}: Closed`
        : `${day}: ${formatSqlTime(h.opens_at)} to ${formatSqlTime(h.closes_at)}`;
    });
    const activeBays = catalog.bays.filter((b) => b.is_active).length;
    return {
      reply: `SukiWash hours (${catalog.settings?.timezone ?? 'Asia/Manila'}, ${activeBays} active ${activeBays === 1 ? 'bay' : 'bays'}):\n${lines.join('\n')}`,
      links: [{ label: 'Book a slot', to: '/bookings/new' }],
    };
  }

  // 3. Cancel or reschedule rules
  if (
    q.includes('cancel') ||
    q.includes('reschedule') ||
    q.includes('late') ||
    q.includes('no-show') ||
    q.includes('no show') ||
    q.includes('cutoff')
  ) {
    const cutoff = catalog?.settings?.cancel_cutoff_minutes ?? 120;
    const grace = catalog?.settings?.late_grace_minutes ?? 15;
    return {
      reply: `You can reschedule or cancel a confirmed booking up to ${formatDuration(cutoff)} before your slot from My bookings. Arrivals have a ${grace}-minute grace window before the counter can mark a no-show. This helper is read-only and cannot change bookings for you.`,
      links: [{ label: 'Manage my bookings', to: '/bookings' }],
    };
  }

  // 4. How booking works / walk-ins
  if (
    q.includes('how booking works') ||
    q.includes('how to book') ||
    q.includes('walk-in') ||
    q.includes('walk in') ||
    q.includes('qr')
  ) {
    return {
      reply:
        'Pick your saved car, choose a wash package and any add-ons, then pick an open 30-minute bay slot. You get a ticket with a QR code plus email and SMS confirmation. Show the QR at the counter on arrival. Walk-ins are also accepted whenever a bay has enough gap before the next booking.',
      links: [
        { label: 'Book a wash', to: '/bookings/new' },
        { label: 'Browse packages', to: '/catalog' },
      ],
    };
  }

  // 5. Prices for my car / packages / rates
  if (
    q.includes('prices for my car') ||
    q.includes('price') ||
    q.includes('how much') ||
    q.includes('rates') ||
    q.includes('package') ||
    q.includes('packages') ||
    q.includes('add-on') ||
    q.includes('addon')
  ) {
    if (!catalog || catalog.services.length === 0) return null;

    const activeTypes = catalog.vehicleTypes.filter((vt) => vt.is_active);
    const matchedType = activeTypes.find((vt) => q.includes(vt.name.toLowerCase()));
    const activeServices = catalog.services.filter((s) => s.is_active);

    if (matchedType) {
      const lines = activeServices
        .map((svc) => {
          const p = catalog.prices.find(
            (pr) => pr.service_id === svc.service_id && pr.vehicle_type_id === matchedType.vehicle_type_id,
          );
          if (!p) return null;
          return `${svc.name} (${svc.kind === 'package' ? 'Package' : 'Add-on'}): ${formatPhp(p.price)}, ${formatDuration(p.duration_minutes)}`;
        })
        .filter(Boolean);

      if (lines.length > 0) {
        return {
          reply: `${matchedType.name} rates at SukiWash:\n${lines.join('\n')}`,
          links: [
            { label: 'Full price list', to: '/catalog' },
            { label: 'Book a wash', to: '/bookings/new' },
          ],
        };
      }
    }

    // General overview across vehicle types
    const packages = activeServices.filter((s) => s.kind === 'package');
    const summaryLines = packages.map((pkg) => {
      const pkgPrices = catalog.prices
        .filter((p) => p.service_id === pkg.service_id)
        .map((p) => Number(p.price));
      if (pkgPrices.length === 0) return `${pkg.name}`;
      const min = Math.min(...pkgPrices);
      const max = Math.max(...pkgPrices);
      const range = min === max ? formatPhp(min) : `${formatPhp(min)} to ${formatPhp(max)}`;
      return `${pkg.name}: ${range}`;
    });

    const typeNames = activeTypes.map((vt) => vt.name).join(', ');
    return {
      reply: `Active wash packages (prices depend on vehicle type: ${typeNames}):\n${summaryLines.join('\n')}\nAsk for a specific vehicle type like "Sedan prices" or open the catalog for add-ons and inclusions.`,
      links: [{ label: 'Open price catalog', to: '/catalog' }],
    };
  }

  return null;
}
