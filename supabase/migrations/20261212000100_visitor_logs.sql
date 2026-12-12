-- SukiWash Migration 11: Visitor access logs (IP address, country, geo metadata, route path)

CREATE TABLE public.visitor_logs (
  visitor_log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address text NOT NULL CHECK (btrim(ip_address) <> '' AND char_length(ip_address) <= 45),
  country text NOT NULL DEFAULT 'Unknown' CHECK (btrim(country) <> '' AND char_length(country) <= 64),
  city text CHECK (city IS NULL OR char_length(city) <= 120),
  region text CHECK (region IS NULL OR char_length(region) <= 120),
  path text NOT NULL CHECK (btrim(path) <> '' AND char_length(path) <= 500),
  session_id text CHECK (session_id IS NULL OR char_length(session_id) <= 100),
  account_id uuid REFERENCES public.accounts(account_id) ON DELETE SET NULL,
  user_agent text CHECK (user_agent IS NULL OR char_length(user_agent) <= 500),
  referrer text CHECK (referrer IS NULL OR char_length(referrer) <= 1000),
  visited_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_visitor_logs_visited_at ON public.visitor_logs (visited_at DESC);
CREATE INDEX idx_visitor_logs_country ON public.visitor_logs (country);
CREATE INDEX idx_visitor_logs_ip_address ON public.visitor_logs (ip_address);

ALTER TABLE public.visitor_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.visitor_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.visitor_logs TO authenticated;
GRANT ALL ON TABLE public.visitor_logs TO service_role;

CREATE POLICY visitor_logs_select_owner
  ON public.visitor_logs
  FOR SELECT
  TO authenticated
  USING (public.is_active_role('owner'));
