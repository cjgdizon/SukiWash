import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { logVisitorNavigation } from '@/lib/api';

const SESSION_STORAGE_KEY = 'sukiwash_visitor_session_id';
const SENSITIVE_QUERY_KEYS = new Set([
  'code',
  'token',
  'token_hash',
  'access_token',
  'refresh_token',
  'type',
]);

function getOrCreateVisitorSessionId(): string | null {
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing) return existing;
    const generated = crypto.randomUUID();
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

function scrubNavigationPath(pathname: string, search: string): { path: string; hadSensitive: boolean } {
  if (!search) return { path: pathname, hadSensitive: false };
  const params = new URLSearchParams(search);
  let hadSensitive = false;
  for (const key of Array.from(params.keys())) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      params.delete(key);
      hadSensitive = true;
    }
  }
  const cleaned = params.toString();
  return { path: cleaned ? `${pathname}?${cleaned}` : pathname, hadSensitive };
}

export function VisitorTracker() {
  const location = useLocation();
  const lastLoggedRef = useRef<{ navKey: string; path: string; hadSensitive: boolean } | null>(null);

  useEffect(() => {
    const { path, hadSensitive } = scrubNavigationPath(location.pathname, location.search);
    const navKey = `${location.key}:${path}`;
    const prev = lastLoggedRef.current;

    if (prev && (prev.navKey === navKey || (prev.hadSensitive && prev.path === path))) {
      lastLoggedRef.current = { navKey, path, hadSensitive };
      return;
    }
    lastLoggedRef.current = { navKey, path, hadSensitive };

    const sessionId = getOrCreateVisitorSessionId();
    const referrer = typeof document !== 'undefined' && document.referrer ? document.referrer : undefined;

    void logVisitorNavigation({ path, session_id: sessionId, referrer });
  }, [location.key, location.pathname, location.search]);

  return null;
}
