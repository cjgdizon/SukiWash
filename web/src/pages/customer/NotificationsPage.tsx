import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Mail, MessageSquare } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { AnimatedList, AnimatedListItem } from '@/components/ui/animated-list';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useRealtimeSync } from '@/hooks/use-realtime-sync';
import { requireSupabase } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import { formatManilaShortDate, formatManilaTime } from '@/lib/format';
import type { NotificationDeliveryRow, NotificationRow } from '@/lib/types';
import { cn } from '@/lib/utils';

const TYPE_LABELS: Record<string, string> = {
  confirmation: 'Booking confirmed',
  reminder: 'Appointment reminder',
  booking_change: 'Booking update',
  ready_for_pickup: 'Ready for pickup',
  receipt: 'Payment receipt',
};

export function NotificationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  useRealtimeSync(
    'customer-notifications-realtime',
    [['my-notifications'], ['unread-notifications-count']],
    Boolean(user),
  );

  const { data, isLoading } = useQuery({
    queryKey: ['my-notifications', user?.id],
    enabled: Boolean(user),
    refetchInterval: 20_000,
    queryFn: async () => {
      const client = requireSupabase();
      const [notifsRes, delivRes] = await Promise.all([
        client
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
        client.from('notification_deliveries').select('*'),
      ]);
      if (notifsRes.error) throw notifsRes.error;
      return {
        notifications: (notifsRes.data ?? []) as NotificationRow[],
        deliveries: (delivRes.data ?? []) as NotificationDeliveryRow[],
      };
    },
  });

  const markRead = async (notificationId: string) => {
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('mark_notification_read', {
        p_notification_id: notificationId,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ['my-notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['unread-notifications-count'] });
    } catch (err) {
      pushToast({ title: 'Could not mark read', description: formatRpcError(err), tone: 'negative' });
    }
  };

  const notifications = data?.notifications ?? [];
  const deliveries = data?.deliveries ?? [];

  return (
    <PublicShell>
      <main className="mx-auto max-w-[780px] px-4 py-7 sm:px-8 sm:py-10 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-[30px] sm:text-[34px] font-semibold leading-tight tracking-[-0.025em]">
            Notifications
          </h1>
          <p className="text-[15px] text-ink-secondary">
            Every booking confirmation, ready-for-pickup alert, and receipt appears here live
            alongside its email and SMS delivery status.
          </p>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 rounded-[14px] border border-hairline bg-surface animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="rounded-[14px] border border-hairline bg-surface p-8 text-center space-y-2">
            <Bell className="mx-auto size-6 text-ink-muted stroke-[1.5]" />
            <p className="text-[15px] font-medium text-ink">No notifications yet</p>
            <p className="text-[14px] text-ink-secondary">
              Booking tickets, reminders, and pickup alerts will show up here.
            </p>
          </div>
        ) : (
          <AnimatedList>
            {notifications.map((notice) => {
              const isUnread = !notice.read_at;
              const noticeDeliveries = deliveries.filter(
                (d) => d.notification_id === notice.notification_id,
              );

              return (
                <AnimatedListItem key={notice.notification_id} itemKey={notice.notification_id}>
                  <article
                    className={cn(
                      'rounded-[20px] border p-4 sm:p-5 space-y-2.5 transition-colors duration-150',
                      isUnread
                        ? 'border-accent/40 bg-surface shadow-[var(--shadow-sm)]'
                        : 'border-hairline bg-surface/75',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {isUnread && <span className="size-2 rounded-full bg-accent shrink-0" />}
                        <h2 className="text-[15px] font-medium text-ink">
                          {TYPE_LABELS[notice.type] ?? notice.type}
                        </h2>
                      </div>
                      <span className="font-mono text-[12px] text-ink-muted tabular-nums shrink-0">
                        {formatManilaShortDate(notice.created_at)}, {formatManilaTime(notice.created_at)}
                      </span>
                    </div>

                    <p className="text-[14px] text-ink-secondary leading-relaxed">{notice.message}</p>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-3 text-[12px]">
                        {noticeDeliveries.map((d) => {
                          const Icon = d.channel === 'email' ? Mail : MessageSquare;
                          const tone =
                            d.delivery_status === 'sent'
                              ? 'text-positive'
                              : d.delivery_status === 'failed'
                                ? 'text-negative'
                                : 'text-ink-muted';
                          return (
                            <span key={d.delivery_id} className={cn('inline-flex items-center gap-1', tone)}>
                              <Icon className="size-3.5 stroke-[1.5]" />
                              <span>
                                {d.channel === 'email' ? 'Email' : 'SMS'} {d.delivery_status}
                              </span>
                            </span>
                          );
                        })}
                      </div>

                      {isUnread && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="min-h-[40px] sm:min-h-0 rounded-full px-3.5"
                          onClick={() => void markRead(notice.notification_id)}
                        >
                          <Check />
                          Mark read
                        </Button>
                      )}
                    </div>
                  </article>
                </AnimatedListItem>
              );
            })}
          </AnimatedList>
        )}
      </main>
    </PublicShell>
  );
}
