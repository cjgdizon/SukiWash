export type UserRole = 'customer' | 'attendant' | 'cashier' | 'owner';

export type BookingStatus = 'confirmed' | 'checked_in' | 'cancelled' | 'no_show';
export type JobStatus = 'waiting' | 'in_progress' | 'ready_for_pickup' | 'completed';
export type ServiceKind = 'package' | 'addon';
export type StockMovementKind = 'receipt' | 'usage' | 'adjust_in' | 'adjust_out';
export type NotificationType =
  | 'confirmation'
  | 'reminder'
  | 'booking_change'
  | 'ready_for_pickup'
  | 'receipt';

export interface AccountRow {
  account_id: string;
  display_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface CustomerRow {
  customer_id: string;
  account_id: string | null;
  surname: string;
  first_name: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  created_at: string;
}

export interface VehicleTypeRow {
  vehicle_type_id: string;
  name: string;
  is_active: boolean;
}

export interface VehicleRow {
  vehicle_id: string;
  customer_id: string;
  vehicle_type_id: string;
  plate_number: string;
  model: string;
  is_active: boolean;
}

export interface ServiceRow {
  service_id: string;
  name: string;
  kind: ServiceKind;
  inclusions: string;
  is_active: boolean;
}

export interface ServicePriceRow {
  service_id: string;
  vehicle_type_id: string;
  price: number | string;
  duration_minutes: number;
}

export interface ShopSettingsRow {
  settings_id: number;
  timezone: string;
  turnaround_minutes: number;
  cancel_cutoff_minutes: number;
  late_grace_minutes: number;
  reminder_lead_minutes: number;
}

export interface OperatingHoursRow {
  weekday: number; // 1 = Mon .. 7 = Sun
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
}

export interface BayRow {
  bay_id: string;
  name: string;
  is_active: boolean;
}

export interface PaymentMethodRow {
  method_id: string;
  name: string;
  is_active: boolean;
  qr_image_data?: string | null;
}

export interface BookingRow {
  booking_id: string;
  customer_id: string;
  vehicle_id: string;
  booking_code: string;
  qr_token: string;
  status: BookingStatus;
  request_key: string;
  version: number;
  created_by: string;
  created_at: string;
}

export interface BookingLineRow {
  booking_id: string;
  service_id: string;
  service_name: string;
  price: number | string;
  duration_minutes: number;
}

export interface JobRow {
  job_id: string;
  booking_id: string | null;
  customer_id: string;
  vehicle_id: string;
  status: JobStatus;
  arrived_at: string;
  request_key: string;
  created_by: string;
  handed_over_at: string | null;
  handed_over_by: string | null;
}

export interface JobLineRow {
  job_id: string;
  service_id: string;
  service_name: string;
  price: number | string;
  duration_minutes: number;
}

export interface BayAllocationRow {
  allocation_id: string;
  bay_id: string;
  booking_id: string | null;
  walkin_job_id: string | null;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
}

export interface AssignmentRow {
  assignment_id: string;
  job_id: string;
  attendant_id: string;
  assigned_by: string;
  assigned_at: string;
  released_at: string | null;
  reason: string | null;
}

export interface EventRow {
  event_id: string;
  booking_id: string | null;
  job_id: string | null;
  event_type: string;
  actor_id: string | null;
  occurred_at: string;
  event_key: string;
  reason: string | null;
  details: Record<string, unknown>;
}

export interface PaymentRow {
  payment_id: string;
  job_id: string;
  method_id: string;
  amount: number | string;
  external_reference: string | null;
  request_key: string;
  recorded_by: string;
  paid_at: string;
}

export interface ReceiptRow {
  receipt_id: string;
  payment_id: string;
  receipt_number: string;
  issued_at: string;
}

export interface StockItemRow {
  item_id: string;
  name: string;
  unit: string;
  reorder_level: number | string;
  on_hand: number | string;
  is_active: boolean;
  cars_per_unit?: number;
}

export interface StaffScheduleRow {
  account_id: string;
  weekday: number;
  shift_start: string;
  shift_end: string;
  is_day_off: boolean;
  notes: string | null;
  updated_at?: string;
}

export interface StockMovementRow {
  movement_id: string;
  item_id: string;
  job_id: string | null;
  kind: StockMovementKind;
  quantity: number | string;
  reason: string | null;
  request_key: string;
  recorded_by: string;
  created_at: string;
}

export interface NotificationRow {
  notification_id: string;
  event_id: string;
  recipient_id: string;
  type: NotificationType;
  message: string;
  created_at: string;
  read_at: string | null;
}

export interface NotificationDeliveryRow {
  delivery_id: string;
  notification_id: string;
  event_id: string;
  channel: 'email' | 'sms';
  delivery_status: 'pending' | 'sent' | 'failed';
  provider_message_id: string | null;
  error_message: string | null;
  attempted_at: string;
}

export interface AvailableSlot {
  starts_at: string;
  ends_at: string;
  service_ends_at: string;
  open_bay_count: number;
  total_duration_minutes: number;
  total_price: number | string;
}

export interface WalkinBayGap {
  bay_id: string;
  bay_name: string;
  starts_at: string;
  required_minutes: number;
  available_gap_minutes: number | null;
  next_booking_starts_at: string | null;
  is_feasible: boolean;
}

export interface JobTrackerRow {
  job_id: string;
  booking_id: string | null;
  status: JobStatus;
  arrived_at: string;
  in_progress_at: string | null;
  total_duration_minutes: number;
  estimated_pickup_at: string | null;
  last_updated_at: string;
  attendant_display_name: string | null;
  is_paid: boolean;
  receipt_number: string | null;
  has_rated: boolean;
}

export interface CashierDailySummary {
  business_date: string;
  timezone: string;
  generated_at: string;
  paid_sales: number | string;
  completed_washes: number;
  payment_totals: Array<{
    method_name: string;
    payment_count: number;
    total_amount: number | string;
  }>;
}

export interface OwnerReport {
  start_date: string;
  end_date: string;
  timezone: string;
  generated_at: string;
  paid_sales: number | string;
  completed_washes: number;
  payment_totals: Array<{
    method_id: string;
    method_name: string;
    payment_count: number;
    total_amount: number | string;
  }>;
  popular_services: Array<{
    service_id: string;
    service_name: string;
    service_count: number;
    total_revenue: number | string;
  }>;
  supply_usage: Array<{
    item_id: string;
    name: string;
    unit: string;
    used_quantity: number | string;
  }>;
  staff_ratings: Array<{
    attendant_id: string;
    attendant_name: string;
    average_rating: number | string;
    rating_count: number;
    ratings: Array<{
      rating_id: string;
      job_id: string;
      rating: number;
      comment: string | null;
      created_at: string;
    }>;
  }>;
  stock_reconciliation: Array<{
    item_id: string;
    name: string;
    unit: string;
    cached_on_hand: number | string;
    ledger_sum: number | string;
    is_low_stock: boolean;
  }>;
}

export interface CatalogData {
  settings: ShopSettingsRow | null;
  hours: OperatingHoursRow[];
  bays: BayRow[];
  vehicleTypes: VehicleTypeRow[];
  services: ServiceRow[];
  prices: ServicePriceRow[];
}
