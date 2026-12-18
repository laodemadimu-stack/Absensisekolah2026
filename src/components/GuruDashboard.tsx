import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  DAY_NAMES_ID,
  type ClassAttendanceStatus,
  type ClassRecord,
  type ScheduleRecord,
  type SchoolRecord,
  type TeachingHistoryItem,
  type TodayScheduleItem,
  type UserProfile,
} from '../types/app.ts';

interface GuruDashboardProps {
  profile: UserProfile;
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
  noticeMessage?: string | null;
  onLogout: () => void;
}

type GuruTab = 'masuk-kelas' | 'jadwal' | 'riwayat';

interface ClassStudentRow {
  id: string;
  nis: string;
  nama: string;
  status: ClassAttendanceStatus;
  keterangan: string;
}

const ATTENDANCE_OPTIONS: ClassAttendanceStatus[] = [
  'Hadir',
  'Sakit',
  'Izin',
  'Alpa',
];

export function GuruDashboard({
  profile,
  school,
  getAccessToken,
  noticeMessage,
  onLogout,
}: GuruDashboardProps) {
  const [activeTab, setActiveTab] = useState<GuruTab>('masuk-kelas');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Data Masuk Kelas
  const [serverTimeLabel, setServerTimeLabel] = useState('');
  const [todayDayName, setTodayDayName] = useState('');
  const [todaySchedules, setTodaySchedules] = useState<TodayScheduleItem[]>([]);

  // Roster Absen Kelas Aktif
  const [activeSchedule, setActiveSchedule] = useState<TodayScheduleItem | null>(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterStudents, setRosterStudents] = useState<ClassStudentRow[]>([]);
  const [rosterReadOnly, setRosterReadOnly] = useState(false);
  const [catatanKelas, setCatatanKelas] = useState('');
  const [savingAttendance, setSavingAttendance] = useState(false);

  // Data Jadwal Saya
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [schedClassId, setSchedClassId] = useState('');
  const [schedMapel, setSchedMapel] = useState(profile.mapel || '');
  const [schedHari, setSchedHari] = useState(1);
  const [schedJamAwal, setSchedJamAwal] = useState(1);
  const [schedJamAkhir, setSchedJamAkhir] = useState(2);
  const [schedMulai, setSchedMulai] = useState('07:00');
  const [schedSelesai, setSchedSelesai] = useState('08:30');
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Riwayat Mengajar
  const [history, setHistory] = useState<TeachingHistoryItem[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const [todayRes, schedRes, classesRes, historyRes] = await Promise.all([
        fetch('/api/guru/today', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/guru/schedules', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/guru/classes', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/guru/history', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const todayData = (await todayRes.json()) as {
        schoolNow?: { dateDisplay: string; timeHm: string };
        zonaWaktu?: string;
        hariNama?: string;
        schedules?: TodayScheduleItem[];
        error?: string;
      };
      const schedData = (await schedRes.json()) as {
        schedules?: ScheduleRecord[];
        error?: string;
      };
      const classData = (await classesRes.json()) as {
        classes?: ClassRecord[];
        error?: string;
      };
      const historyData = (await historyRes.json()) as {
        history?: TeachingHistoryItem[];
        error?: string;
      };

      if (!todayRes.ok) throw new Error(todayData.error || 'Gagal memuat jadwal hari ini.');
      if (!schedRes.ok) throw new Error(schedData.error || 'Gagal memuat jadwal.');
      if (!classesRes.ok) throw new Error(classData.error || 'Gagal memuat kelas.');
      if (!historyRes.ok) throw new Error(historyData.error || 'Gagal memuat riwayat.');

      setTodaySchedules(todayData.schedules || []);
      setTodayDayName(todayData.hariNama || '');
      if (todayData.schoolNow) {
        setServerTimeLabel(
          `${todayData.schoolNow.dateDisplay} · ${todayData.schoolNow.timeHm} ${
            todayData.zonaWaktu || school?.zona_waktu || 'WIB'
          }`
        );
      }

      setSchedules(schedData.schedules || []);
      const loadedClasses = classData.classes || [];
      setClasses(loadedClasses);
      if (loadedClasses.length > 0) {
        setSchedClassId((prev) => prev || loadedClasses[0].id);
      }
      setHistory(historyData.history || []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memuat data guru.'
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken, school?.zona_waktu]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function openClassAttendance(schedule: TodayScheduleItem) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setActiveSchedule(schedule);
    setRosterLoading(true);
    setCatatanKelas(schedule.checkin?.catatan || '');

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/guru/schedules/${schedule.id}/students`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json()) as {
        alreadyCheckedIn?: boolean;
        students?: ClassStudentRow[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Gagal memuat daftar siswa kelas.');
      }

      setRosterReadOnly(Boolean(payload.alreadyCheckedIn));
      setRosterStudents(payload.students || []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuka absensi kelas.'
      );
      setActiveSchedule(null);
    } finally {
      setRosterLoading(false);
    }
  }

  function updateStudentStatus(studentId: string, status: ClassAttendanceStatus) {
    setRosterStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, status } : s))
    );
  }

  function setAllHadir() {
    setRosterStudents((prev) => prev.map((s) => ({ ...s, status: 'Hadir' })));
  }

  async function handleSaveAttendance() {
    if (!activeSchedule) return;
    setSavingAttendance(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch('/api/guru/checkins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          schedule_id: activeSchedule.id,
          catatan: catatanKelas.trim() || null,
          attendance: rosterStudents.map((s) => ({
            student_id: s.id,
            status: s.status,
            keterangan: s.keterangan || null,
          })),
        }),
      });

      const payload = (await res.json()) as {
        jam_masuk_local?: string;
        savedCount?: number;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Gagal menyimpan absensi kelas.');
      }

      setSuccessMessage(
        `Absensi ${activeSchedule.class_name} (${activeSchedule.mapel}) disimpan untuk ${payload.savedCount ?? rosterStudents.length} siswa. Anda tercatat masuk pukul ${payload.jam_masuk_local}.`
      );
      setActiveSchedule(null);
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan absensi kelas.'
      );
    } finally {
      setSavingAttendance(false);
    }
  }

  function resetScheduleForm() {
    setEditingScheduleId(null);
    setSchedMapel(profile.mapel || '');
    setSchedHari(1);
    setSchedJamAwal(1);
    setSchedJamAkhir(2);
    setSchedMulai('07:00');
    setSchedSelesai('08:30');
  }

  function startEditSchedule(s: ScheduleRecord) {
    setEditingScheduleId(s.id);
    setSchedClassId(s.class_id);
    setSchedMapel(s.mapel);
    setSchedHari(s.hari);
    setSchedJamAwal(s.jam_ke_awal);
    setSchedJamAkhir(s.jam_ke_akhir);
    setSchedMulai(s.jam_mulai.slice(0, 5));
    setSchedSelesai(s.jam_selesai.slice(0, 5));
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSaveSchedule(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!schedClassId || !schedMapel.trim()) {
      setErrorMessage('Kelas dan mata pelajaran wajib diisi.');
      return;
    }

    setSavingSchedule(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const isEdit = Boolean(editingScheduleId);
      const res = await fetch(
        isEdit ? `/api/guru/schedules/${editingScheduleId}` : '/api/guru/schedules',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            class_id: schedClassId,
            mapel: schedMapel.trim(),
            hari: schedHari,
            jam_ke_awal: schedJamAwal,
            jam_ke_akhir: schedJamAkhir,
            jam_mulai: schedMulai,
            jam_selesai: schedSelesai,
          }),
        }
      );

      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Gagal menyimpan jadwal.');
      }

      setSuccessMessage(
        isEdit ? 'Jadwal mengajar diperbarui.' : 'Jadwal mengajar baru ditambahkan.'
      );
      resetScheduleForm();
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan jadwal.'
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleDeleteSchedule(s: ScheduleRecord) {
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/guru/schedules/${s.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Gagal menghapus jadwal.');

      setSuccessMessage('Jadwal berhasil dihapus.');
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghapus jadwal.'
      );
    }
  }

  const navItems: Array<{
    id: GuruTab;
    label: string;
    shortLabel: string;
    icon: typeof ClipboardCheck;
  }> = [
    { id: 'masuk-kelas', label: 'Masuk Kelas', shortLabel: 'Masuk Kelas', icon: ClipboardCheck },
    { id: 'jadwal', label: 'Jadwal Saya', shortLabel: 'Jadwal', icon: CalendarDays },
    { id: 'riwayat', label: 'Riwayat Mengajar', shortLabel: 'Riwayat', icon: History },
  ];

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
                Portal Guru Mapel
              </span>
            </div>
          </div>

          <nav className="mt-6 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setActiveSchedule(null);
                  }}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-6 border-t border-white/15">
          <div className="mb-4 px-1">
            <p className="text-sm font-semibold text-white truncate">{profile.nama}</p>
            <p className="text-xs text-slate-300 truncate mt-0.5">
              {profile.mapel || 'Guru Mapel'} · {school?.nama || '-'}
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
          <span className="font-display font-bold text-sm text-[#0B2545] truncate">
            {profile.nama}
          </span>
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
      <main className="flex-1 p-4 sm:p-6 lg:p-10 pb-24 lg:pb-10">
        <div className="max-w-5xl mx-auto space-y-6">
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

          {successMessage && (
            <div
              role="status"
              className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 text-sm text-emerald-900 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* TAB 1: MASUK KELAS */}
          {activeTab === 'masuk-kelas' &&
            (activeSchedule ? (
              <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <button
                      type="button"
                      onClick={() => setActiveSchedule(null)}
                      className="text-sm font-semibold text-[#0B2545] hover:underline inline-flex items-center gap-1.5 mb-2 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Kembali ke Jadwal Hari Ini</span>
                    </button>
                    <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B2545]">
                      Absensi Kelas {activeSchedule.class_name} · {activeSchedule.mapel}
                    </h1>
                    <p className="text-sm text-slate-600 mt-0.5">
                      Jam ke-{activeSchedule.jam_ke_awal} s.d.{' '}
                      {activeSchedule.jam_ke_akhir} ({activeSchedule.jam_mulai.slice(0, 5)} -{' '}
                      {activeSchedule.jam_selesai.slice(0, 5)})
                    </p>
                  </div>

                  {!rosterReadOnly && rosterStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={setAllHadir}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-[#0B2545] cursor-pointer self-start"
                    >
                      Tandai Semua Hadir
                    </button>
                  )}
                </div>

                {!rosterReadOnly && (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-700">
                    Anda dianggap sudah masuk kelas setelah absensi siswa di bawah ini
                    disimpan. Default seluruh siswa adalah <strong>Hadir</strong>.
                  </div>
                )}

                {rosterLoading ? (
                  <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Memuat daftar siswa kelas...</span>
                  </div>
                ) : rosterStudents.length === 0 ? (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6 text-sm text-amber-950">
                    Belum ada siswa aktif yang terdaftar di kelas{' '}
                    <strong>{activeSchedule.class_name}</strong>. Anda tetap dapat
                    menyimpan kehadiran masuk kelas.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                    {rosterStudents.map((st, idx) => (
                      <div
                        key={st.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-sm sm:text-base text-slate-900">
                            {idx + 1}. {st.nama}
                          </p>
                          <p className="text-xs font-mono-tabular text-slate-500">
                            NIS {st.nis}
                          </p>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5 sm:w-80 shrink-0">
                          {ATTENDANCE_OPTIONS.map((opt) => {
                            const selected = st.status === opt;
                            const activeStyle =
                              opt === 'Hadir'
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : opt === 'Sakit'
                                  ? 'bg-amber-600 border-amber-600 text-white'
                                  : opt === 'Izin'
                                    ? 'bg-[#0B2545] border-[#0B2545] text-white'
                                    : 'bg-red-700 border-red-700 text-white';

                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={rosterReadOnly}
                                onClick={() => updateStudentStatus(st.id, opt)}
                                className={`min-h-[42px] px-2 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                                  selected
                                    ? activeStyle
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                } ${rosterReadOnly ? 'opacity-85 cursor-default' : 'cursor-pointer'}`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!rosterReadOnly && (
                  <div className="space-y-4 pt-2">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                        Catatan Pertemuan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={catatanKelas}
                        onChange={(e) => setCatatanKelas(e.target.value)}
                        placeholder="Contoh: Materi Persamaan Kuadrat"
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleSaveAttendance()}
                      disabled={savingAttendance}
                      className="w-full min-h-[52px] px-6 py-3.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {savingAttendance && <Loader2 className="w-5 h-5 animate-spin" />}
                      <span>Simpan Absensi & Catat Masuk Kelas</span>
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <section className="space-y-5">
                <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs sm:text-sm font-medium text-slate-500">
                      Waktu Server Sekolah · {todayDayName} {serverTimeLabel}
                    </p>
                    <h1 className="mt-1 font-display text-2xl font-bold text-[#0B2545]">
                      Masuk Kelas Hari Ini
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Pilih jadwal yang sedang berlangsung, tekan &quot;Saya Sudah
                      Masuk&quot;, lalu simpan absensi siswa.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    disabled={loading}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer self-start"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    <span>Segarkan Jam</span>
                  </button>
                </div>

                {loading ? (
                  <div className="bg-white rounded-3xl border border-slate-200 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Memuat jadwal hari ini...</span>
                  </div>
                ) : todaySchedules.length === 0 ? (
                  <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3">
                    <p className="text-sm font-semibold text-slate-800">
                      Tidak ada jadwal mengajar untuk hari {todayDayName || 'ini'}.
                    </p>
                    <p className="text-sm text-slate-500">
                      Tambahkan jadwal Anda di menu &quot;Jadwal Saya&quot;.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('jadwal')}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-semibold cursor-pointer"
                    >
                      Buka Jadwal Saya
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {todaySchedules.map((item) => {
                      const canCheckIn = item.windowStatus === 'sedang_berlangsung';
                      const isDone = item.windowStatus === 'sudah_masuk';

                      return (
                        <div
                          key={item.id}
                          className="bg-white rounded-3xl border border-slate-200 p-6 flex flex-col justify-between gap-5"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                              <span className="text-slate-600">
                                Jam ke-{item.jam_ke_awal} s.d. {item.jam_ke_akhir}
                              </span>
                              <span
                                className={
                                  isDone
                                    ? 'text-emerald-700 font-bold'
                                    : canCheckIn
                                      ? 'text-[#0B2545] font-bold'
                                      : 'text-slate-500'
                                }
                              >
                                {isDone
                                  ? `Masuk pukul ${item.checkin?.jam_masuk_local}`
                                  : canCheckIn
                                    ? 'Sedang Berlangsung'
                                    : item.windowStatus === 'belum_mulai'
                                      ? 'Belum Dimulai'
                                      : 'Waktu Jadwal Berakhir'}
                              </span>
                            </div>

                            <h2 className="font-display text-xl font-bold text-[#0B2545]">
                              {item.class_name} · {item.mapel}
                            </h2>

                            <div className="flex items-center gap-1.5 text-sm text-slate-600 font-mono-tabular">
                              <Clock className="w-4 h-4 text-slate-400" />
                              <span>
                                {item.jam_mulai.slice(0, 5)} - {item.jam_selesai.slice(0, 5)}
                              </span>
                            </div>
                          </div>

                          {isDone ? (
                            <button
                              type="button"
                              onClick={() => void openClassAttendance(item)}
                              className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Sudah Masuk · Lihat Absensi</span>
                            </button>
                          ) : canCheckIn ? (
                            <button
                              type="button"
                              onClick={() => void openClassAttendance(item)}
                              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <ClipboardCheck className="w-4 h-4" />
                              <span>Saya Sudah Masuk</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-slate-100 text-slate-500 font-semibold text-sm cursor-not-allowed"
                            >
                              {item.windowStatus === 'belum_mulai'
                                ? 'Menunggu Jam Mulai'
                                : 'Di Luar Jam Jadwal'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}

          {/* TAB 2: JADWAL SAYA */}
          {activeTab === 'jadwal' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <section className="xl:col-span-5 bg-white rounded-3xl border border-slate-200 p-6">
                <div className="flex items-center justify-between gap-2 mb-5">
                  <h2 className="font-display text-lg font-bold text-[#0B2545]">
                    {editingScheduleId ? 'Ubah Jadwal Mengajar' : 'Tambah Jadwal Saya'}
                  </h2>
                  {editingScheduleId && (
                    <button
                      type="button"
                      onClick={resetScheduleForm}
                      className="text-xs font-semibold text-slate-600 hover:text-[#0B2545] cursor-pointer"
                    >
                      Batal Ubah
                    </button>
                  )}
                </div>

                <form onSubmit={handleSaveSchedule} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Hari
                      </label>
                      <select
                        value={schedHari}
                        onChange={(e) => setSchedHari(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                      >
                        {Object.entries(DAY_NAMES_ID).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Kelas
                      </label>
                      <select
                        value={schedClassId}
                        onChange={(e) => setSchedClassId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                      >
                        <option value="">Pilih kelas...</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nama}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Mata Pelajaran
                    </label>
                    <input
                      type="text"
                      value={schedMapel}
                      onChange={(e) => setSchedMapel(e.target.value)}
                      placeholder="Contoh: Matematika"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Dari Jam Ke-
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={schedJamAwal}
                        onChange={(e) => setSchedJamAwal(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Sampai Jam Ke-
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={schedJamAkhir}
                        onChange={(e) => setSchedJamAkhir(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Jam Mulai
                      </label>
                      <input
                        type="time"
                        value={schedMulai}
                        onChange={(e) => setSchedMulai(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Jam Berakhir
                      </label>
                      <input
                        type="time"
                        value={schedSelesai}
                        onChange={(e) => setSchedSelesai(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingSchedule || classes.length === 0}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {savingSchedule ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>
                      {editingScheduleId ? 'Simpan Perubahan Jadwal' : 'Tambah Jadwal'}
                    </span>
                  </button>
                </form>
              </section>

              <section className="xl:col-span-7 bg-white rounded-3xl border border-slate-200 p-6">
                <h2 className="font-display text-lg font-bold text-[#0B2545] mb-4">
                  Daftar Jadwal Mengajar ({schedules.length})
                </h2>

                {classes.length === 0 && (
                  <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-950">
                    Belum ada daftar kelas di sekolah Anda. Minta Wakasek Kesiswaan
                    menambahkan kelas terlebih dahulu.
                  </div>
                )}

                {schedules.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
                    Belum ada jadwal mengajar yang ditambahkan.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                    {schedules.map((s) => (
                      <div
                        key={s.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                            <span className="font-bold text-[#0B2545]">
                              {DAY_NAMES_ID[s.hari] || `Hari ${s.hari}`}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-semibold text-slate-900">
                              {s.class_name}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-700">{s.mapel}</span>
                          </div>
                          <p className="text-xs text-slate-500 font-mono-tabular">
                            Jam ke-{s.jam_ke_awal} s.d. {s.jam_ke_akhir} ·{' '}
                            {s.jam_mulai.slice(0, 5)} - {s.jam_selesai.slice(0, 5)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditSchedule(s)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Ubah</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSchedule(s)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: RIWAYAT MENGAJAR */}
          {activeTab === 'riwayat' && (
            <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0B2545]">
                    Riwayat Mengajar Saya
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Daftar kelas yang sudah Anda masuki dan simpan absensi siswanya.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>
              </div>

              {history.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
                  Belum ada riwayat mengajar yang tercatat.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="p-4 sm:p-5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <span className="font-bold text-[#0B2545]">
                            {h.class_name} · {h.mapel}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono-tabular text-xs text-slate-600">
                            {h.tanggal}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono-tabular text-xs font-semibold text-emerald-700">
                            Masuk {h.jam_masuk_local}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {DAY_NAMES_ID[h.hari] || ''} · Jam ke-{h.jam_ke_awal} s.d.{' '}
                          {h.jam_ke_akhir}
                          {h.catatan ? ` · Catatan: ${h.catatan}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs font-semibold font-mono-tabular shrink-0">
                        <span className="text-emerald-700">Hadir {h.counts.hadir}</span>
                        <span className="text-amber-700">Sakit {h.counts.sakit}</span>
                        <span className="text-[#0B2545]">Izin {h.counts.izin}</span>
                        <span className="text-red-700">Alpa {h.counts.alpa}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Navigasi Guru"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setActiveSchedule(null);
              }}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
                active ? 'text-[#0B2545]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
