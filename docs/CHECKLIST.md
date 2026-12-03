# SukiWash Main Project Checklist

Verified baseline against linked Supabase project (`ygqxqokaoilyashxzzbx` / `sukiwash-dev`).

## Already Done (Verified)
- [x] **Database, RLS & Realtime**: All 8 migrations in `supabase/migrations/` (core schema, RLS, RPCs, cron reminders, security hardening, cashier stock usage, service_role grants, Realtime publication) are live (`npm run db:push` confirmed 8/8 applied).
- [x] **Edge Functions**: `staff-admin`, `notify-dispatch`, and `chatbot-query` are deployed and `ACTIVE` (`verify_jwt: false`).
- [x] **Vercel Deployment**: `web/` is deployed to production at `https://sukiwash.vercel.app` (project `sukiwash`) with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured.
- [x] **Tests**: `npm run test:unit` (6/6 passed), `npm run test:backend` (16/16 passed across `TC-001`–`TC-020`), and `npm --prefix web run build` (0 errors, 0 service keys in client bundle).
- [x] **Base Secrets & Cron**: `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `IPROG_SMS_API_TOKEN`, `GEMINI_API_KEY`, and `GEMINI_MODEL` are set on Supabase `ygqxqokaoilyashxzzbx`; Vault holds `sukiwash_notify_dispatch_url` and `sukiwash_cron_secret`, and `pg_cron` hits `notify-dispatch` every minute (verified HTTP 200 in `net._http_response`).

---

## Remaining Tasks

### 1. Live Provider Wiring (Backend)
- [x] Set `IPROG_SMS_API_TOKEN` on Supabase project `ygqxqokaoilyashxzzbx` (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `GEMINI_API_KEY`, and `GEMINI_MODEL` are already set).
- [x] Add `sukiwash_notify_dispatch_url` and `sukiwash_cron_secret` to Supabase Vault so `pg_cron` (`20261125000400_cron_reminders.sql`) triggers `notify-dispatch` every minute (verified HTTP 200).

### 2. Frontend Application (`web/`)
- [x] Scaffold the frontend app (`web/`) using `SUPABASE_URL` and `SUPABASE_ANON_KEY` (publishable key) only — never ships secret/service keys.
- [x] **Auth & Shell**: Login/signup, role-based routing (`customer`, `attendant`, `cashier`, `owner`), and profile editor (`update_my_profile`).
- [x] **Customer UI**:
  - Public home & service catalog with vehicle-type pricing (`/`, `/catalog`, 7:00 AM to 7:00 PM hours)
  - Vehicle management (`save_customer_vehicle`, `deactivate_vehicle`)
  - Booking flow (`/bookings/new`, `/bookings`: `get_available_slots`, `create_booking`, QR display/enlarge/PNG download, `reschedule_booking`, `cancel_booking`, immediate `notify-dispatch`, Active vs Completed ticket sections)
  - Live wash tracker with Realtime sync & washing countdown timer (`get_my_job_tracker`), staff rating (`submit_staff_rating`), notification inbox (`mark_notification_read`), and hybrid offline-FAQ + read-only chatbot widget (`chatbot-query`)
- [x] **Cashier UI**:
  - QR camera, QR image upload, and booking code check-in (`lookup_booking_for_checkin`, `checkin_booking`)
  - Walk-in intake (`register_walkin_customer`, `get_walkin_bay_gaps`, `create_walkin_job`)
  - Spacious stage pipeline board (`Arriving`, `Waiting`, `Washing`, `Ready`, `Released`) with Realtime sync & live wash timers
  - Bay/attendant assignment (`assign_job`), no-show/override handling (`mark_booking_no_show`, `cancel_booking`)
  - Dedicated Supplies view & per-job usage logging (`record_stock_movement`), `Cash` + `QR Ph (GCash / Maya)` payment with counter QR display, email receipt, and handover (`record_payment`, `complete_job`) + daily summary (`get_cashier_daily_summary`)
- [x] **Attendant UI**: Phone-first assigned bay card with Realtime sync, live wash timer, package checklist, and wash status progression (`advance_job_status`).
- [x] **Owner UI**:
  - Shop config (`upsert_shop_settings`, `upsert_operating_hours`, `upsert_bay`, `upsert_vehicle_type`, `upsert_service`, `upsert_payment_method`)
  - Staff accounts (`staff-admin` Edge Function)
  - Full inventory management: add, edit, restock/adjust, remove/restore (`upsert_stock_item`, `record_stock_movement`)
  - Reconciled reports & owner-only staff ratings (`get_owner_report`)

### 3. Release & Ops (`docs/BACKEND_SETUP.md`)
- [x] Complete end-to-end UI walkthrough across all 4 roles (Customer, Cashier, Attendant, Owner).
- [ ] Replace placeholder QR Ph payment code and configure real shop hours, bays, services, and prices before launch.
- [ ] Configure daily `pg_dump` backups and verify one `pg_restore` into an isolated staging DB.
