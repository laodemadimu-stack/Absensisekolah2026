import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ROLE_LABELS,
  computeInitialPassword,
  type SchoolRecord,
  type SchoolTimezone,
  type UserProfile,
  type UserRole,
  type WaMode,
} from '../types/app.ts';

interface DeveloperDashboardProps {
  profile: UserProfile;
  getAccessToken: () => Promise<string | null>;
  noticeMessage?: string | null;
  onLogout: () => void;
}

interface ManagedUserRow extends UserProfile {
  schools?: { id: string; nama: string; npsn: string } | null;
}

interface ImportRowResult {
  row: number;
  nip: string;
  nama: string;
  mapel: string;
  status: 'berhasil' | 'gagal';
  message: string;
  initialPassword?: string;
}

export function DeveloperDashboard({
  profile,
  getAccessToken,
  noticeMessage,
  onLogout,
}: DeveloperDashboardProps) {
  const [activeTab, setActiveTab] = useState<'schools' | 'users'>('schools');
  const [loading, setLoading] = useState(true);
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [users, setUsers] = useState<ManagedUserRow[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form Sekolah
  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [schoolNama, setSchoolNama] = useState('');
  const [schoolNpsn, setSchoolNpsn] = useState('');
  const [schoolAlamat, setSchoolAlamat] = useState('');
  const [schoolZona, setSchoolZona] = useState<SchoolTimezone>('WIB');
  const [schoolTerlambat, setSchoolTerlambat] = useState('07:15');
  const [schoolPulang, setSchoolPulang] = useState('14:00');
  const [schoolWaMode, setSchoolWaMode] = useState<WaMode>('MANUAL');
  const [schoolNotifDatang, setSchoolNotifDatang] = useState(true);
  const [schoolNotifTerlambat, setSchoolNotifTerlambat] = useState(true);
  const [schoolNotifPulang, setSchoolNotifPulang] = useState(true);
  const [schoolFonnteToken, setSchoolFonnteToken] = useState('');
  const [clearFonnteToken, setClearFonnteToken] = useState(false);
  const [savingSchool, setSavingSchool] = useState(false);

  // Form Akun Pengguna
  const [userSchoolId, setUserSchoolId] = useState('');
  const [userRole, setUserRole] = useState<Extract<UserRole, 'kepsek' | 'wakasek' | 'guru'>>('kepsek');
  const [userNip, setUserNip] = useState('');
  const [userNama, setUserNama] = useState('');
  const [userMapel, setUserMapel] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Import Excel/CSV Guru
  const [importSchoolId, setImportSchoolId] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<ImportRowResult[] | null>(null);

  // Filter daftar akun
  const [filterSchoolId, setFilterSchoolId] = useState('');
  const [filterRole, setFilterRole] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionUserId, setActionUserId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const [schoolsRes, usersRes] = await Promise.all([
        fetch('/api/developer/schools', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/developer/users', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const schoolsData = (await schoolsRes.json()) as {
        schools?: SchoolRecord[];
        error?: string;
      };
      const usersData = (await usersRes.json()) as {
        users?: ManagedUserRow[];
        error?: string;
      };

      if (!schoolsRes.ok) throw new Error(schoolsData.error || 'Gagal memuat sekolah.');
      if (!usersRes.ok) throw new Error(usersData.error || 'Gagal memuat akun.');

      const loadedSchools = schoolsData.schools || [];
      setSchools(loadedSchools);
      setUsers(usersData.users || []);

      if (loadedSchools.length > 0) {
        setUserSchoolId((prev) => prev || loadedSchools[0].id);
        setImportSchoolId((prev) => prev || loadedSchools[0].id);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memuat data developer.'
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function resetSchoolForm() {
    setEditingSchoolId(null);
    setSchoolNama('');
    setSchoolNpsn('');
    setSchoolAlamat('');
    setSchoolZona('WIB');
    setSchoolTerlambat('07:15');
    setSchoolPulang('14:00');
    setSchoolWaMode('MANUAL');
    setSchoolNotifDatang(true);
    setSchoolNotifTerlambat(true);
    setSchoolNotifPulang(true);
    setSchoolFonnteToken('');
    setClearFonnteToken(false);
  }

  function startEditSchool(school: SchoolRecord) {
    setEditingSchoolId(school.id);
    setSchoolNama(school.nama);
    setSchoolNpsn(school.npsn);
    setSchoolAlamat(school.alamat || '');
    setSchoolZona(school.zona_waktu);
    setSchoolTerlambat((school.batas_jam_terlambat || '07:15:00').slice(0, 5));
    setSchoolPulang((school.jam_pulang || '14:00:00').slice(0, 5));
    setSchoolWaMode(school.wa_mode || 'MANUAL');
    setSchoolNotifDatang(school.wa_notif_datang ?? true);
    setSchoolNotifTerlambat(school.wa_notif_terlambat ?? true);
    setSchoolNotifPulang(school.wa_notif_pulang ?? true);
    setSchoolFonnteToken('');
    setClearFonnteToken(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSaveSchool(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!schoolNama.trim() || !schoolNpsn.trim()) {
      setErrorMessage('Nama sekolah dan NPSN wajib diisi.');
      return;
    }

    setSavingSchool(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const isEdit = Boolean(editingSchoolId);
      const url = isEdit
        ? `/api/developer/schools/${editingSchoolId}`
        : '/api/developer/schools';

      const res = await fetch(url, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nama: schoolNama.trim(),
          npsn: schoolNpsn.trim(),
          alamat: schoolAlamat.trim(),
          zona_waktu: schoolZona,
          batas_jam_terlambat: schoolTerlambat,
          jam_pulang: schoolPulang,
          wa_mode: schoolWaMode,
          wa_notif_datang: schoolNotifDatang,
          wa_notif_terlambat: schoolNotifTerlambat,
          wa_notif_pulang: schoolNotifPulang,
          fonnte_token: schoolFonnteToken.trim(),
          clear_fonnte_token: clearFonnteToken,
        }),
      });

      const payload = (await res.json()) as { school?: SchoolRecord; error?: string };
      if (!res.ok || !payload.school) {
        throw new Error(payload.error || 'Gagal menyimpan data sekolah.');
      }

      setSuccessMessage(
        isEdit
          ? `Data sekolah "${payload.school.nama}" diperbarui.`
          : `Sekolah "${payload.school.nama}" berhasil ditambahkan.`
      );
      resetSchoolForm();
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan data sekolah.'
      );
    } finally {
      setSavingSchool(false);
    }
  }

  async function handleToggleSchoolStatus(school: SchoolRecord) {
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/developer/schools/${school.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ aktif: !school.aktif }),
      });

      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Gagal mengubah status sekolah.');

      setSuccessMessage(
        `Sekolah "${school.nama}" sekarang ${!school.aktif ? 'Aktif' : 'Nonaktif'}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui status sekolah.'
      );
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!userSchoolId || !userNip.trim() || !userNama.trim()) {
      setErrorMessage('Sekolah, NIP, dan nama lengkap wajib diisi.');
      return;
    }

    if (userRole === 'guru' && !userMapel.trim()) {
      setErrorMessage('Mata pelajaran wajib diisi untuk Guru Mapel.');
      return;
    }

    setSavingUser(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch('/api/developer/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          school_id: userSchoolId,
          role: userRole,
          nip: userNip.trim(),
          nama: userNama.trim(),
          mapel: userRole === 'guru' ? userMapel.trim() : null,
        }),
      });

      const payload = (await res.json()) as {
        user?: ManagedUserRow;
        initialPassword?: string;
        error?: string;
      };
      if (!res.ok || !payload.user) {
        throw new Error(payload.error || 'Gagal mendaftarkan akun.');
      }

      setSuccessMessage(
        `Akun ${ROLE_LABELS[payload.user.role]} "${payload.user.nama}" (NIP ${payload.user.nip}) dibuat. Sandi awal: "${payload.initialPassword}" (wajib ganti saat login pertama).`
      );
      setUserNip('');
      setUserNama('');
      setUserMapel('');
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mendaftarkan akun.'
      );
    } finally {
      setSavingUser(false);
    }
  }

  async function handleImportTeachers(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    setImportResults(null);

    if (!importSchoolId) {
      setErrorMessage('Pilih sekolah tujuan sebelum mengimpor data guru.');
      return;
    }

    setImporting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);

      const res = await fetch('/api/developer/users/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          school_id: importSchoolId,
          file_base64: base64,
        }),
      });

      const payload = (await res.json()) as {
        createdCount?: number;
        failedCount?: number;
        results?: ImportRowResult[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Gagal mengimpor file guru.');
      }

      setImportResults(payload.results || []);
      setSuccessMessage(
        `Import selesai: ${payload.createdCount ?? 0} berhasil, ${payload.failedCount ?? 0} gagal.`
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengimpor file Excel/CSV.'
      );
    } finally {
      setImporting(false);
    }
  }

  function downloadTeacherTemplateCsv() {
    const csv = 'NIP,nama,mapel\n198701012015011001,Budi Santoso,Matematika\n199002022019032002,Siti,Bahasa Indonesia\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'template_import_guru.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleResetPassword(user: ManagedUserRow) {
    setActionUserId(user.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/developer/users/${user.id}/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });

      const payload = (await res.json()) as {
        resetPassword?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || 'Gagal mereset sandi.');

      setSuccessMessage(
        `Sandi ${user.nama} (NIP ${user.nip}) direset ke "${payload.resetPassword}" dan wajib diganti saat login.`
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mereset sandi pengguna.'
      );
    } finally {
      setActionUserId(null);
    }
  }

  async function handleToggleUserStatus(user: ManagedUserRow) {
    setActionUserId(user.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/developer/users/${user.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ aktif: !user.aktif }),
      });

      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Gagal mengubah status akun.');

      setSuccessMessage(
        `Akun ${user.nama} sekarang ${!user.aktif ? 'Aktif' : 'Nonaktif'}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memperbarui status akun.'
      );
    } finally {
      setActionUserId(null);
    }
  }

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filterSchoolId && u.school_id !== filterSchoolId) return false;
      if (filterRole && u.role !== filterRole) return false;
      if (
        q &&
        !u.nama.toLowerCase().includes(q) &&
        !u.nip.toLowerCase().includes(q) &&
        !(u.mapel || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [users, filterSchoolId, filterRole, searchQuery]);

  const previewInitialPassword = computeInitialPassword(userNama);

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
                Portal Developer
              </span>
            </div>
          </div>

          <nav className="mt-6 space-y-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('schools')}
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                activeTab === 'schools'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Sekolah & Token WA</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Akun Sekolah & Guru</span>
            </button>
          </nav>
        </div>

        <div className="pt-6 border-t border-white/15">
          <div className="mb-4 px-1">
            <p className="text-sm font-semibold text-white truncate">{profile.nama}</p>
            <p className="text-xs text-slate-300 font-mono-tabular mt-0.5">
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
            Developer · Kontrol Sekolah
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

          {successMessage && (
            <div
              role="status"
              className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 text-sm text-emerald-900 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Header Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
                {activeTab === 'schools'
                  ? 'Manajemen Sekolah & Pengaturan WA'
                  : 'Manajemen Akun & Import Guru'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {schools.length} sekolah terdaftar · {users.length} akun pengguna aktif/nonaktif
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer self-start"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Segarkan Data</span>
            </button>
          </div>

          {activeTab === 'schools' ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              {/* Form Tambah / Ubah Sekolah */}
              <section className="xl:col-span-5 bg-white rounded-3xl border border-slate-200 p-6">
                <div className="flex items-center justify-between gap-2 mb-5">
                  <h2 className="font-display text-lg font-bold text-[#0B2545]">
                    {editingSchoolId ? 'Ubah Data Sekolah' : 'Tambah Sekolah Baru'}
                  </h2>
                  {editingSchoolId && (
                    <button
                      type="button"
                      onClick={resetSchoolForm}
                      className="text-xs font-semibold text-slate-600 hover:text-[#0B2545] cursor-pointer"
                    >
                      Batal Ubah
                    </button>
                  )}
                </div>

                <form onSubmit={handleSaveSchool} className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Nama Sekolah
                    </label>
                    <input
                      type="text"
                      value={schoolNama}
                      onChange={(e) => setSchoolNama(e.target.value)}
                      placeholder="Contoh: SMA Negeri 1 Nusantara"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        NPSN
                      </label>
                      <input
                        type="text"
                        value={schoolNpsn}
                        onChange={(e) => setSchoolNpsn(e.target.value)}
                        placeholder="Contoh: 20100101"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Zona Waktu
                      </label>
                      <select
                        value={schoolZona}
                        onChange={(e) => setSchoolZona(e.target.value as SchoolTimezone)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                      >
                        <option value="WIB">WIB (UTC+7)</option>
                        <option value="WITA">WITA (UTC+8)</option>
                        <option value="WIT">WIT (UTC+9)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Alamat
                    </label>
                    <input
                      type="text"
                      value={schoolAlamat}
                      onChange={(e) => setSchoolAlamat(e.target.value)}
                      placeholder="Jalan dan kota sekolah"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Batas Terlambat
                      </label>
                      <input
                        type="time"
                        value={schoolTerlambat}
                        onChange={(e) => setSchoolTerlambat(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Jam Pulang
                      </label>
                      <input
                        type="time"
                        value={schoolPulang}
                        onChange={(e) => setSchoolPulang(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <label className="block text-sm font-semibold text-slate-800">
                      Mode Pengiriman WhatsApp Sekolah
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSchoolWaMode('MANUAL')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer ${
                          schoolWaMode === 'MANUAL'
                            ? 'bg-[#0B2545] border-[#0B2545] text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        MANUAL (wa.me)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSchoolWaMode('OTOMATIS')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer ${
                          schoolWaMode === 'OTOMATIS'
                            ? 'bg-[#0B2545] border-[#0B2545] text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        OTOMATIS (Fonnte)
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-3 text-xs font-medium text-slate-700">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={schoolNotifDatang}
                          onChange={(e) => setSchoolNotifDatang(e.target.checked)}
                          className="w-4 h-4 accent-[#0B2545]"
                        />
                        <span>Notif Datang</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={schoolNotifTerlambat}
                          onChange={(e) => setSchoolNotifTerlambat(e.target.checked)}
                          className="w-4 h-4 accent-[#0B2545]"
                        />
                        <span>Notif Terlambat</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={schoolNotifPulang}
                          onChange={(e) => setSchoolNotifPulang(e.target.checked)}
                          className="w-4 h-4 accent-[#0B2545]"
                        />
                        <span>Notif Pulang</span>
                      </label>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">
                        Token Fonnte Sekolah (Khusus Developer)
                      </label>
                      <input
                        type="password"
                        value={schoolFonnteToken}
                        onChange={(e) => {
                          setSchoolFonnteToken(e.target.value);
                          if (e.target.value) setClearFonnteToken(false);
                        }}
                        placeholder={
                          editingSchoolId
                            ? 'Isi hanya jika ingin menyimpan/mengganti token'
                            : 'Opsional · disimpan aman di school_secrets'
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25"
                      />
                      {editingSchoolId && (
                        <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearFonnteToken}
                            onChange={(e) => {
                              setClearFonnteToken(e.target.checked);
                              if (e.target.checked) setSchoolFonnteToken('');
                            }}
                            className="w-4 h-4 accent-red-600"
                          />
                          <span>Kosongkan token Fonnte yang tersimpan</span>
                        </label>
                      )}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingSchool}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {savingSchool ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>
                      {editingSchoolId ? 'Simpan Perubahan Sekolah' : 'Tambah Sekolah'}
                    </span>
                  </button>
                </form>
              </section>

              {/* Daftar Sekolah */}
              <section className="xl:col-span-7 bg-white rounded-3xl border border-slate-200 p-6">
                <h2 className="font-display text-lg font-bold text-[#0B2545] mb-4">
                  Daftar Sekolah Terdaftar
                </h2>

                {loading ? (
                  <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Memuat daftar sekolah...</span>
                  </div>
                ) : schools.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
                    Belum ada sekolah yang didaftarkan. Tambahkan sekolah pertama lewat
                    formulir di sebelah kiri.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {schools.map((school) => (
                      <div
                        key={school.id}
                        className="p-4 sm:p-5 rounded-2xl border border-slate-200 hover:border-slate-300 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <h3 className="font-display font-bold text-base text-[#0B2545]">
                              {school.nama}
                            </h3>
                            <span className="text-slate-300">·</span>
                            <span
                              className={`text-xs font-bold ${
                                school.aktif ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {school.aktif ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-600">
                            NPSN <span className="font-mono-tabular">{school.npsn}</span> ·{' '}
                            {school.zona_waktu} · Terlambat{' '}
                            <span className="font-mono-tabular">
                              {school.batas_jam_terlambat.slice(0, 5)}
                            </span>{' '}
                            · Pulang{' '}
                            <span className="font-mono-tabular">
                              {school.jam_pulang.slice(0, 5)}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">
                            Mode WA:{' '}
                            <span className="font-semibold text-slate-800">
                              {school.wa_mode}
                            </span>{' '}
                            · Token Fonnte:{' '}
                            <span
                              className={`font-semibold ${
                                school.has_fonnte_token
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {school.has_fonnte_token ? 'Tersimpan di server' : 'Belum diisi'}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditSchool(school)}
                            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleSchoolStatus(school)}
                            className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                              school.aktif
                                ? 'border border-red-200 bg-red-50 hover:bg-red-100 text-red-800'
                                : 'border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{school.aktif ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Form Daftarkan 1 Akun */}
                <section className="xl:col-span-6 bg-white rounded-3xl border border-slate-200 p-6">
                  <div className="flex items-center gap-2.5 mb-5">
                    <UserPlus className="w-5 h-5 text-[#0B2545]" />
                    <h2 className="font-display text-lg font-bold text-[#0B2545]">
                      Daftarkan Akun Sekolah
                    </h2>
                  </div>

                  <form onSubmit={handleCreateUser} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Sekolah
                        </label>
                        <select
                          value={userSchoolId}
                          onChange={(e) => setUserSchoolId(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                        >
                          <option value="">Pilih sekolah...</option>
                          {schools.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nama}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Peran
                        </label>
                        <select
                          value={userRole}
                          onChange={(e) =>
                            setUserRole(
                              e.target.value as Extract<
                                UserRole,
                                'kepsek' | 'wakasek' | 'guru'
                              >
                            )
                          }
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                        >
                          <option value="kepsek">Kepala Sekolah</option>
                          <option value="wakasek">Wakasek Kesiswaan</option>
                          <option value="guru">Guru Mapel</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          NIP (Teks)
                        </label>
                        <input
                          type="text"
                          value={userNip}
                          onChange={(e) => setUserNip(e.target.value)}
                          placeholder="Contoh: 198801012019031001"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Nama Lengkap
                        </label>
                        <input
                          type="text"
                          value={userNama}
                          onChange={(e) => setUserNama(e.target.value)}
                          placeholder="Nama persis pengguna"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    {userRole === 'guru' && (
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Mata Pelajaran
                        </label>
                        <input
                          type="text"
                          value={userMapel}
                          onChange={(e) => setUserMapel(e.target.value)}
                          placeholder="Contoh: Matematika"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    )}

                    <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-700">
                      Sandi awal otomatis:{' '}
                      <span className="font-mono-tabular font-semibold text-[#0B2545]">
                        {userNama.trim() ? previewInitialPassword : '(sesuai nama + 123 jika < 6 huruf)'}
                      </span>
                      . Pengguna wajib mengganti sandi saat login pertama.
                    </div>

                    <button
                      type="submit"
                      disabled={savingUser || schools.length === 0}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {savingUser && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Daftarkan Akun</span>
                    </button>
                  </form>
                </section>

                {/* Import Guru Excel / CSV */}
                <section className="xl:col-span-6 bg-white rounded-3xl border border-slate-200 p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <div className="flex items-center gap-2.5">
                        <Upload className="w-5 h-5 text-[#0B2545]" />
                        <h2 className="font-display text-lg font-bold text-[#0B2545]">
                          Import Guru dari Excel / CSV
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={downloadTeacherTemplateCsv}
                        className="text-xs font-semibold text-[#0B2545] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Template CSV</span>
                      </button>
                    </div>

                    <p className="text-sm text-slate-600 leading-relaxed">
                      Unggah file <code className="font-mono-tabular">.xlsx</code>,{' '}
                      <code className="font-mono-tabular">.xls</code>, atau{' '}
                      <code className="font-mono-tabular">.csv</code> dengan kolom{' '}
                      <span className="font-semibold text-slate-900">
                        NIP, nama, mapel
                      </span>
                      . Sandi awal otomatis mengikuti nama guru (ditambah &quot;123&quot;
                      jika kurang dari 6 karakter).
                    </p>

                    <div className="mt-4 space-y-3">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Sekolah Tujuan Import
                        </label>
                        <select
                          value={importSchoolId}
                          onChange={(e) => setImportSchoolId(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                        >
                          <option value="">Pilih sekolah...</option>
                          {schools.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nama}
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="w-full min-h-[56px] px-4 py-3 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#0B2545] bg-slate-50 hover:bg-slate-100/70 transition-colors flex items-center justify-center gap-2.5 text-sm font-semibold text-[#0B2545] cursor-pointer">
                        {importing ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Memproses File Guru...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-5 h-5" />
                            <span>Pilih File Excel / CSV Guru</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept=".xlsx,.csv"
                          disabled={importing || !importSchoolId}
                          onChange={handleImportTeachers}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {importResults && importResults.length > 0 && (
                    <div className="mt-5 max-h-48 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 text-xs">
                      {importResults.map((row) => (
                        <div
                          key={`${row.row}-${row.nip}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900">
                              Baris {row.row}: {row.nama || '-'}
                            </span>
                            <span className="text-slate-500 ml-1.5 font-mono-tabular">
                              ({row.nip || '-'})
                            </span>
                            <p className="text-slate-600">{row.message}</p>
                          </div>
                          <span
                            className={`font-bold shrink-0 ${
                              row.status === 'berhasil'
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {row.status === 'berhasil'
                              ? `Sandi: ${row.initialPassword}`
                              : 'Gagal'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Daftar Akun */}
              <section className="bg-white rounded-3xl border border-slate-200 p-6">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
                  <h2 className="font-display text-lg font-bold text-[#0B2545]">
                    Daftar Akun Pengguna ({filteredUsers.length})
                  </h2>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari NIP, nama, mapel..."
                        className="w-full sm:w-52 min-h-[42px] pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <select
                      value={filterSchoolId}
                      onChange={(e) => setFilterSchoolId(e.target.value)}
                      className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="">Semua Sekolah</option>
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nama}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filterRole}
                      onChange={(e) => setFilterRole(e.target.value)}
                      className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="">Semua Peran</option>
                      <option value="kepsek">Kepala Sekolah</option>
                      <option value="wakasek">Wakasek Kesiswaan</option>
                      <option value="guru">Guru Mapel</option>
                    </select>
                  </div>
                </div>

                {filteredUsers.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
                    Belum ada akun yang sesuai dengan filter.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                    {filteredUsers.map((u) => (
                      <div
                        key={u.id}
                        className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                            <span className="font-bold text-[#0B2545]">{u.nama}</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono-tabular text-xs text-slate-700">
                              NIP {u.nip}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-semibold text-slate-800">
                              {ROLE_LABELS[u.role]}
                            </span>
                            {u.mapel && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-600">{u.mapel}</span>
                              </>
                            )}
                            <span className="text-slate-300">·</span>
                            <span
                              className={`text-xs font-bold ${
                                u.aktif ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {u.aktif ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            {u.schools?.nama || 'Sekolah tidak diketahui'} ·{' '}
                            {u.wajib_ganti_sandi
                              ? 'Belum ganti sandi awal'
                              : 'Sandi sudah diperbarui'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={actionUserId === u.id}
                            onClick={() => void handleResetPassword(u)}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Sandi</span>
                          </button>

                          <button
                            type="button"
                            disabled={actionUserId === u.id}
                            onClick={() => void handleToggleUserStatus(u)}
                            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                              u.aktif
                                ? 'border border-red-200 bg-red-50 hover:bg-red-100 text-red-800'
                                : 'border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{u.aktif ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi developer"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-2 h-16"
      >
        <button
          type="button"
          onClick={() => setActiveTab('schools')}
          className={`flex flex-col items-center justify-center gap-1 text-xs font-semibold cursor-pointer ${
            activeTab === 'schools' ? 'text-[#0B2545]' : 'text-slate-500'
          }`}
        >
          <Building2 className="w-5 h-5" />
          <span>Sekolah & WA</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`flex flex-col items-center justify-center gap-1 text-xs font-semibold cursor-pointer ${
            activeTab === 'users' ? 'text-[#0B2545]' : 'text-slate-500'
          }`}
        >
          <Users className="w-5 h-5" />
          <span>Akun & Guru</span>
        </button>
      </nav>
    </div>
  );
}
