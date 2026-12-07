import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Mail,
  Maximize2,
  MessageSquare,
  User,
  Wrench,
} from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { BorderBeam } from '@/components/ui/border-beam';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ShineBorder } from '@/components/ui/shine-border';
import { PlateBadge } from '@/components/suki/plate-badge';
import { StatusChip, type VisitStatus } from '@/components/suki/status-chip';
import { formatDuration, formatPhp } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface DeliveryStatusChip {
  channel: 'email' | 'sms';
  status: 'sent' | 'pending' | 'failed';
}

export interface SukiTicketData {
  bookingCode: string;
  qrValue?: string;
  status: VisitStatus;
  plateNumber: string;
  vehicleModel: string;
  vehicleType?: string;
  customerName?: string;
  packageName: string;
  addons?: string[];
  inclusions?: string[];
  bayName?: string | null;
  attendantName?: string | null;
  slotLabel?: string;
  durationMinutes?: number;
  totalPhp: number;
  isWalkIn?: boolean;
  deliveries?: DeliveryStatusChip[];
}

interface SukiTicketProps {
  ticket: SukiTicketData;
  variant?: 'full' | 'compact' | 'attendant';
  backdropColor?: string;
  selected?: boolean;
  readyHighlight?: boolean;
  shineActive?: boolean;
  liveTimer?: ReactNode;
  onSelect?: () => void;
  checkedInclusions?: Record<number, boolean>;
  onToggleInclusion?: (index: number) => void;
  footer?: ReactNode;
  className?: string;
}

