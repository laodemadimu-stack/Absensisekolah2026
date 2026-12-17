import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  Building2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ROLE_LABELS,
  nipToInternalEmail,
  type AuthMeResponse,
  type UserRole,
} from '../types/app.ts';

type SchoolRole = Extract<UserRole, 'kepsek' | 'wakasek' | 'guru'>;

interface LoginViewProps {
  mode: 'school' | 'developer';
  supabase: SupabaseClient;
  developerReady: boolean;
  noticeMessage?: string | null;
  onNavigate: (path: string) => void;
  onLoginSuccess: (authData: AuthMeResponse) => void;
}

const SCHOOL_ROLE_OPTIONS: Array<{
  role: SchoolRole;
  label: string;
  shortLabel: string;
  icon: typeof Building2;
}> = [
  {
    role: 'kepsek',
    label: 'Kepala Sekolah',
    shortLabel: 'Kepala Sekolah',
    icon: Building2,
  },
  {
    role: 'wakasek',
    label: 'Wakasek Kesiswaan',
    shortLabel: 'Wakasek',
    icon: UserCheck,
  },
  {
    role: 'guru',
    label: 'Guru Mapel',
    shortLabel: 'Guru Mapel',
    icon: BookOpenCheck,
  },
];

export function LoginView({
  mode,
  supabase,
  developerReady,
  noticeMessage,
  onNavigate,
  onLoginSuccess,
}: LoginViewProps) {
  const [selectedRole, setSelectedRole] = useState<SchoolRole>('kepsek');
  const [nip, setNip] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const expectedRole: UserRole = mode === 'developer' ? 'developer' : selectedRole;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedNip = nip.trim();
    if (!trimmedNip) {
      setErrorMessage('NIP wajib diisi.');
      return;
    }
    if (!password) {
      setErrorMessage('Kata sandi wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const internalEmail = nipToInternalEmail(trimmedNip);
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: internalEmail,
        password,
      });

      if (signInError || !data.session) {
        setErrorMessage(
          'NIP atau kata sandi tidak sesuai. Periksa kembali dan pastikan Anda memilih peran yang benar.'
        );
        return;
      }

      const meRes = await fetch('/api/auth/me', {
        headers: {
          Authorization: `Bearer ${data.session.access_token}`,
        },
      });
      const mePayload = (await meRes.json()) as AuthMeResponse & { error?: string };

      if (!meRes.ok || !mePayload.profile) {
        await supabase.auth.signOut();
        setErrorMessage(
          mePayload.error || 'Gagal memverifikasi profil pengguna di server.'
        );
        return;
      }

      if (mePayload.profile.role !== expectedRole) {
        await supabase.auth.signOut();
        const actualLabel = ROLE_LABELS[mePayload.profile.role];
        const expectedLabel = ROLE_LABELS[expectedRole];
        setErrorMessage(
          `NIP ini terdaftar sebagai ${actualLabel}, bukan ${expectedLabel}. Silakan masuk melalui halaman ${actualLabel}.`
        );
        return;
      }

      onLoginSuccess(mePayload);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Terjadi gangguan jaringan saat masuk.';
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col justify-center p-4 sm:p-6 lg:p-10">
      <div className="w-full max-w-5xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Panel Kiri: Identitas Biru Tua */}
        <aside className="lg:col-span-5 bg-[#0B2545] text-white p-6 sm:p-8 lg:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#13315C] border border-white/15 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="font-display text-lg font-bold tracking-tight block whitespace-nowrap">
                  Kontrol Sekolah
                </span>
                <span className="text-xs text-slate-300 block">
                  Sistem Kehadiran Multi-Sekolah
                </span>
              </div>
            </div>

            <div className="mt-8 lg:mt-12">
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-balance">
                {mode === 'developer'
                  ? 'Portal Administrasi Developer'
                  : 'Pantau Kehadiran Sekolah Secara Terpadu'}
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                {mode === 'developer'
                  ? 'Kelola daftar sekolah, konfigurasi zona waktu, batas keterlambatan, dan pendaftaran akun kepala sekolah, wakasek, serta guru.'
                  : 'Masuk menggunakan NIP dan kata sandi untuk mengakses absensi gerbang, absensi kelas, dan pemantauan kepala sekolah.'}
              </p>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-white/15 space-y-2.5 text-xs sm:text-sm text-slate-300">
            <div className="flex items-center justify-between">
              <span>Autentikasi</span>
              <span className="font-medium text-white">NIP · Supabase Auth</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Zona Waktu</span>
              <span className="font-medium text-white">WIB · WITA · WIT</span>
            </div>
          </div>
        </aside>

        {/* Panel Kanan: Form Login */}
        <main className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto">
            {noticeMessage && (
              <div
                role="status"
                className="mb-5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                <span>{noticeMessage}</span>
              </div>
            )}

            <div className="mb-6">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B2545]">
                {mode === 'developer' ? 'Masuk sebagai Developer' : 'Masuk ke Akun Anda'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {mode === 'developer'
                  ? 'Gunakan NIP dan kata sandi Developer yang terdaftar di server.'
                  : 'Pilih peran Anda terlebih dahulu sebelum memasukkan NIP.'}
              </p>
            </div>

            {mode === 'developer' && !developerReady && (
              <div className="mb-5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
                Akun developer belum selesai dibuat oleh server. Pastikan secret
                <code className="font-mono-tabular font-semibold mx-1">DEVELOPER_NIP</code>
                dan
                <code className="font-mono-tabular font-semibold mx-1">DEVELOPER_PASSWORD</code>
                valid serta skema SQL sudah dijalankan.
              </div>
            )}

            {mode === 'school' && (
              <div className="mb-6">
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Pilih Peran
                </label>
                <div
                  role="tablist"
                  aria-label="Pilih peran login"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200"
                >
                  {SCHOOL_ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = selectedRole === opt.role;
                    return (
                      <button
                        key={opt.role}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setSelectedRole(opt.role);
                          setErrorMessage(null);
                        }}
                        className={`min-h-[44px] px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#0B2545] text-white shadow-sm'
                            : 'text-slate-600 hover:text-[#0B2545] hover:bg-white/70'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 rounded-2xl bg-red-50 border border-red-200 px-4 py-3.5 text-sm text-red-900 flex items-start gap-2.5"
              >
                <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="nip-input"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  {mode === 'developer' ? 'NIP Developer' : 'NIP'}
                </label>
                <input
                  id="nip-input"
                  type="text"
                  inputMode="text"
                  autoComplete="username"
                  value={nip}
                  onChange={(e) => setNip(e.target.value)}
                  placeholder="Contoh: 198501012010011001"
                  disabled={loading}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-tabular text-base placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25 focus:border-[#0B2545]"
                />
              </div>

              <div>
                <label
                  htmlFor="password-input"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Kata Sandi
                </label>
                <div className="relative">
                  <input
                    id="password-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    disabled={loading}
                    className="w-full min-h-[48px] pl-4 pr-12 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/25 focus:border-[#0B2545]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[52px] mt-2 px-6 py-3.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] active:scale-[0.99] disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Memverifikasi Akun...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>
                      {mode === 'developer'
                        ? 'Masuk ke Halaman Developer'
                        : `Masuk sebagai ${ROLE_LABELS[selectedRole]}`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-sm">
              {mode === 'school' ? (
                <>
                  <span className="text-slate-500">Pengelola sistem?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      onNavigate('/developer');
                    }}
                    className="font-semibold text-[#0B2545] hover:underline py-2 px-1 cursor-pointer"
                  >
                    Login Developer
                  </button>
                </>
              ) : (
                <>
                  <span className="text-slate-500">Pengguna sekolah?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      onNavigate('/');
                    }}
                    className="font-semibold text-[#0B2545] hover:underline py-2 px-1 cursor-pointer"
                  >
                    Kembali ke Login Sekolah
                  </button>
                </>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
