/**
 * Maps Supabase / PostgreSQL RPC exception codes into plain, actionable copy
 * naming both the problem and what the user can do next.
 */
export function formatRpcError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '';

  if (!raw) return fallback;

  if (raw.includes('SLOT_UNAVAILABLE')) {
    return 'That bay slot was just taken. Pick another open time slot.';
  }
  if (raw.includes('CUTOFF_PASSED')) {
    return 'This booking is within the shop change cutoff. Ask the counter if you need to move or cancel it.';
  }
  if (raw.includes('GRACE_NOT_ELAPSED')) {
    return 'The late-arrival grace window has not passed yet. Wait until the grace window ends before marking no-show.';
  }
  if (raw.includes('VERSION_CONFLICT')) {
    return 'This booking changed in another window. Refresh the ticket and try again.';
  }
  if (raw.includes('BOOKING_NOT_FOUND')) {
    return 'No booking matched that code or QR token. Check the code and try again.';
  }
  if (raw.includes('BOOKING_NOT_ELIGIBLE')) {
    return 'This booking is cancelled or marked no-show and cannot be checked in.';
  }
  if (raw.includes('ATTENDANT_BUSY')) {
    return 'That attendant already has an active car. Choose another available attendant.';
  }
  if (raw.includes('ALLOCATION_NOT_FOUND')) {
    return 'This job does not have an active bay allocation. Check in a fresh booking or admit as a walk-in.';
  }
  if (raw.includes('BAY_UNAVAILABLE')) {
    return 'That bay already has an overlapping booking. Keep the current bay or pick another open bay.';
  }
  if (raw.includes('WALKIN_GAP_INSUFFICIENT')) {
    const match = raw.match(/(\d+)\s*minutes?/i);
    if (match) {
      return `Only ${match[1]} minutes remain on that bay before the next booking. Pick another bay or a shorter package.`;
    }
    return 'Not enough time left on that bay before the next reservation. Pick another bay or shorter service.';
  }
  if (raw.includes('UNPAID_COMPLETION_BLOCKED')) {
    return 'Record payment first before releasing this vehicle.';
  }
  if (raw.includes('PAYMENT_AMOUNT_MISMATCH')) {
    return 'Payment amount must match the exact visit total.';
  }
  if (raw.includes('HANDOVER_CONFIRMATION_REQUIRED')) {
    return 'Confirm vehicle handover before closing this visit.';
  }
  if (raw.includes('INSUFFICIENT_STOCK')) {
    const detail = raw.split('INSUFFICIENT_STOCK:')[1]?.trim();
    return detail
      ? `Not enough stock on hand (${detail}). Lower the quantity or ask the owner to record a restock.`
      : 'Not enough stock on hand for that quantity.';
  }
  if (raw.includes('STOCK_UNIT_LOCKED_AFTER_MOVEMENTS')) {
    return 'The measurement unit cannot be changed once stock movements exist for this item.';
  }
  if (raw.includes('INACTIVE_SERVICE')) {
    return 'One of the selected services is no longer active. Refresh and pick from active services.';
  }
  if (raw.includes('JOB_NOT_COMPLETED')) {
    return 'Ratings unlock once the wash is paid and the car is released.';
  }
  if (raw.includes('already rated')) {
    return 'You have already rated this visit.';
  }
  if (raw.includes('INVALID_TRANSITION')) {
    return 'This job cannot skip a wash step. Refresh to see its latest status.';
  }
  if (raw.includes('FORBIDDEN')) {
    const detail = raw.split('FORBIDDEN:')[1]?.trim();
    return detail || 'Your account does not have permission for this action.';
  }
  if (raw.includes('INVALID_FULL_NAME')) {
    return 'Enter both surname and first name in "Surname, First Name" format (no commas inside either field).';
  }
  if (raw.includes('INVALID_SURNAME')) {
    return 'Enter a valid surname without commas.';
  }
  if (raw.includes('INVALID_FIRST_NAME')) {
    return 'Enter a valid first name without commas.';
  }
  if (raw.includes('INVALID_EMAIL')) {
    return 'Please enter a real, deliverable email address.';
  }
  if (raw.includes('Invalid login credentials')) {
    return 'Email or password did not match. Check both and try again.';
  }
  if (raw.includes('User already registered') || raw.includes('EMAIL_ALREADY_REGISTERED')) {
    return 'This email has already been made. Try signing in instead.';
  }
  if (raw.includes('DUPLICATE_PLATE') || raw.includes('vehicles_active_plate_norm_uidx')) {
    return 'Plate number is already registered';
  }
  if (raw.includes('PLATE_DAILY_BOOKING_LIMIT')) {
    return 'This plate number already has a booking on this date. Only one booking per plate per day is allowed.';
  }
  if (raw.includes('SUPPLY_CYCLE_ACTIVE')) {
    return 'This supply is still within its 3-car usage limit and cannot be added again yet.';
  }

  return raw;
}