export function SukiTicket({
  ticket,
  variant = 'full',
  backdropColor,
  selected = false,
  readyHighlight = false,
  shineActive = false,
  liveTimer,
  onSelect,
  checkedInclusions,
  onToggleInclusion,
  footer,
  className,
}: SukiTicketProps) {
  const [qrExpanded, setQrExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const downloadCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const showBeam = readyHighlight && ticket.status === 'ready_for_pickup';
  const backdropStyle = backdropColor
    ? ({ '--ticket-backdrop': backdropColor } as CSSProperties)
    : undefined;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(ticket.bookingCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadQrPng = () => {
    const canvas = downloadCanvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `sukiwash-${ticket.bookingCode.toLowerCase()}.png`;
    a.click();
  };

  if (variant === 'compact') {
    const Component = onSelect ? 'button' : 'div';
    return (
      <Component
        type={onSelect ? 'button' : undefined}
        onClick={onSelect}
        style={backdropStyle}
        className={cn(
          'ticket-surface relative w-full text-left rounded-[16px] overflow-visible',
          'transition-[border-color,background-color] duration-150 ease-[var(--ease-suki)]',
          onSelect && 'cursor-pointer hover:border-border-strong',
          selected && 'border-ink/45 bg-raised/55',
          className,
        )}
      >
        <div className="p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <PlateBadge plate={ticket.plateNumber} size="sm" />
            <span className="font-mono text-[12px] text-ink-muted tabular-nums shrink-0">
              {ticket.bookingCode}
            </span>
          </div>

          <div className="space-y-0.5">
            <p className="text-[15px] font-medium text-ink leading-snug">{ticket.packageName}</p>
            <p className="text-[13px] text-ink-secondary truncate">
              {ticket.vehicleModel}
              {ticket.customerName ? ` · ${ticket.customerName}` : ''}
            </p>
          </div>

          {liveTimer}
        </div>

        <div className="ticket-perf" />

        <div className="px-4 py-3 flex items-center justify-between gap-3 text-[13px] text-ink-secondary">
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Wrench className="size-3.5 text-ink-muted stroke-[1.5] shrink-0" />
              <span className="truncate">{ticket.bayName ?? 'No bay'}</span>
            </span>
            {ticket.attendantName && (
              <span className="inline-flex items-center gap-1.5 truncate">
                <User className="size-3.5 text-ink-muted stroke-[1.5] shrink-0" />
                <span className="truncate">{ticket.attendantName}</span>
              </span>
            )}
          </div>
          <span className="font-mono font-medium text-ink tabular-nums shrink-0">
            {formatPhp(ticket.totalPhp)}
          </span>
        </div>
      </Component>
    );
  }

  if (variant === 'attendant') {
    const steps = ticket.inclusions ?? [];
    return (
      <article
        style={backdropStyle}
        className={cn(
          'ticket-surface relative rounded-[16px] overflow-visible',
          className,
        )}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-[13px] font-medium text-ink">
              {ticket.bayName ?? 'Unassigned bay'}
            </span>
            <StatusChip status={ticket.status} />
          </div>

          <div className="space-y-1.5">
            <PlateBadge plate={ticket.plateNumber} size="lg" />
            <p className="text-[15px] text-ink-secondary">
              {ticket.vehicleModel}
              {ticket.vehicleType ? ` · ${ticket.vehicleType}` : ''}
            </p>
          </div>

          <div className="flex items-baseline justify-between gap-2 pt-1">
            <div>
              <h3 className="text-[20px] font-medium text-ink leading-tight">
                {ticket.packageName}
              </h3>
              {ticket.addons && ticket.addons.length > 0 && (
                <p className="text-[13px] text-ink-secondary mt-0.5">
                  Add-ons: {ticket.addons.join(', ')}
                </p>
              )}
            </div>
            {ticket.durationMinutes && (
              <span className="inline-flex items-center gap-1 text-[13px] font-mono text-ink-muted tabular-nums shrink-0">
                <Clock className="size-3.5 stroke-[1.5]" />
                {formatDuration(ticket.durationMinutes)}
              </span>
            )}
          </div>

          {liveTimer}
        </div>

        <div className="ticket-perf" />

        <div className="p-5 space-y-4">
          {steps.length > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] font-medium text-ink-secondary">Package checklist</p>
              <ul className="space-y-1.5">
                {steps.map((item, idx) => {
                  const isChecked = Boolean(checkedInclusions?.[idx]);
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        onClick={() => onToggleInclusion?.(idx)}
                        className={cn(
                          'w-full flex items-center gap-3 rounded-[9px] px-3 py-2.5 text-left text-[14px]',
                          'transition-[background-color,color] duration-150 ease-[var(--ease-suki)]',
                          isChecked
                            ? 'bg-positive-soft text-ink-muted line-through'
                            : 'bg-raised/70 text-ink hover:bg-raised',
                        )}
                      >
                        <span
                          className={cn(
                            'size-5 rounded-[5px] border flex items-center justify-center shrink-0',
                            'transition-[background-color,border-color] duration-150',
                            isChecked
                              ? 'bg-positive border-positive text-white'
                              : 'border-border-strong bg-surface',
                          )}
                        >
                          {isChecked && <Check className="size-3.5 stroke-[2]" />}
                        </span>
                        <span>{item}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex items-center justify-between text-[12px] text-ink-muted font-mono">
            <span>{ticket.bookingCode}</span>
            {ticket.slotLabel && <span>{ticket.slotLabel}</span>}
          </div>

          {footer}
        </div>
      </article>
    );
  }

  /* Full customer ticket stub */
  return (
    <>
      <article
        style={backdropStyle}
        className={cn(
          'ticket-surface relative rounded-[16px] overflow-visible',
          className,
        )}
      >
        {showBeam && <BorderBeam />}
        {shineActive && !showBeam && <ShineBorder />}

        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <PlateBadge plate={ticket.plateNumber} size="md" />
              <p className="text-[14px] text-ink-secondary">
                {ticket.vehicleModel}
                {ticket.vehicleType ? ` · ${ticket.vehicleType}` : ''}
              </p>
            </div>
            <StatusChip status={ticket.status} />
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1 text-[14px]">
            <div className="col-span-2">
              <p className="text-[12px] text-ink-muted">Wash package</p>
              <p className="font-medium text-ink mt-0.5">{ticket.packageName}</p>
              {ticket.addons && ticket.addons.length > 0 && (
                <p className="text-[13px] text-ink-secondary mt-0.5">
                  + {ticket.addons.join(', ')}
                </p>
              )}
            </div>

            {ticket.slotLabel && (
              <div>
                <p className="text-[12px] text-ink-muted">Schedule</p>
                <p className="text-ink mt-0.5 tabular-nums">{ticket.slotLabel}</p>
              </div>
            )}

            <div>
              <p className="text-[12px] text-ink-muted">Estimated time</p>
              <p className="text-ink mt-0.5 tabular-nums">
                {ticket.durationMinutes ? formatDuration(ticket.durationMinutes) : 'Standard'}
              </p>
            </div>

            {ticket.bayName && (
              <div>
                <p className="text-[12px] text-ink-muted">Bay</p>
                <p className="text-ink mt-0.5">{ticket.bayName}</p>
              </div>
            )}

            {ticket.attendantName && (
              <div>
                <p className="text-[12px] text-ink-muted">Attendant</p>
                <p className="text-ink mt-0.5">{ticket.attendantName}</p>
              </div>
            )}
          </div>
        </div>

        <div className="ticket-perf" />

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div>
              <p className="text-[12px] text-ink-muted">
                {ticket.isWalkIn ? 'Walk-in ticket' : 'Booking code'}
              </p>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="font-mono text-[18px] font-medium tracking-[0.04em] text-ink tabular-nums">
                  {ticket.bookingCode}
                </p>
                {ticket.qrValue && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    aria-label="Copy booking code"
                    title="Copy booking code"
                    className="inline-flex size-9 sm:size-7 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink cursor-pointer"
                  >
                    {copied ? (
                      <Check className="size-4 sm:size-3.5 text-positive stroke-[2]" />
                    ) : (
                      <Copy className="size-4 sm:size-3.5 stroke-[1.5]" />
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="text-[12px] text-ink-muted">Total</span>
              <span className="font-mono text-[18px] font-medium text-ink tabular-nums">
                {formatPhp(ticket.totalPhp)}
              </span>
            </div>

            {ticket.deliveries && ticket.deliveries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {ticket.deliveries.map((d) => {
                  const Icon = d.channel === 'email' ? Mail : MessageSquare;
                  const statusLabel =
                    d.status === 'sent'
                      ? 'sent'
                      : d.status === 'pending'
                        ? 'sending'
                        : 'failed';
                  const tone =
                    d.status === 'sent'
                      ? 'text-positive'
                      : d.status === 'failed'
                        ? 'text-negative'
                        : 'text-ink-muted';
                  return (
                    <span
                      key={d.channel}
                      className={cn(
                        'inline-flex items-center gap-1 text-[12px]',
                        tone,
                      )}
                    >
                      <Icon className="size-3.5 stroke-[1.5]" />
                      <span>
                        {d.channel === 'email' ? 'Email' : 'SMS'} {statusLabel}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {ticket.qrValue && (
            <div className="shrink-0 w-full sm:w-auto flex flex-col items-center gap-2.5 sm:gap-1.5 rounded-[16px] sm:rounded-none border border-hairline sm:border-0 bg-page/70 sm:bg-transparent p-4 sm:p-0">
              <button
                type="button"
                onClick={() => setQrExpanded(true)}
                aria-label="Enlarge check-in QR code"
                title="Tap to enlarge QR code"
                className="group relative rounded-[12px] border border-hairline bg-white p-2.5 sm:p-2 cursor-pointer hover:border-accent transition-colors duration-150"
              >
                <QRCodeSVG
                  value={ticket.qrValue}
                  size={128}
                  level="M"
                  marginSize={2}
                  bgColor="#ffffff"
                  fgColor="#0f1d28"
                  className="size-[132px] sm:size-[104px]"
                />
              </button>
              <div className="flex w-full sm:w-auto items-center justify-center gap-2 text-[12.5px] sm:text-[11px] text-ink-secondary sm:text-ink-muted">
                <button
                  type="button"
                  onClick={() => setQrExpanded(true)}
                  className="inline-flex min-h-[38px] sm:min-h-0 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-full sm:rounded-none border border-hairline sm:border-0 bg-surface sm:bg-transparent px-3.5 sm:px-0 py-1.5 sm:py-0 font-medium sm:font-normal hover:text-ink cursor-pointer"
                >
                  <Maximize2 className="size-3.5 sm:size-3 stroke-[1.6]" />
                  <span>Enlarge</span>
                </button>
                <span className="hidden sm:inline">·</span>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  className="inline-flex min-h-[38px] sm:min-h-0 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-full sm:rounded-none border border-hairline sm:border-0 bg-surface sm:bg-transparent px-3.5 sm:px-0 py-1.5 sm:py-0 font-medium sm:font-normal hover:text-ink cursor-pointer"
                >
                  <Download className="size-3.5 sm:size-3 stroke-[1.6]" />
                  <span>Save PNG</span>
                </button>
              </div>
              {/* Hidden high-res QR canvas for crisp PNG download & scanning */}
              <div className="hidden" aria-hidden="true">
                <QRCodeCanvas
                  ref={downloadCanvasRef}
                  value={ticket.qrValue}
                  size={320}
                  level="M"
                  marginSize={4}
                  bgColor="#ffffff"
                  fgColor="#0f1d28"
                />
              </div>
            </div>
          )}
        </div>

        {footer && (
          <div className="px-5 pb-5 pt-0">
            <div className="pt-3 border-t border-hairline">{footer}</div>
          </div>
        )}
      </article>

      {ticket.qrValue && (
        <Dialog
          open={qrExpanded}
          onClose={() => setQrExpanded(false)}
          title="Counter check-in QR"
          description={`Show this code to the cashier for ${ticket.bookingCode}.`}
          className="sm:max-w-[380px]"
        >
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="rounded-[14px] border border-hairline bg-white p-4">
              <QRCodeSVG
                value={ticket.qrValue}
                size={236}
                level="M"
                marginSize={3}
                bgColor="#ffffff"
                fgColor="#0f1d28"
              />
            </div>
            <div className="text-center space-y-1">
              <p className="font-mono text-[20px] font-medium tracking-[0.05em] text-ink">
                {ticket.bookingCode}
              </p>
              <p className="text-[13px] text-ink-secondary">
                {ticket.plateNumber} · {ticket.packageName}
              </p>
            </div>
            <Button variant="secondary" className="w-full" onClick={handleDownloadQrPng}>
              <Download />
              Download QR image (PNG)
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function ReceiptThanksNote() {
  return (
    <div className="inline-flex items-center gap-1.5 text-[13px] text-positive">
      <CheckCircle2 className="size-4 stroke-[1.5]" />
      <span>Salamat, suki. Receipt sent to your email</span>
    </div>
  );
}
