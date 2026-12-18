import { useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Building2,
  CheckCircle2,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ROLE_LABELS,
  ROLE_ROUTES,
  type SchoolRecord,
  type UserProfile,
  type UserRole,
} from '../types/app.ts';
import { WaSettingsAndQueue } from './WaSettingsAndQueue.tsx';

interface StageOneWorkspaceProps {
  profile: UserProfile;
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
  noticeMessage?: string | null;
  onAttemptCrossRoleNavigation: (targetPath: string) => void;
  onRefreshSession: () => Promise<void>;
  onLogout: () => void;
}

const ROLE_STAGE_INFO: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    nextStageNote: string;
  }
> = {
  developer: {
    title: 'Konsol Developer Sistem',
    subtitle: 'Pengelolaan sekolah, akun kepala sekolah, wakasek, dan guru mapel.',
    nextStageNote: '',
  },
  kepsek: {
    title: 'Dashboard Kepala Sekolah',
    subtitle: 'Pemantauan jadwal pelajaran dan kehadiran sekolah secara realtime.',
    nextStageNote:
      'Sesi Kepala Sekolah dan isolasi data sekolah aktif. Pada Tahap 5, dashboard realtime kotak jadwal akan ditampilkan di sini.',
  },
  wakasek: {
    title: 'Panel Wakasek Kesiswaan',
    subtitle: 'Pengaturan WA (Manual/Otomatis), Antrean WA, siswa, barcode, dan scan gerbang.',
    nextStageNote:
      'Pengaturan Mode WA (MANUAL wa.me / OTOMATIS Fonnte) dan Antrean WA sudah aktif. Modul data siswa, kartu barcode Code128, scan datang/pulang, dan ekspor Excel akan ditambahkan di Tahap 3.',
  },
  guru: {
    title: 'Portal Guru Mapel',
    subtitle: 'Jadwal mengajar dan pencatatan absensi siswa di dalam kelas.',
    nextStageNote:
      'Sesi Guru Mapel dan proteksi peran aktif. Pada Tahap 4, menu Jadwal Saya dan Masuk Kelas akan ditambahkan.',
  },
};

