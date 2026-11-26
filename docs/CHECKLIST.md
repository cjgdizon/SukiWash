# SukiWash Main Project Checklist

Verified baseline against linked Supabase project `sukiwash-dev` (`ygqxqokaoilyashxzzbx`).

## Already Done (Verified)
- [x] **Database & RLS**: Initial 4 migrations in `supabase/migrations/` are live (`20261126000100_security_hardening.sql` pending `npm run db:push` and function redeploy).
- [x] **Edge Functions**: `staff-admin`, `notify-dispatch`, and `chatbot-query` are deployed and `ACTIVE`.
- [x] **Tests**: `npm run test:unit` (5/5 passed) and `npm run test:backend` (16/16 passed across `TC-001`–`TC-020`).
- [x] **Base Secrets**: `CRON_SECRET` is set on Supabase and all 6 keys in `.env.local` are populated.

---

## Remaining Tasks

### 1. Live Provider & Cron Wiring (Backend)
- [ ] Set external provider secrets on Supabase (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `GEMINI_API_KEY`, `GEMINI_MODEL` set and verified; `IPROG_SMS_API_TOKEN` still unset).
- [x] Add `sukiwash_notify_dispatch_url` and `sukiwash_cron_secret` to Supabase Vault so `pg_cron` (`20261125000400_cron_reminders.sql`) can trigger `notify-dispatch` every minute (verified HTTP 200 in `net._http_response`).

### 2. Frontend Application
- [ ] Scaffold the frontend app using `SUPABASE_URL` and `SUPABASE_ANON_KEY` only (never ship `SUPABASE_SERVICE_ROLE_KEY`).
- [ ] **Auth & Shell**: Login/signup, role-based routing (`customer`, `attendant`, `cashier`, `owner`), and profile editor (`update_my_profile`).
- [ ] **Customer UI**:
  - Public service catalog & vehicle-type pricing (`/catalog`)
  - Vehicle management (`save_customer_vehicle`, `deactivate_vehicle`)
  - Booking flow (`/bookings`: `get_available_slots`, `create_booking`, QR display, `reschedule_booking`, `cancel_booking`)
  - Live wash tracker (`get_my_job_tracker`), staff rating (`submit_staff_rating`), notification inbox (`mark_notification_read`), and read-only chatbot widget (`chatbot-query`)
- [ ] **Cashier UI**:
  - QR/code check-in (`lookup_booking_for_checkin`, `checkin_booking`)
  - Walk-in intake (`register_walkin_customer`, `get_walkin_bay_gaps`, `create_walkin_job`)
  - Bay/attendant assignment (`assign_job`), no-show/override handling (`mark_booking_no_show`, `cancel_booking`)
  - Payment, receipt, and handover (`record_payment`, `complete_job`) + daily summary (`get_cashier_daily_summary`)
- [ ] **Attendant UI**: Assigned job list, wash status progression (`advance_job_status`), and chemical usage logging (`record_stock_movement`).
- [ ] **Owner UI**:
  - Shop config (`upsert_shop_settings`, `upsert_operating_hours`, `upsert_bay`, `upsert_vehicle_type`, `upsert_service`, `upsert_payment_method`)
  - Staff accounts (`staff-admin` Edge Function)
  - Inventory stock items & receipts/adjustments (`upsert_stock_item`, `record_stock_movement`)
  - Reconciled reports & owner-only staff ratings (`get_owner_report`)

### 3. Release & Ops (`docs/BACKEND_SETUP.md`)
- [ ] End-to-end UI verification across all 4 roles.
- [ ] Provision production Supabase project (currently linked to `sukiwash-dev`) with real shop hours, bays, services, and prices.
- [ ] Configure daily `pg_dump` backups and verify one `pg_restore` into an isolated staging DB.
