import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth';
import {
  evaluateInactivityPhase,
  isServerSessionExpired,
  shouldAcceptActivityReset,
  shouldRefreshActiveSession,
} from '@/lib/inactivity';

const LAST_ACTIVITY_STORAGE_KEY = 'sukiwash_last_activity_at';
const ACTIVITY_EVENTS: ReadonlyArray<keyof WindowEventMap> = [
  'mousemove',
  'mousedown',
  'keydown',
  'scroll',
  'touchstart',
  'wheel',
];

function writeStoredActivity(timestamp: number): void {
  try {
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(timestamp));
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

function clearStoredActivity(): void {
  try {
    window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

export function InactivityGuard() {
  const { session, signOut, refreshSession } = useAuth();
  const navigate = useNavigate();
  const isSignedIn = Boolean(session);

  const [warningSeconds, setWarningSeconds] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [extending, setExtending] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());
  const lastServerRefreshRef = useRef<number>(Date.now());
  const refreshingRef = useRef<boolean>(false);
  const warningOpenRef = useRef<boolean>(false);
  const loggingOutRef = useRef<boolean>(false);
  const sessionExpiresAtRef = useRef<number | undefined>(session?.expires_at);

  useEffect(() => {
    sessionExpiresAtRef.current = session?.expires_at;
  }, [session?.expires_at]);

  const performLogout = useCallback(
    async (reason: 'inactivity' | 'manual') => {
      if (loggingOutRef.current) return;
      loggingOutRef.current = true;
      setSigningOut(true);
      warningOpenRef.current = false;
      setWarningSeconds(null);
      clearStoredActivity();
      try {
        await signOut();
      } finally {
        loggingOutRef.current = false;
        setSigningOut(false);
        navigate('/login', {
          replace: true,
          state: reason === 'inactivity' ? { reason: 'inactivity' } : undefined,
        });
      }
    },
    [navigate, signOut],
  );

  const extendServerSession = useCallback(
    async (explicit: boolean) => {
      if (refreshingRef.current || loggingOutRef.current) return;
      refreshingRef.current = true;
      if (explicit) setExtending(true);
      try {
        const refreshed = await refreshSession();
        if (!refreshed) {
          if (explicit) {
            await performLogout('inactivity');
          }
          return;
        }
        const now = Date.now();
        lastServerRefreshRef.current = now;
        if (explicit) {
          lastActivityRef.current = now;
          warningOpenRef.current = false;
          setWarningSeconds(null);
          writeStoredActivity(now);
        }
      } finally {
        refreshingRef.current = false;
        if (explicit) setExtending(false);
      }
    },
    [performLogout, refreshSession],
  );

  useEffect(() => {
    if (!isSignedIn) {
      warningOpenRef.current = false;
      loggingOutRef.current = false;
      refreshingRef.current = false;
      setWarningSeconds(null);
      setSigningOut(false);
      setExtending(false);
      return;
    }

    const startNow = Date.now();
    lastActivityRef.current = startNow;
    lastServerRefreshRef.current = startNow;
    warningOpenRef.current = false;
    loggingOutRef.current = false;
    setWarningSeconds(null);
    writeStoredActivity(startNow);

    const evaluate = () => {
      if (loggingOutRef.current) return;
      const now = Date.now();
      if (isServerSessionExpired(sessionExpiresAtRef.current, now)) {
        void performLogout('inactivity');
        return;
      }
      const state = evaluateInactivityPhase(lastActivityRef.current, now);
      if (state.phase === 'active') {
        if (warningOpenRef.current) {
          warningOpenRef.current = false;
          setWarningSeconds(null);
        }
        return;
      }
      if (state.phase === 'warning') {
        warningOpenRef.current = true;
        setWarningSeconds(state.secondsRemaining);
        return;
      }
      void performLogout('inactivity');
    };

    const handleActivity = () => {
      const now = Date.now();
      if (!shouldAcceptActivityReset(lastActivityRef.current, now, warningOpenRef.current)) {
        return;
      }
      lastActivityRef.current = now;
      writeStoredActivity(now);
      if (shouldRefreshActiveSession(lastServerRefreshRef.current, now)) {
        void extendServerSession(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        evaluate();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== LAST_ACTIVITY_STORAGE_KEY || !event.newValue) return;
      const parsed = Number(event.newValue);
      if (Number.isFinite(parsed) && parsed > lastActivityRef.current) {
        lastActivityRef.current = parsed;
        if (warningOpenRef.current) {
          warningOpenRef.current = false;
          setWarningSeconds(null);
        }
      }
    };

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, handleActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorage);

    const intervalId = window.setInterval(evaluate, 1000);

    return () => {
      window.clearInterval(intervalId);
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, handleActivity);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [extendServerSession, isSignedIn, performLogout]);

  if (!isSignedIn || warningSeconds === null) return null;

  return (
    <Dialog
      open
      onClose={() => void extendServerSession(true)}
      title="Still there?"
      description="For your security, inactive sessions sign out automatically."
    >
      <div className="space-y-5">
        <p className="text-[14px] text-ink-secondary">
          You have been inactive for 3 minutes. You will be signed out in{' '}
          <span className="font-mono font-semibold text-ink">
            {warningSeconds} {warningSeconds === 1 ? 'second' : 'seconds'}
          </span>{' '}
          unless you stay signed in.
        </p>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <Button
            variant="secondary"
            disabled={signingOut || extending}
            onClick={() => void performLogout('manual')}
          >
            Sign out now
          </Button>
          <Button
            variant="primary"
            disabled={signingOut || extending}
            onClick={() => void extendServerSession(true)}
          >
            {extending ? 'Extending session...' : 'Stay signed in'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