export function StageOneWorkspace({
  profile,
  school,
  getAccessToken,
  noticeMessage,
  onAttemptCrossRoleNavigation,
  onRefreshSession,
  onLogout,
}: StageOneWorkspaceProps) {
  const isWakasek = profile.role === 'wakasek';
  const [activeTab, setActiveTab] = useState<
    'ringkasan' | 'antrean-wa' | 'pengaturan-wa' | 'uji-akses'
  >(isWakasek ? 'antrean-wa' : 'ringkasan');

  const stageInfo = ROLE_STAGE_INFO[profile.role];
  const allRoles: UserRole[] = ['developer', 'kepsek', 'wakasek', 'guru'];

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
                {ROLE_LABELS[profile.role]}
              </span>
            </div>
          </div>

          <div className="mt-6">
            <p className="text-xs font-medium text-slate-400 px-3 mb-2">Menu Utama</p>
            <nav className="space-y-1">
              {isWakasek && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('antrean-wa')}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                      activeTab === 'antrean-wa'
                        ? 'bg-white/15 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span>Antrean WA</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('pengaturan-wa')}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                      activeTab === 'pengaturan-wa'
                        ? 'bg-white/15 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>Pengaturan WA</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('ringkasan')}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                  activeTab === 'ringkasan'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" />
                <span>Ringkasan Akun</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('uji-akses')}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                  activeTab === 'uji-akses'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>Uji Pembatasan Peran</span>
              </button>
            </nav>
          </div>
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
            {ROLE_LABELS[profile.role]} · Kontrol Sekolah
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

      {/* Konten Utama */}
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

          {/* Header Halaman */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-xs sm:text-sm font-medium text-slate-500">
                  {ROLE_LABELS[profile.role]}
                  {school ? ` · ${school.nama}` : ''}
                </p>
                <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#0B2545] text-balance">
                  {stageInfo.title}
                </h1>
                <p className="mt-1.5 text-sm sm:text-base text-slate-600">
                  {stageInfo.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 self-start sm:self-center shrink-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>Sesi Aktif</span>
              </div>
            </div>

            {stageInfo.nextStageNote && (
              <div className="mt-6 pt-6 border-t border-slate-200 text-sm text-slate-700 leading-relaxed">
                {stageInfo.nextStageNote}
              </div>
            )}
          </div>

          {isWakasek &&
          (activeTab === 'antrean-wa' || activeTab === 'pengaturan-wa') ? (
            <WaSettingsAndQueue
              getAccessToken={getAccessToken}
              schoolId={school?.id}
              initialView={activeTab === 'pengaturan-wa' ? 'settings' : 'queue'}
              canEditSettings={true}
              onSettingsUpdated={() => void onRefreshSession()}
            />
          ) : activeTab === 'ringkasan' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="bg-white rounded-3xl border border-slate-200 p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0B2545] flex items-center justify-center">
                    <BookOpenCheck className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0B2545]">
                    Informasi Pengguna
                  </h2>
                </div>

                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Nama Lengkap</dt>
                    <dd className="font-semibold text-slate-900 text-right">
                      {profile.nama}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">NIP</dt>
                    <dd className="font-mono-tabular font-semibold text-slate-900">
                      {profile.nip}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Peran</dt>
                    <dd className="font-semibold text-[#0B2545]">
                      {ROLE_LABELS[profile.role]}
                    </dd>
                  </div>
                  {profile.mapel && (
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Mata Pelajaran</dt>
                      <dd className="font-semibold text-slate-900">{profile.mapel}</dd>
                    </div>
                  )}
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Rute Halaman</dt>
                    <dd className="font-mono-tabular text-slate-700">
                      {ROLE_ROUTES[profile.role]}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="bg-white rounded-3xl border border-slate-200 p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0B2545] flex items-center justify-center">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0B2545]">
                    Informasi Sekolah
                  </h2>
                </div>

                {school ? (
                  <dl className="divide-y divide-slate-100 text-sm">
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Nama Sekolah</dt>
                      <dd className="font-semibold text-slate-900 text-right">
                        {school.nama}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">NPSN</dt>
                      <dd className="font-mono-tabular font-semibold text-slate-900">
                        {school.npsn}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Zona Waktu</dt>
                      <dd className="font-semibold text-slate-900">
                        {school.zona_waktu}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Mode Pengiriman WA</dt>
                      <dd className="font-semibold text-[#0B2545]">
                        {school.wa_mode}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Batas Terlambat / Pulang</dt>
                      <dd className="font-mono-tabular text-slate-900">
                        {school.batas_jam_terlambat.slice(0, 5)} /{' '}
                        {school.jam_pulang.slice(0, 5)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700 leading-relaxed">
                    Data sekolah tidak tersedia.
                  </div>
                )}
              </section>
            </div>
          ) : (
            <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8">
              <h2 className="font-display text-lg font-bold text-[#0B2545]">
                Verifikasi Proteksi Rute Peran
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Pengguna yang sudah masuk hanya bisa mengakses halaman sesuai perannya (
                <code className="font-mono-tabular font-semibold">
                  {ROLE_ROUTES[profile.role]}
                </code>
                ).
              </p>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {allRoles.map((roleKey) => {
                  const targetPath = ROLE_ROUTES[roleKey];
                  const isOwn = roleKey === profile.role;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => onAttemptCrossRoleNavigation(targetPath)}
                      className={`min-h-[52px] px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        isOwn
                          ? 'bg-[#0B2545] border-[#0B2545] text-white'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="block text-sm font-semibold">
                        {ROLE_LABELS[roleKey]}
                      </span>
                      <span
                        className={`block text-xs font-mono-tabular mt-0.5 ${
                          isOwn ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {targetPath} {isOwn ? '(Aktif)' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Navigasi bawah"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid h-16 ${
          isWakasek ? 'grid-cols-4' : 'grid-cols-2'
        }`}
      >
        {isWakasek && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('antrean-wa')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'antrean-wa' ? 'text-[#0B2545]' : 'text-slate-500'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
              <span>Antrean WA</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pengaturan-wa')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'pengaturan-wa' ? 'text-[#0B2545]' : 'text-slate-500'
              }`}
            >
              <Settings className="w-5 h-5" />
              <span>Mode WA</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('ringkasan')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'ringkasan' ? 'text-[#0B2545]' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span>Ringkasan</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('uji-akses')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'uji-akses' ? 'text-[#0B2545]' : 'text-slate-500'
          }`}
        >
          <UserCheck className="w-5 h-5" />
          <span>Uji Akses</span>
        </button>
      </nav>
    </div>
  );
}
