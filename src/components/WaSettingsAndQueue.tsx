import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
} from 'lucide-react';
import {
  buildWaMeUrl,
  type WaLogRecord,
  type WaMode,
} from '../types/app.ts';

interface WaSettingsData {
  school_id: string;
  school_name: string;
  wa_mode: WaMode;
  wa_notif_datang: boolean;
  wa_notif_terlambat: boolean;
  wa_notif_pulang: boolean;
  has_fonnte_token: boolean;
}

interface WaSettingsAndQueueProps {
  getAccessToken: () => Promise<string | null>;
  schoolId?: string | null;
  initialView?: 'settings' | 'queue';
  canEditSettings?: boolean;
  onSettingsUpdated?: () => void;
}

export function WaSettingsAndQueue({
  getAccessToken,
  schoolId,
  initialView = 'queue',
  canEditSettings = true,
  onSettingsUpdated,
}: WaSettingsAndQueueProps) {
  const [view, setView] = useState<'queue' | 'settings'>(initialView);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [logsFilter, setLogsFilter] = useState<'queue' | 'all'>('queue');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const [settings, setSettings] = useState<WaSettingsData | null>(null);
  const [logs, setLogs] = useState<WaLogRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [draftMode, setDraftMode] = useState<WaMode>('MANUAL');
  const [draftDatang, setDraftDatang] = useState(true);
  const [draftTerlambat, setDraftTerlambat] = useState(true);
  const [draftPulang, setDraftPulang] = useState(true);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMessage('Sesi login tidak ditemukan.');
        return;
      }

      const querySuffix = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
      const logsSuffix = schoolId
        ? `?schoolId=${encodeURIComponent(schoolId)}&filter=${logsFilter}`
        : `?filter=${logsFilter}`;

      const [settingsRes, logsRes] = await Promise.all([
        fetch(`/api/school/wa-settings${querySuffix}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/wa/logs${logsSuffix}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const settingsPayload = (await settingsRes.json()) as WaSettingsData & {
        error?: string;
      };
      const logsPayload = (await logsRes.json()) as {
        logs?: WaLogRecord[];
        error?: string;
      };

      if (!settingsRes.ok) {
        throw new Error(settingsPayload.error || 'Gagal memuat pengaturan WA.');
      }
      if (!logsRes.ok) {
        throw new Error(logsPayload.error || 'Gagal memuat antrean WA.');
      }

      setSettings(settingsPayload);
      setDraftMode(settingsPayload.wa_mode);
      setDraftDatang(settingsPayload.wa_notif_datang);
      setDraftTerlambat(settingsPayload.wa_notif_terlambat);
      setDraftPulang(settingsPayload.wa_notif_pulang);
      setLogs(logsPayload.logs || []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memuat data WhatsApp.'
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken, schoolId, logsFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSaveSettings() {
    if (!settings) return;
    setSavingSettings(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login berakhir.');

      const res = await fetch('/api/school/wa-settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          school_id: settings.school_id,
          wa_mode: draftMode,
          wa_notif_datang: draftDatang,
          wa_notif_terlambat: draftTerlambat,
          wa_notif_pulang: draftPulang,
        }),
      });

      const payload = (await res.json()) as WaSettingsData & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Gagal menyimpan pengaturan WA.');
      }

      setSettings(payload);
      setSuccessMessage(
        `Pengaturan WA sekolah disimpan (Mode: ${payload.wa_mode}). Pesan lama tidak dikirim ulang.`
      );
      onSettingsUpdated?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.'
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleMarkOpened(logId: string) {
    setMarkingId(logId);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) return;

      const res = await fetch(`/api/wa/logs/${logId}/mark-opened`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json()) as { log?: WaLogRecord; error?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Gagal menandai pesan sebagai dibuka.');
      }

      setLogs((prev) =>
        prev.map((item) =>
          item.id === logId
            ? { ...item, status: 'dibuka', opened_at: payload.log?.opened_at || item.opened_at }
            : item
        )
      );
      setSuccessMessage('Pesan ditandai sebagai dibuka.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui status pesan.'
      );
    } finally {
      setMarkingId(null);
    }
  }

  async function handleRetryFonnte(logId: string) {
    if (!settings) return;
    setRetryingId(logId);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login berakhir.');

      const res = await fetch(`/api/wa/logs/${logId}/retry-fonnte`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ school_id: settings.school_id }),
      });

      const payload = (await res.json()) as { log?: WaLogRecord; error?: string };
      if (!res.ok || !payload.log) {
        throw new Error(payload.error || 'Gagal mengirim via Fonnte.');
      }

      setLogs((prev) =>
        prev.map((item) => (item.id === logId ? { ...item, ...payload.log } : item))
      );

      if (payload.log.status === 'terkirim ke Fonnte') {
        setSuccessMessage('Pesan berhasil dikirim ulang ke Fonnte.');
      } else {
        setErrorMessage(
          `Kirim ulang Fonnte gagal: ${payload.log.response_detail || 'Cek kuota atau token.'}`
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengirim ulang pesan.'
      );
    } finally {
      setRetryingId(null);
    }
  }

  const queueCount = logs.filter(
    (l) => l.status === 'antrean' || l.status === 'gagal'
  ).length;

  return (
    <div className="space-y-6">
      {/* Sub-navigasi Antrean WA & Pengaturan WA */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex p-1.5 bg-slate-200/80 rounded-2xl border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setView('queue')}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              view === 'queue'
                ? 'bg-[#0B2545] text-white shadow-sm'
                : 'text-slate-700 hover:text-[#0B2545]'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>Antrean WA ({queueCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setView('settings')}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              view === 'settings'
                ? 'bg-[#0B2545] text-white shadow-sm'
                : 'text-slate-700 hover:text-[#0B2545]'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Pengaturan Mode WA</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3.5 text-sm text-red-900 flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 text-sm text-emerald-900 flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-[#0B2545] animate-spin" />
          <p className="text-sm text-slate-600">Memuat data WhatsApp sekolah...</p>
        </div>
      ) : view === 'settings' && settings ? (
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B2545]">
              Pengaturan Pengiriman WhatsApp
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {settings.school_name} · Token Fonnte per sekolah hanya dapat diisi oleh
              Developer dan disimpan terpisah di server.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              disabled={!canEditSettings}
              onClick={() => setDraftMode('MANUAL')}
              className={`p-5 rounded-2xl border text-left transition-all cursor-pointer ${
                draftMode === 'MANUAL'
                  ? 'border-[#0B2545] bg-[#0B2545]/5 ring-2 ring-[#0B2545]/20'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-base text-[#0B2545]">
                  MANUAL (wa.me)
                </span>
                <span className="text-xs font-semibold text-slate-600">Bawaan</span>
              </div>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Setiap scan masuk ke halaman Antrean WA dengan tombol Kirim WA untuk
                membuka aplikasi WhatsApp melalui tautan wa.me.
              </p>
            </button>

            <button
              type="button"
              disabled={!canEditSettings}
              onClick={() => setDraftMode('OTOMATIS')}
              className={`p-5 rounded-2xl border text-left transition-all cursor-pointer ${
                draftMode === 'OTOMATIS'
                  ? 'border-[#0B2545] bg-[#0B2545]/5 ring-2 ring-[#0B2545]/20'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-base text-[#0B2545]">
                  OTOMATIS (Fonnte)
                </span>
                <span
                  className={`text-xs font-semibold ${
                    settings.has_fonnte_token ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {settings.has_fonnte_token ? 'Token Tersedia' : 'Token Kosong'}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Server mengirim otomatis lewat API Fonnte. Jika gagal, kuota habis, atau
                token kosong, pesan otomatis masuk Antrean WA sebagai cadangan.
              </p>
            </button>
          </div>

          {draftMode === 'OTOMATIS' && !settings.has_fonnte_token && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 text-sm text-amber-950">
              Token Fonnte sekolah ini belum diisi oleh Developer. Pengiriman otomatis
              akan gagal dan masuk ke Antrean WA dengan tombol wa.me cadangan sampai
              Developer mengisi token.
            </div>
          )}

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800 mb-3">
              Jenis Notifikasi Aktif
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="min-h-[48px] flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={draftDatang}
                  disabled={!canEditSettings}
                  onChange={(e) => setDraftDatang(e.target.checked)}
                  className="w-5 h-5 accent-[#0B2545]"
                />
                <span className="text-sm font-medium text-slate-800">
                  Siswa Datang
                </span>
              </label>

              <label className="min-h-[48px] flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={draftTerlambat}
                  disabled={!canEditSettings}
                  onChange={(e) => setDraftTerlambat(e.target.checked)}
                  className="w-5 h-5 accent-[#0B2545]"
                />
                <span className="text-sm font-medium text-slate-800">
                  Siswa Terlambat
                </span>
              </label>

              <label className="min-h-[48px] flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={draftPulang}
                  disabled={!canEditSettings}
                  onChange={(e) => setDraftPulang(e.target.checked)}
                  className="w-5 h-5 accent-[#0B2545]"
                />
                <span className="text-sm font-medium text-slate-800">
                  Siswa Pulang
                </span>
              </label>
            </div>
          </div>

          {canEditSettings && (
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Perubahan mode hanya berlaku untuk notifikasi baru. Pesan lama tidak
                dikirim ulang otomatis.
              </p>
              <button
                type="button"
                onClick={() => void handleSaveSettings()}
                disabled={savingSettings}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Simpan Pengaturan WA</span>
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0B2545]">
                Antrean & Riwayat WhatsApp
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Mode aktif:{' '}
                <span className="font-semibold text-[#0B2545]">
                  {settings?.wa_mode || 'MANUAL'}
                </span>{' '}
                · Pesan mode manual dan pesan otomatis yang gagal tampil di antrean
                untuk dikirim lewat wa.me.
              </p>
            </div>

            <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 self-start">
              <button
                type="button"
                onClick={() => setLogsFilter('queue')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  logsFilter === 'queue'
                    ? 'bg-white text-[#0B2545] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                Perlu Dikirim
              </button>
              <button
                type="button"
                onClick={() => setLogsFilter('all')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  logsFilter === 'all'
                    ? 'bg-white text-[#0B2545] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                Semua Log
              </button>
            </div>
          </div>

          {logs.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center">
              <p className="text-sm font-semibold text-slate-800">
                Belum ada pesan dalam daftar ini
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Pesan WhatsApp akan muncul otomatis saat dilakukan scan absensi gerbang
                datang atau pulang siswa.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
              {logs.map((log) => {
                const waUrl = buildWaMeUrl(log.target_wa, log.pesan);
                const statusColor =
                  log.status === 'terkirim ke Fonnte' || log.status === 'dibuka'
                    ? 'text-emerald-700'
                    : log.status === 'gagal'
                      ? 'text-red-700'
                      : 'text-amber-700';

                return (
                  <div
                    key={log.id}
                    className="p-4 sm:p-5 bg-white hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <span className="font-bold text-[#0B2545]">
                          {log.student?.nama || 'Siswa'}
                        </span>
                        {log.student?.class_name && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-600">
                              {log.student.class_name}
                            </span>
                          </>
                        )}
                        <span className="text-slate-300">·</span>
                        <span className="font-mono-tabular text-xs text-slate-600">
                          {log.target_wa}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-semibold text-slate-700">
                          {log.tipe} ({log.mode})
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className={`text-xs font-bold ${statusColor}`}>
                          {log.status}
                        </span>
                      </div>

                      <p className="text-sm text-slate-700 leading-relaxed">
                        {log.pesan}
                      </p>

                      {log.response_detail && (
                        <p className="text-xs text-slate-500">
                          Keterangan: {log.response_detail}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => void handleMarkOpened(log.id)}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        {markingId === log.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ExternalLink className="w-4 h-4" />
                        )}
                        <span>Kirim WA</span>
                      </a>

                      {settings?.wa_mode === 'OTOMATIS' &&
                        settings.has_fonnte_token &&
                        log.status !== 'terkirim ke Fonnte' && (
                          <button
                            type="button"
                            onClick={() => void handleRetryFonnte(log.id)}
                            disabled={retryingId === log.id}
                            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {retryingId === log.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Send className="w-4 h-4" />
                            )}
                            <span>Kirim Ulang Fonnte</span>
                          </button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
