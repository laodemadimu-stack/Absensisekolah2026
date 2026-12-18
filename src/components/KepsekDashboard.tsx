import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Filter,
  LayoutGrid,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import type {
  KepsekDashboardResponse,
  KepsekScheduleTile,
  SchoolRecord,
  UserProfile,
} from '../types/app.ts';

interface KepsekDashboardProps {
  profile: UserProfile;
  school: SchoolRecord | null;
  supabase: SupabaseClient;
  getAccessToken: () => Promise<string | null>;
  noticeMessage?: string | null;
  onLogout: () => void;
}

interface RealtimeNotification {
  id: string;
  title: string;
  detail: string;
  time: string;
}

export function KepsekDashboard({
  profile,
  school,
  supabase,
  getAccessToken,
  noticeMessage,
  onLogout,
}: KepsekDashboardProps) {
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('');
  const [teacherFilter, setTeacherFilter] = useState<string>('');
  const [colorFilter, setColorFilter] = useState<'SEMUA' | 'HIJAU' | 'MERAH' | 'ABU-ABU'>(
    'SEMUA'
  );

  const [dashboard, setDashboard] = useState<KepsekDashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<RealtimeNotification[]>([]);

  const previousTilesRef = useRef<Map<string, KepsekScheduleTile>>(new Map());
  const selectedDateRef = useRef<string>(selectedDate);
  selectedDateRef.current = selectedDate;

  const fetchDashboard = useCallback(
    async (options?: { silent?: boolean; notifyScheduleId?: string }) => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setErrorMessage(null);

      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login tidak ditemukan.');
        }

        const params = new URLSearchParams();
        if (selectedDate) params.set('date', selectedDate);
        if (classFilter) params.set('classId', classFilter);
        if (teacherFilter) params.set('teacherId', teacherFilter);

        const query = params.toString();
        const res = await fetch(`/api/kepsek/dashboard${query ? `?${query}` : ''}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await res.json()) as KepsekDashboardResponse & {
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || 'Gagal memuat dashboard Kepala Sekolah.');
        }

        // Deteksi perubahan status kotak ke HIJAU untuk memunculkan notifikasi realtime
        if (silent && payload.tiles) {
          const prevMap = previousTilesRef.current;
          const newlyCheckedIn = payload.tiles.filter((tile) => {
            if (tile.tile_color !== 'HIJAU') return false;
            if (options?.notifyScheduleId && tile.schedule_id === options.notifyScheduleId) {
              return true;
            }
            const prev = prevMap.get(tile.schedule_id);
            return prev && prev.tile_color !== 'HIJAU';
          });

          if (newlyCheckedIn.length > 0) {
            setNotifications((prev) => {
              const added = newlyCheckedIn.map((tile) => ({
                id: `${tile.schedule_id}-${Date.now()}`,
                title: `${tile.teacher_name} baru masuk kelas`,
                detail: `${tile.mapel} · Kelas ${tile.class_name}`,
                time: tile.jam_masuk_local || payload.serverTimeHm,
              }));
              return [...added, ...prev].slice(0, 4);
            });
          }
        }

        const nextMap = new Map<string, KepsekScheduleTile>();
        for (const t of payload.tiles) {
          nextMap.set(t.schedule_id, t);
        }
        previousTilesRef.current = nextMap;

        setDashboard(payload);
        if (!selectedDate && payload.selectedDate) {
          setSelectedDate(payload.selectedDate);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Gagal memuat dashboard Kepala Sekolah.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getAccessToken, selectedDate, classFilter, teacherFilter]
  );

  useEffect(() => {
    void fetchDashboard({ silent: false });
  }, [fetchDashboard]);

  // Langganan Supabase Realtime untuk perubahan absensi guru & kehadiran gerbang siswa
  useEffect(() => {
    const schoolId = school?.id;
    if (!schoolId) return;

    const channel = supabase
      .channel(`kepsek-realtime-${schoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'teacher_checkins',
          filter: `school_id=eq.${schoolId}`,
        },
        (payload) => {
          const newRecord = payload.new as
            | { schedule_id?: string; tanggal?: string }
            | undefined;
          const activeDate = selectedDateRef.current;
          if (!activeDate || !newRecord?.tanggal || newRecord.tanggal === activeDate) {
            void fetchDashboard({
              silent: true,
              notifyScheduleId:
                payload.eventType === 'INSERT' ? newRecord?.schedule_id : undefined,
            });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'gate_attendance',
          filter: `school_id=eq.${schoolId}`,
        },
        (payload) => {
          const newRecord = payload.new as { tanggal?: string } | undefined;
          const activeDate = selectedDateRef.current;
          if (!activeDate || !newRecord?.tanggal || newRecord.tanggal === activeDate) {
            void fetchDashboard({ silent: true });
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, school?.id, fetchDashboard]);

  // Pembaruan berkala tiap 30 detik agar kotak ABU-ABU otomatis berubah MERAH saat jam mulai terlewati
  useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchDashboard({ silent: true });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [fetchDashboard]);

  async function handleExportExcel() {
    setExporting(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const params = new URLSearchParams();
      if (selectedDate) params.set('date', selectedDate);
      if (classFilter) params.set('classId', classFilter);
      if (teacherFilter) params.set('teacherId', teacherFilter);

      const query = params.toString();
      const res = await fetch(`/api/kepsek/export${query ? `?${query}` : ''}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Gagal mengekspor laporan.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `laporan-kepsek-${selectedDate || dashboard?.todayDate || 'harian'}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengekspor laporan Excel.'
      );
    } finally {
      setExporting(false);
    }
  }

  function dismissNotification(id: string) {
    setNotifications((prev) => prev.filter((item) => item.id !== id));
  }

  const filteredTiles = useMemo(() => {
    const list = dashboard?.tiles || [];
    if (colorFilter === 'SEMUA') return list;
    return list.filter((t) => t.tile_color === colorFilter);
  }, [dashboard?.tiles, colorFilter]);

  const isViewingToday =
    !dashboard || !selectedDate || selectedDate === dashboard.todayDate;

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col bg-[#0B2545] text-white p-6 justify-between shrink-0">
        <div>
          <div className="flex items-center gap-3 pb-6 border-b border-white/15">
            <div className="w-10 h-10 rounded-xl bg-[#13315C] border border-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <span className="font-display font-bold text-base block truncate">
                Kontrol Sekolah
              </span>
              <span className="text-xs text-slate-300 block truncate">
                Kepala Sekolah
              </span>
            </div>
          </div>

          <nav className="mt-6 space-y-1.5">
            <div className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/15 text-white text-sm font-medium flex items-center gap-3">
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>Pantau Realtime</span>
            </div>
          </nav>

          <div className="mt-6 rounded-2xl bg-white/10 border border-white/15 p-4 space-y-2 text-xs text-slate-200">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Eye className="w-4 h-4 shrink-0" />
              <span>Mode Hanya Lihat</span>
            </div>
            <p className="leading-relaxed text-slate-300">
              Dashboard ini memantau kehadiran guru dan siswa secara langsung tanpa
              mengubah data absensi.
            </p>
          </div>
        </div>

        <div className="pt-6 border-t border-white/15">
          <div className="mb-4 px-1">
            <p className="text-sm font-semibold text-white truncate">{profile.nama}</p>
            <p className="text-xs text-slate-300 truncate mt-0.5">
              {school?.nama || '-'}
            </p>
            <p className="text-xs text-slate-400 font-mono-tabular mt-0.5">
              NIP {profile.nip}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0B2545] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="font-display font-bold text-sm text-[#0B2545] block truncate">
              {school?.nama || 'Kontrol Sekolah'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-10 pb-12">
        <div className="max-w-6xl mx-auto space-y-6">
          {noticeMessage && (
            <div
              role="alert"
              className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 text-sm text-amber-950 flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span>{noticeMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3.5 text-sm text-red-900 flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Notifikasi Realtime saat guru baru menyimpan absen */}
          {notifications.length > 0 && (
            <div className="space-y-2" aria-live="polite">
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  className="rounded-2xl bg-emerald-50 border border-emerald-300 px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <BellRing className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-emerald-950 truncate">
                        {notif.title}
                      </p>
                      <p className="text-xs text-emerald-800">
                        {notif.detail} · Masuk pukul{' '}
                        <span className="font-mono-tabular font-semibold">
                          {notif.time}
                        </span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissNotification(notif.id)}
                    aria-label="Tutup notifikasi"
                    className="w-8 h-8 rounded-lg hover:bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Header Dashboard */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div>
              <p className="text-xs sm:text-sm font-medium text-slate-500">
                Pemantauan Kehadiran Mengajar & Siswa ·{' '}
                {dashboard
                  ? `${dashboard.hariNama}, ${dashboard.selectedDate} · Jam Server ${dashboard.serverTimeHm} ${dashboard.zonaWaktu}`
                  : school?.zona_waktu || 'WIB'}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
                {dashboard?.schoolName || school?.nama || 'Dashboard Kepala Sekolah'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Kotak jadwal otomatis berubah hijau seketika saat guru menyimpan absensi
                kelas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void fetchDashboard({ silent: true })}
                disabled={refreshing || loading}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${refreshing || loading ? 'animate-spin' : ''}`}
                />
                <span>Segarkan</span>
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
                <span>Ekspor Laporan</span>
              </button>
            </div>
          </section>

          {/* Ringkasan Guru & Siswa */}
          <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-emerald-700">
                <span className="text-xs font-semibold">Guru Sudah Masuk</span>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-[#0B2545]">
                {dashboard?.summary.guruSudahMasuk ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                dari {dashboard?.summary.totalJadwal ?? 0} jadwal
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-red-700">
                <span className="text-xs font-semibold">Guru Belum Masuk</span>
                <AlertTriangle className="w-4 h-4 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-red-700">
                {dashboard?.summary.guruBelumMasuk ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Melewati jam mulai</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-slate-700">
                <span className="text-xs font-semibold">Siswa Hadir</span>
                <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-[#0B2545]">
                {dashboard?.summary.siswaHadir ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                dari {dashboard?.summary.totalSiswa ?? 0} siswa
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-amber-700">
                <span className="text-xs font-semibold">Siswa Terlambat</span>
                <Clock className="w-4 h-4 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-amber-700">
                {dashboard?.summary.siswaTerlambat ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Masuk gerbang lewat batas</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-[#0B2545]">
                <span className="text-xs font-semibold">Siswa Pulang</span>
                <Users className="w-4 h-4 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-[#0B2545]">
                {dashboard?.summary.siswaPulang ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Sudah scan pulang</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span className="text-xs font-semibold">Siswa Tidak Hadir</span>
                <UserX className="w-4 h-4 text-red-600 shrink-0" />
              </div>
              <p className="mt-2 font-mono-tabular text-2xl sm:text-3xl font-bold text-slate-800">
                {dashboard?.summary.siswaTidakHadir ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Belum scan datang</p>
            </div>
          </section>

          {/* Filter Tanggal, Kelas, Guru & Status Warna */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B2545]">
                <Filter className="w-4 h-4" />
                <span>Filter Pemantauan</span>
              </div>

              {!isViewingToday && dashboard?.todayDate && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(dashboard.todayDate)}
                  className="text-xs font-semibold text-[#0B2545] hover:underline cursor-pointer"
                >
                  Kembali ke Hari Ini ({dashboard.todayDate})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  value={selectedDate || dashboard?.todayDate || ''}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-mono-tabular text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kelas
                </label>
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Semua Kelas</option>
                  {(dashboard?.filters.classes || []).map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Guru Mapel
                </label>
                <select
                  value={teacherFilter}
                  onChange={(e) => setTeacherFilter(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Semua Guru</option>
                  {(dashboard?.filters.teachers || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Status Jadwal
                </label>
                <select
                  value={colorFilter}
                  onChange={(e) =>
                    setColorFilter(
                      e.target.value as 'SEMUA' | 'HIJAU' | 'MERAH' | 'ABU-ABU'
                    )
                  }
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="SEMUA">Semua Status ({dashboard?.tiles.length ?? 0})</option>
                  <option value="HIJAU">
                    HIJAU · Sudah Masuk ({dashboard?.summary.guruSudahMasuk ?? 0})
                  </option>
                  <option value="MERAH">
                    MERAH · Belum Masuk ({dashboard?.summary.guruBelumMasuk ?? 0})
                  </option>
                  <option value="ABU-ABU">
                    ABU-ABU · Belum Dimulai ({dashboard?.summary.guruBelumMulai ?? 0})
                  </option>
                </select>
              </div>
            </div>
          </section>

          {/* Grid Kotak Jadwal Mengajar */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B2545]">
                Kotak Jadwal Mengajar · {dashboard?.hariNama || '-'}{' '}
                <span className="font-mono-tabular text-sm font-medium text-slate-500">
                  ({filteredTiles.length} jadwal)
                </span>
              </h2>

              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>HIJAU: Guru Sudah Masuk</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-700" />
                  <span>MERAH: Terlambat / Belum Masuk</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-slate-500" />
                  <span>ABU-ABU: Belum Dimulai</span>
                </span>
              </div>
            </div>

            {loading ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-12 flex items-center justify-center gap-2.5 text-sm text-slate-600">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Memuat kotak jadwal mengajar...</span>
              </div>
            ) : filteredTiles.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
                <p className="text-base font-semibold text-slate-800">
                  Tidak ada jadwal mengajar yang sesuai dengan filter.
                </p>
                <p className="text-sm text-slate-500">
                  Coba ubah tanggal, kelas, guru, atau pilih status Semua.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredTiles.map((tile) => {
                  const isHijau = tile.tile_color === 'HIJAU';
                  const isMerah = tile.tile_color === 'MERAH';

                  const cardClasses = isHijau
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : isMerah
                      ? 'bg-red-50 border-red-300 text-red-950'
                      : 'bg-slate-100 border-slate-300 text-slate-900';

                  const headerStatusClasses = isHijau
                    ? 'text-emerald-800'
                    : isMerah
                      ? 'text-red-800'
                      : 'text-slate-600';

                  return (
                    <article
                      key={tile.schedule_id}
                      className={`rounded-3xl border p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors ${cardClasses}`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs font-bold">
                          <span className={`inline-flex items-center gap-1.5 ${headerStatusClasses}`}>
                            {isHijau ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            ) : isMerah ? (
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                            ) : (
                              <Clock className="w-4 h-4 shrink-0" />
                            )}
                            <span>
                              {tile.tile_color} · {tile.status_label}
                            </span>
                          </span>

                          <span className="font-mono-tabular text-slate-700">
                            Jam ke-{tile.jam_ke_awal} s.d. {tile.jam_ke_akhir}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-display text-lg font-bold leading-snug">
                            {tile.teacher_name}
                          </h3>
                          <p className="text-sm font-semibold mt-0.5">
                            {tile.mapel} · Kelas {tile.class_name}
                          </p>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-black/10 flex items-center justify-between gap-2 text-xs font-mono-tabular">
                        <span>
                          Jadwal: {tile.jam_mulai.slice(0, 5)} - {tile.jam_selesai.slice(0, 5)}
                        </span>
                        <span className="font-bold">
                          {tile.jam_masuk_local
                            ? `Masuk ${tile.jam_masuk_local}`
                            : isMerah
                              ? 'Belum masuk'
                              : 'Menunggu'}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
