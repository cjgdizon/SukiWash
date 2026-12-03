import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, CheckCircle2, ImageUp, Loader2, Search } from 'lucide-react';
import { PlateBadge } from '@/components/suki/plate-badge';
import { StatusChip } from '@/components/suki/status-chip';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { requireSupabase } from '@/lib/api';
import { formatRpcError } from '@/lib/errors';
import { formatManilaShortDate, formatManilaTime, formatPhp } from '@/lib/format';
import type {
  BayAllocationRow,
  BookingLineRow,
  BookingRow,
  CustomerRow,
  JobRow,
  VehicleRow,
} from '@/lib/types';

interface LookupPayload {
  booking: BookingRow;
  customer: CustomerRow;
  vehicle: VehicleRow;
  allocation: BayAllocationRow | null;
  lines: BookingLineRow[];
  existing_job: JobRow | null;
}

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  lateGraceMinutes: number;
  onCheckedIn: (jobId: string) => void;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function QrScannerModal({
  open,
  onClose,
  lateGraceMinutes,
  onCheckedIn,
}: QrScannerModalProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const scannerRegionId = `suki-qr-reader-${rawId}`;
  const fileScannerRegionId = `suki-qr-file-${rawId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanLockedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanningFile, setScanningFile] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupPayload | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);

  const stopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore teardown errors
      }
    }
    setCameraState('idle');
  };

  useEffect(() => {
    if (!open) {
      scanLockedRef.current = false;
      void stopCamera();
      setResult(null);
      setLookupError(null);
      setCameraError(null);
      setCodeInput('');
    }
  }, [open]);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const lookupBooking = async (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;
    setLookingUp(true);
    setLookupError(null);
    setResult(null);
    setCodeInput(trimmed);

    try {
      const client = requireSupabase();
      const isUuid = UUID_REGEX.test(trimmed);
      const { data, error } = await client.rpc(
        'lookup_booking_for_checkin',
        isUuid ? { p_qr_token: trimmed } : { p_booking_code: trimmed.toUpperCase() },
      );
      if (error) throw error;
      setResult(data as LookupPayload);
      await stopCamera();
    } catch (err) {
      scanLockedRef.current = false;
      setLookupError(formatRpcError(err, 'Could not find that booking.'));
    } finally {
      setLookingUp(false);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setLookupError(null);
    scanLockedRef.current = false;
    setCameraState('starting');

    // Wait two frames so the viewfinder div is visible and measured with real width
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    try {
      const instance = new Html5Qrcode(scannerRegionId);
      scannerRef.current = instance;

      const config = {
        fps: 10,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const edge = Math.max(140, Math.min(240, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)));
          return { width: edge, height: edge };
        },
        aspectRatio: 1.333,
      };

      const onSuccess = (decodedText: string) => {
        if (scanLockedRef.current) return;
        scanLockedRef.current = true;
        void lookupBooking(decodedText);
      };

      // Try rear camera first (phones/tablets); fall back to first available webcam (laptops/desktops)
      try {
        await instance.start({ facingMode: 'environment' }, config, onSuccess, () => {});
      } catch {
        const cameras = await Html5Qrcode.getCameras();
        if (!cameras || cameras.length === 0) {
          throw new Error('NO_CAMERA');
        }
        await instance.start(cameras[0].id, config, onSuccess, () => {});
      }

      setCameraState('active');
    } catch (err) {
      await stopCamera();
      const isNoCam = err instanceof Error && err.message === 'NO_CAMERA';
      setCameraError(
        isNoCam
          ? 'No camera detected on this device. Upload a QR image or type the booking code below.'
          : 'Camera permission was blocked or unavailable. Allow camera access, upload a QR image, or type the booking code below.',
      );
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanningFile(true);
    setCameraError(null);
    setLookupError(null);
    await stopCamera();

    try {
      const fileScanner = new Html5Qrcode(fileScannerRegionId, { verbose: false });
      const decoded = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      await lookupBooking(decoded);
    } catch {
      setLookupError(
        'Could not decode a QR code from that image. Try a clearer screenshot of the booking QR or type the booking code.',
      );
    } finally {
      setScanningFile(false);
    }
  };

  const handleCheckIn = async () => {
    if (!result) return;
    setCheckingIn(true);
    setLookupError(null);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('checkin_booking', {
        p_request_key: crypto.randomUUID(),
        p_qr_token: result.booking.qr_token,
      });
      if (error) throw error;
      onCheckedIn(data.job.job_id);
      onClose();
    } catch (err) {
      setLookupError(formatRpcError(err, 'Check-in failed.'));
    } finally {
      setCheckingIn(false);
    }
  };

  const totalPhp = result
    ? result.lines.reduce((sum, line) => sum + Number(line.price), 0)
    : 0;

  const arrivalDiffMins =
    result?.allocation?.starts_at
      ? Math.round((Date.now() - new Date(result.allocation.starts_at).getTime()) / 60_000)
      : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Scan or look up booking"
      description="Scan the customer QR with the camera, upload a QR image, or type the booking code."
      className="sm:max-w-[520px]"
    >
      <div className="space-y-5">
        {/* Camera + QR Image Upload */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>QR scanner</Label>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={scanningFile}
                onClick={() => fileInputRef.current?.click()}
              >
                {scanningFile ? <Loader2 className="animate-spin" /> : <ImageUp />}
                <span>Scan image</span>
              </Button>
              <Button
                variant={cameraState === 'idle' ? 'primary' : 'secondary'}
                size="sm"
                disabled={cameraState === 'starting'}
                onClick={() => (cameraState === 'idle' ? void startCamera() : void stopCamera())}
              >
                {cameraState === 'starting' ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>Starting</span>
                  </>
                ) : cameraState === 'active' ? (
                  <>
                    <CameraOff />
                    <span>Stop camera</span>
                  </>
                ) : (
                  <>
                    <Camera />
                    <span>Start camera</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Visible immediately during 'starting' so Html5Qrcode measures real width */}
          <div
            id={scannerRegionId}
            className={
              cameraState === 'idle'
                ? 'hidden'
                : 'min-h-[260px] w-full overflow-hidden rounded-[12px] border border-hairline bg-black'
            }
          />
          {/* Hidden off-screen target for Html5Qrcode.scanFile */}
          <div id={fileScannerRegionId} className="hidden" />

          {cameraError && (
            <p className="rounded-[9px] border border-warning/30 bg-warning-soft px-3 py-2 text-[13px] text-warning">
              {cameraError}
            </p>
          )}
        </div>

        {/* Typed code fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupBooking(codeInput);
          }}
          className="space-y-1.5"
        >
          <Label htmlFor="checkin-code-input">Booking code or QR token</Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted stroke-[1.5]" />
              <Input
                id="checkin-code-input"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="SW-2026-4819"
                className="pl-9 font-mono"
              />
            </div>
            <Button type="submit" variant="secondary" disabled={!codeInput.trim() || lookingUp}>
              {lookingUp ? <Loader2 className="animate-spin" /> : 'Find'}
            </Button>
          </div>
        </form>

        {lookupError && (
          <div
            role="alert"
            className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
          >
            {lookupError}
          </div>
        )}

        {/* Found ticket stub preview */}
        {result && (
          <div className="rounded-[14px] border border-hairline bg-page p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <PlateBadge plate={result.vehicle.plate_number} size="md" />
                <p className="text-[14px] font-medium text-ink">{result.vehicle.model}</p>
                <p className="text-[13px] text-ink-secondary">{result.customer.full_name}</p>
              </div>
              <StatusChip status={result.booking.status} />
            </div>

            <div className="border-t border-hairline pt-3 text-[13px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-ink-muted">Booking code</span>
                <span className="font-mono font-medium text-ink">{result.booking.booking_code}</span>
              </div>
              {result.allocation && (
                <div className="flex justify-between">
                  <span className="text-ink-muted">Scheduled slot</span>
                  <span className="font-mono text-ink tabular-nums">
                    {formatManilaShortDate(result.allocation.starts_at)},{' '}
                    {formatManilaTime(result.allocation.starts_at)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-ink-muted">Services</span>
                <span className="text-ink text-right">
                  {result.lines.map((l) => l.service_name).join(' + ')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Total</span>
                <span className="font-mono font-medium text-ink tabular-nums">
                  {formatPhp(totalPhp)}
                </span>
              </div>
            </div>

            {arrivalDiffMins !== null && result.booking.status === 'confirmed' && (
              <p
                className={
                  arrivalDiffMins > lateGraceMinutes
                    ? 'rounded-[8px] bg-warning-soft px-3 py-1.5 text-[12px] text-warning'
                    : 'rounded-[8px] bg-positive-soft px-3 py-1.5 text-[12px] text-positive'
                }
              >
                {arrivalDiffMins > lateGraceMinutes
                  ? `Late arrival: ${arrivalDiffMins} min past slot (grace is ${lateGraceMinutes} min).`
                  : arrivalDiffMins > 0
                    ? `Within grace window (${arrivalDiffMins} min past slot).`
                    : 'Arrived on time.'}
              </p>
            )}

            {result.existing_job ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  onCheckedIn(result.existing_job!.job_id);
                  onClose();
                }}
              >
                Already checked in, open visit
              </Button>
            ) : result.booking.status === 'confirmed' ? (
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                disabled={checkingIn}
                onClick={handleCheckIn}
              >
                {checkingIn ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Checking in
                  </>
                ) : (
                  <>
                    <CheckCircle2 />
                    Check in vehicle
                  </>
                )}
              </Button>
            ) : (
              <p className="text-[13px] text-negative">
                This booking is {result.booking.status} and cannot be checked in.
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
