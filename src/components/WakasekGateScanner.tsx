import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  Keyboard,
  Loader2,
  LogIn,
  LogOut as LogOutIcon,
  Volume2,
} from 'lucide-react';
import {
  buildWaMeUrl,
  type GateScanResponse,
  type SchoolRecord,
} from '../types/app.ts';

interface WakasekGateScannerProps {
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
}

function playFeedbackTone(type: 'success' | 'error') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (type === 'success') {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(784, now);
      osc1.frequency.setValueAtTime(1046.5, now + 0.09);
      gain1.gain.setValueAtTime(0.18, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.25);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.setValueAtTime(180, now + 0.14);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  } catch {
    // Abaikan jika browser memblokir AudioContext
  }
}

export function WakasekGateScanner({
  school,
  getAccessToken,
}: WakasekGateScannerProps) {
  const [scanMode, setScanMode] = useState<'DATANG' | 'PULANG'>('DATANG');
  const scanModeRef = useRef<'DATANG' | 'PULANG'>('DATANG');
  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  const [nisInput, setNisInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [lastResult, setLastResult] = useState<GateScanResponse | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [waOpenedForId, setWaOpenedForId] = useState<string | null>(null);

  const usbInputRef = useRef<HTMLInputElement | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cooldownRef = useRef<{ nis: string; at: number } | null>(null);
  const processingRef = useRef(false);

  const submitScan = useCallback(
    async (rawNis: string) => {
      const cleanNis = rawNis.trim();
      if (!cleanNis || processingRef.current) return;

      processingRef.current = true;
      setSubmitting(true);
      setLastError(null);
      setWaOpenedForId(null);

      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan.');
        }

        const res = await fetch('/api/wakasek/gate/scan', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            nis: cleanNis,
            mode: scanModeRef.current,
          }),
        });

        const payload = (await res.json()) as GateScanResponse & {
          error?: string;
        };

        if (!res.ok) {
          playFeedbackTone('error');
          setLastResult(null);
          setLastError(payload.error || 'Gagal mencatat absensi.');
          return;
        }

        playFeedbackTone('success');
        setLastResult(payload);
        setLastError(null);
      } catch (err) {
        playFeedbackTone('error');
        setLastResult(null);
        setLastError(
          err instanceof Error ? err.message : 'Terjadi gangguan jaringan.'
        );
      } finally {
        setSubmitting(false);
        processingRef.current = false;
        setNisInput('');
        usbInputRef.current?.focus();
      }
    },
    [getAccessToken]
  );

  async function stopCamera() {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // Ignore stop errors if already stopped
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setCameraError(null);
    if (cameraActive) {
      await stopCamera();
      return;
    }

    try {
      const scanner = new Html5Qrcode('gate-barcode-reader', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
        verbose: false,
      });
      scannerRef.current = scanner;
      setCameraActive(true);

      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 260, height: 130 },
        },
        (decodedText) => {
          const now = Date.now();
          const last = cooldownRef.current;
          if (last && last.nis === decodedText && now - last.at < 2600) {
            return;
          }
          cooldownRef.current = { nis: decodedText, at: now };
          void submitScan(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
    } catch (err) {
      setCameraActive(false);
      scannerRef.current = null;
      setCameraError(
        err instanceof Error
          ? `Kamera tidak dapat dibuka: ${err.message}. Pastikan izin kamera diaktifkan atau gunakan scanner USB.`
          : 'Gagal mengakses kamera belakang perangkat.'
      );
    }
  }

  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  async function handleUsbSubmit(e: FormEvent) {
    e.preventDefault();
    await submitScan(nisInput);
  }

  async function handleMarkWaOpened(logId: string) {
    try {
      const token = await getAccessToken();
      if (!token) return;
      await fetch(`/api/wa/logs/${logId}/mark-opened`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      setWaOpenedForId(logId);
    } catch {
      // Abaikan error non-blocking saat menandai dibuka
    }
  }

  const resultWaLog = lastResult?.waResult?.log;
  const resultWaUrl =
    lastResult?.waResult?.waMeUrl ||
    (resultWaLog ? buildWaMeUrl(resultWaLog.target_wa, resultWaLog.pesan) : null);

  return (
    <div className="space-y-6">
      {/* Pemilih Mode DATANG vs PULANG */}
      <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B2545]">
              Scan Absensi Gerbang
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Batas terlambat:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {school?.batas_jam_terlambat?.slice(0, 5) || '07:15'}
              </span>{' '}
              ({school?.zona_waktu || 'WIB'}) · Mode WA:{' '}
              <span className="font-semibold text-[#0B2545]">
                {school?.wa_mode || 'MANUAL'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Volume2 className="w-4 h-4 text-[#0B2545]" />
            <span>Bunyi tanda aktif</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 p-1.5 bg-slate-100 rounded-2xl border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setScanMode('DATANG');
              setLastError(null);
              usbInputRef.current?.focus();
            }}
            className={`min-h-[54px] px-4 py-3 rounded-xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all cursor-pointer ${
              scanMode === 'DATANG'
                ? 'bg-[#0B2545] text-white shadow-sm'
                : 'text-slate-600 hover:text-[#0B2545]'
            }`}
          >
            <LogIn className="w-5 h-5" />
            <span>MODE DATANG</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScanMode('PULANG');
              setLastError(null);
              usbInputRef.current?.focus();
            }}
            className={`min-h-[54px] px-4 py-3 rounded-xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all cursor-pointer ${
              scanMode === 'PULANG'
                ? 'bg-[#0B2545] text-white shadow-sm'
                : 'text-slate-600 hover:text-[#0B2545]'
            }`}
          >
            <LogOutIcon className="w-5 h-5" />
            <span>MODE PULANG</span>
          </button>
        </div>

        {/* Input USB Scanner / Manual + Tombol Kamera HP */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleUsbSubmit}
            className="lg:col-span-7 space-y-3 bg-slate-50 rounded-2xl border border-slate-200 p-4 sm:p-5"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0B2545]">
              <Keyboard className="w-4 h-4" />
              <span>Scanner Barcode USB / Input NIS Manual</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                ref={usbInputRef}
                type="text"
                autoFocus
                value={nisInput}
                onChange={(e) => setNisInput(e.target.value)}
                placeholder="Arahkan scanner USB ke kartu atau ketik NIS..."
                disabled={submitting}
                className="flex-1 min-h-[50px] px-4 py-3 rounded-xl border border-slate-300 bg-white font-mono-tabular text-base focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
              />
              <button
                type="submit"
                disabled={submitting || !nisInput.trim()}
                className="min-h-[50px] px-6 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Catat {scanMode}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-slate-50 rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0B2545]">
                <Camera className="w-4 h-4" />
                <span>Kamera Belakang HP</span>
              </div>
              <button
                type="button"
                onClick={() => void startCamera()}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                  cameraActive
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-[#0B2545] hover:bg-[#13315C] text-white'
                }`}
              >
                {cameraActive ? (
                  <>
                    <CameraOff className="w-4 h-4" />
                    <span>Matikan Kamera</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>Aktifkan Kamera</span>
                  </>
                )}
              </button>
            </div>

            {cameraError && (
              <p className="text-xs text-red-700 leading-relaxed">{cameraError}</p>
            )}

            <div
              id="gate-barcode-reader"
              className={`w-full overflow-hidden rounded-xl bg-slate-900 ${
                cameraActive ? 'min-h-[220px]' : 'h-0'
              }`}
            />

            {!cameraActive && !cameraError && (
              <p className="text-xs text-slate-500">
                Tekan &quot;Aktifkan Kamera&quot; untuk memindai barcode Code128 dari
                kamera belakang ponsel.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Hasil Scan Terakhir */}
      {lastError && (
        <div
          role="alert"
          className="rounded-3xl bg-red-50 border-2 border-red-300 p-6 flex items-start gap-4"
        >
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-red-700">
              Scan Ditolak
            </p>
            <h3 className="font-display text-lg sm:text-xl font-bold text-red-950 mt-0.5">
              {lastError}
            </h3>
          </div>
        </div>
      )}

      {lastResult && (
        <div
          role="status"
          className={`rounded-3xl border-2 p-6 space-y-4 ${
            lastResult.status === 'TERLAMBAT'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-emerald-50 border-emerald-300'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  lastResult.status === 'TERLAMBAT'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <p
                  className={`text-xs font-bold uppercase tracking-wide ${
                    lastResult.status === 'TERLAMBAT'
                      ? 'text-amber-800'
                      : 'text-emerald-800'
                  }`}
                >
                  Absensi Tercatat · {lastResult.status}
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                  {lastResult.student.nama}
                </h3>
                <p className="text-sm text-slate-700 mt-0.5">
                  Kelas <span className="font-semibold">{lastResult.student.class_name}</span>{' '}
                  · NIS{' '}
                  <span className="font-mono-tabular font-semibold">
                    {lastResult.student.nis}
                  </span>{' '}
                  · Pukul{' '}
                  <span className="font-mono-tabular font-bold">{lastResult.jam}</span> (
                  {lastResult.tanggal})
                </p>
              </div>
            </div>
          </div>

          {/* Status Notifikasi WA + Tombol Kirim WA (Manual / Cadangan) */}
          <div className="pt-4 border-t border-slate-300/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-slate-800">
              {lastResult.waResult.skipped ? (
                <span>
                  Notifikasi WA dilewati: {lastResult.waResult.skipReason}
                </span>
              ) : lastResult.waResult.error ? (
                <span className="text-red-800 font-medium">
                  WA gagal diproses: {lastResult.waResult.error}
                </span>
              ) : resultWaLog ? (
                <span>
                  Status WA ({resultWaLog.mode}):{' '}
                  <strong
                    className={
                      resultWaLog.status === 'terkirim ke Fonnte' ||
                      waOpenedForId === resultWaLog.id
                        ? 'text-emerald-800'
                        : resultWaLog.status === 'gagal'
                          ? 'text-red-800'
                          : 'text-amber-900'
                    }
                  >
                    {waOpenedForId === resultWaLog.id
                      ? 'dibuka'
                      : resultWaLog.status}
                  </strong>
                  {resultWaLog.response_detail ? ` · ${resultWaLog.response_detail}` : ''}
                </span>
              ) : null}
            </div>

            {resultWaLog &&
              resultWaLog.status !== 'terkirim ke Fonnte' &&
              resultWaUrl && (
                <a
                  href={resultWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleMarkWaOpened(resultWaLog.id)}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>
                    {waOpenedForId === resultWaLog.id
                      ? 'Sudah Dibuka (Kirim Ulang WA)'
                      : 'Kirim WA'}
                  </span>
                </a>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
