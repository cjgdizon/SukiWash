# SukiWash Backend Setup and Operations Guide

This guide covers environment configuration, database migrations, Edge Function secrets, daily database backup and restore verification, outage reconciliation, and future multi-branch expansion.

## 1. Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`) and fill in the linked project values:

- `SUPABASE_URL`: Project API URL (`https://<project-ref>.supabase.co`).
- `SUPABASE_ANON_KEY`: Public publishable anon key safe for browser clients.
- `SUPABASE_SERVICE_ROLE_KEY`: Server-only key used by `scripts/seed-staging.mjs` and test fixtures. Never ship in React bundles.
- `SUPABASE_PROJECT_REF`: Linked Supabase project reference ID.
- `CRON_SECRET`: Shared secret passed by `pg_cron` to `notify-dispatch`.

## 2. Database Migrations and Staging Seed

Migrations in `supabase/migrations/` are strictly schema-only. No business prices, operating hours, or bay counts are hardcoded in migrations.

```bash
npx supabase db push
npm run db:seed:staging
```

## 3. Edge Function Deployment and Secrets

All three Edge Functions use server-side secrets and enforce user identity inside the function (`--no-verify-jwt` avoids gateway rejection on ES256 tokens while `auth.getUser()` verifies every caller):

```bash
npm run functions:deploy
```

Configure external provider secrets when ready to enable live email, SMS, and AI chatbot replies:

```bash
npx supabase secrets set CRON_SECRET="<your-cron-secret>"
npx supabase secrets set RESEND_API_KEY="re_..."
npx supabase secrets set RESEND_FROM_EMAIL="SukiWash <noreply@yourdomain.com>"
npx supabase secrets set IPROG_SMS_API_TOKEN="<your-iprog-token>"
npx supabase secrets set GEMINI_API_KEY="<your-gemini-api-key>"
npx supabase secrets set GEMINI_MODEL="gemini-3.5-flash-lite"
```

To enable `pg_cron` automated HTTP dispatch to `notify-dispatch` every minute, store the dispatch URL and `CRON_SECRET` in Supabase Vault:

```sql
SELECT vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-dispatch', 'sukiwash_notify_dispatch_url');
SELECT vault.create_secret('<your-cron-secret>', 'sukiwash_cron_secret');
```

When `RESEND_API_KEY`, `IPROG_SMS_API_TOKEN`, or `GEMINI_API_KEY` are unset or return errors, core database writes still commit, `notification_deliveries` records `delivery_status = 'failed'`, `notifications` preserves the in-app inbox record, and `chatbot-query` returns a safe fallback linking `/catalog` and `/bookings`.

## 4. Daily Backup Export and Test Restore

Export the schema and data daily from the Supabase database connection string:

```bash
pg_dump --format=custom --no-owner --no-privileges "$SUPABASE_DB_URL" -f "backups/sukiwash_$(date +%Y%m%d).dump"
```

Verify restoration into an isolated staging database before release:

```bash
pg_restore --clean --if-exists --no-owner --no-privileges -d "$STAGING_RESTORE_DB_URL" "backups/sukiwash_$(date +%Y%m%d).dump"
```

## 5. Paper-Log Outage Fallback and Reconciliation Checklist (L1)

If internet or host downtime occurs during shop hours:

1. Staff record walk-in arrivals, vehicle plates, selected services, bay assignment, payment method, and collected amount on the shop paper log.
2. When connectivity returns, the cashier creates the walk-in customer (`register_walkin_customer`), saves the vehicle (`save_customer_vehicle`), and logs the visit via `create_walkin_job` with a unique `request_key`.
3. The cashier records the collected payment (`record_payment`) with the paper log reference in `external_reference` and completes handover (`complete_job`).
4. The attendant posts any chemical consumption via `record_stock_movement` (`kind = 'usage'`).
5. The owner reconciles daily totals with `get_owner_report` against physical cash and e-wallet transfers.

## 6. Future Multi-Branch Expansion Path

SukiWash v1 models a single branch (`shop_settings.settings_id = 1`). To expand to multiple branches without rewriting core workflows:

1. Add a `branches` table (`branch_id uuid PRIMARY KEY`, `name`, `timezone`, `turnaround_minutes`, `cancel_cutoff_minutes`, `late_grace_minutes`, `reminder_lead_minutes`).
2. Add `branch_id` to `operating_hours` (composite PK `(branch_id, weekday)`), `bays`, `bookings`, `jobs`, `stock_items`, and staff `accounts` (or a `staff_branch_assignments` join table).
3. Partition `ex_bay_allocations_no_overlap` and `get_owner_report` filters by `branch_id` while keeping `customers` and `vehicles` shared across branches.
