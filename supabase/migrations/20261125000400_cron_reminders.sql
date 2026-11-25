-- SukiWash Migration 4: pg_cron Reminder & Catch-Up Dispatch Sweep (FR12)

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron extension skipped or managed externally: %', SQLERRM;
END;
$$;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_net extension skipped or managed externally: %', SQLERRM;
END;
$$;

CREATE OR REPLACE FUNCTION public.run_reminder_and_dispatch_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reminders_created integer := 0;
  v_dispatch_url text := NULL;
  v_cron_secret text := NULL;
  v_dispatched boolean := false;
BEGIN
  v_reminders_created := public.process_due_reminders();

  IF to_regclass('vault.decrypted_secrets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'net' AND p.proname = 'http_post') THEN
    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'sukiwash_notify_dispatch_url' LIMIT 1$q$
    INTO v_dispatch_url;

    EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'sukiwash_cron_secret' LIMIT 1$q$
    INTO v_cron_secret;

    IF v_dispatch_url IS NOT NULL AND v_cron_secret IS NOT NULL THEN
      EXECUTE $q$
        SELECT net.http_post(
          url := $1,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', $2
          ),
          body := '{"sweep": true}'::jsonb
        )
      $q$ USING v_dispatch_url, v_cron_secret;
      v_dispatched := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'reminders_created', v_reminders_created,
    'http_dispatched', v_dispatched
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_reminder_and_dispatch_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_reminder_and_dispatch_sweep() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sukiwash-reminder-dispatch-sweep') THEN
      PERFORM cron.unschedule('sukiwash-reminder-dispatch-sweep');
    END IF;
    PERFORM cron.schedule(
      'sukiwash-reminder-dispatch-sweep',
      '* * * * *',
      'SELECT public.run_reminder_and_dispatch_sweep();'
    );
  END IF;
END;
$$;
