import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

const REALTIME_TABLES = [
  'bookings',
  'jobs',
  'assignments',
  'payments',
  'events',
  'notifications',
] as const;

/**
 * Subscribes to Supabase Realtime postgres_changes on core visit tables and
 * immediately invalidates the supplied React Query keys (debounced lightly to batch bursts).
 */
export function useRealtimeSync(channelName: string, queryKeys: string[][], enabled = true) {
  const queryClient = useQueryClient();
  const keysRef = useRef(queryKeys);
  keysRef.current = queryKeys;

  useEffect(() => {
    if (!enabled || !supabase) return;

    let timer: number | null = null;
    const scheduleInvalidate = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        for (const key of keysRef.current) {
          void queryClient.invalidateQueries({ queryKey: key });
        }
      }, 180);
    };

    const channel = supabase.channel(channelName);
    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        scheduleInvalidate,
      );
    }
    channel.subscribe();

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      void supabase?.removeChannel(channel);
    };
  }, [channelName, enabled, queryClient]);
}
