import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type {
  ClassRecord,
  DailyRecapRow,
  MonthlyRecapRow,
  SchoolRecord,
} from '../types/app.ts';

interface WakasekRecapViewProps {
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
}

interface RecapApiResponse {
  schoolName: string;
  zonaWaktu: string;
  periodLabel: string;
  dailyRows: DailyRecapRow[];
  monthlyRows: MonthlyRecapRow[];
  summary: {
    totalSiswa: number;
    tepatWaktu: number;
    terlambat: number;
    pulang: number;
    belumDatang: number;
  };
}

function getTodayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function WakasekRecapView({
  getAccessToken,
}: WakasekRecapViewProps) {
  const [recapType, setRecapType] = useState<'daily' | 'monthly'>('daily');
  const [dateValue, setDateValue] = useState(getTodayLocalIso);
  const [monthValue, setMonthValue] = useState(() => getTodayLocalIso().slice(0, 7));
  const [classId, setClassId] = useState('');

  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [recap, setRecap] = useState<RecapApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadClasses = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/wakasek/classes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { classes?: ClassRecord[] };
        setClasses(data.classes || []);
      }
    } catch {
      // Non-blocking
    }
  }, [getAccessToken]);

  const loadRecap = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const params = new URLSearchParams();
      params.set('type', recapType);
      if (recapType === 'daily') {
        params.set('date', dateValue);
      } else {
        params.set('month', monthValue);
      }
      if (classId) {
        params.set('classId', classId);
      }

      const res = await fetch(`/api/wakasek/attendance/recap?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json()) as RecapApiResponse & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Gagal memuat rekap absensi.');
      }
      setRecap(payload);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memuat rekap absensi.'
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken, recapType, dateValue, monthValue, classId]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    void loadRecap();
  }, [loadRecap]);

  async function handleExportExcel() {
    setExporting(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const params = new URLSearchParams();
      params.set('type', recapType);
      if (recapType === 'daily') {
        params.set('date', dateValue);
      } else {
        params.set('month', monthValue);
      }
      if (classId) {
        params.set('classId', classId);
      }

      const res = await fetch(`/api/wakasek/attendance/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const errJson = (await res.json()) as { error?: string };
        throw new Error(errJson.error || 'Gagal mengekspor Excel.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-absensi-${recapType}-${
        recapType === 'daily' ? dateValue : monthValue
      }.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengekspor file Excel.'
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B2545]">
              Rekap Absensi Gerbang
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Pantau rekap harian dan bulanan per kelas serta ekspor laporan ke Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadRecap()}
              disabled={loading}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting || loading}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Ekspor Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setRecapType('daily')}
              className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                recapType === 'daily'
                  ? 'bg-[#0B2545] text-white shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Harian
            </button>
            <button
              type="button"
              onClick={() => setRecapType('monthly')}
              className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                recapType === 'monthly'
                  ? 'bg-[#0B2545] text-white shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Bulanan
            </button>
          </div>

          {recapType === 'daily' ? (
            <input
              type="date"
              value={dateValue}
              onChange={(e) => setDateValue(e.target.value)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono-tabular text-sm"
            />
          ) : (
            <input
              type="month"
              value={monthValue}
              onChange={(e) => setMonthValue(e.target.value)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono-tabular text-sm"
            />
          )}

          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </select>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-900 flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Ringkasan Angka */}
        {recap && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Total Siswa</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0B2545] font-mono-tabular">
                {recap.summary.totalSiswa}
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4">
              <p className="text-xs font-medium text-emerald-800">Tepat Waktu</p>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-800 font-mono-tabular">
                {recap.summary.tepatWaktu}
              </p>
            </div>
            <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4">
              <p className="text-xs font-medium text-amber-800">Terlambat</p>
              <p className="mt-1 font-display text-2xl font-bold text-amber-800 font-mono-tabular">
                {recap.summary.terlambat}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">
                {recapType === 'daily' ? 'Sudah Pulang' : 'Total Scan Pulang'}
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0B2545] font-mono-tabular">
                {recap.summary.pulang}
              </p>
            </div>
          </div>
        )}

        {/* Tabel Rekap */}
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Memuat data rekap...</span>
          </div>
        ) : recap && recapType === 'daily' ? (
          recap.dailyRows.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
              Belum ada siswa aktif untuk filter yang dipilih.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">NIS</th>
                    <th className="py-3 px-4">Nama Siswa</th>
                    <th className="py-3 px-4">Kelas</th>
                    <th className="py-3 px-4">Jam Datang</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Jam Pulang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recap.dailyRows.map((r) => (
                    <tr key={r.student_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-tabular text-xs text-slate-700">
                        {r.nis}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {r.nama}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{r.class_name}</td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-800">
                        {r.jam_datang || '-'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-bold ${
                            r.status_kehadiran === 'TEPAT WAKTU'
                              ? 'text-emerald-700'
                              : r.status_kehadiran === 'TERLAMBAT'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {r.status_kehadiran}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-800">
                        {r.jam_pulang || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : recap && recap.monthlyRows.length > 0 ? (
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">NIS</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4 text-right">Total Hadir</th>
                  <th className="py-3 px-4 text-right">Tepat Waktu</th>
                  <th className="py-3 px-4 text-right">Terlambat</th>
                  <th className="py-3 px-4 text-right">Total Pulang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recap.monthlyRows.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-700">
                      {r.nis}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {r.nama}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{r.class_name}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {r.total_hadir}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-emerald-700 font-semibold">
                      {r.tepat_waktu}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-amber-700 font-semibold">
                      {r.terlambat}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular">
                      {r.total_pulang}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
            Belum ada data absensi pada periode ini.
          </div>
        )}
      </section>
    </div>
  );
}
