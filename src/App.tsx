import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { DeveloperDashboard } from './components/DeveloperDashboard.tsx';
import { ForcePasswordChangeView } from './components/ForcePasswordChangeView.tsx';
import { GuruDashboard } from './components/GuruDashboard.tsx';
import { KepsekDashboard } from './components/KepsekDashboard.tsx';
import { LoginView } from './components/LoginView.tsx';
import { SecretConfigError } from './components/SecretConfigError.tsx';
import { WakasekDashboard } from './components/WakasekDashboard.tsx';
import { getSupabaseClient } from './lib/supabaseClient.ts';
import {
  ROLE_LABELS,
  ROLE_ROUTES,
  type AuthMeResponse,
  type PublicConfigResponse,
} from './types/app.ts';

function normalizePathname(raw: string): string {
  if (!raw || raw === '/') return '/';
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizePathname(window.location.pathname)
  );
  const [config, setConfig] = useState<PublicConfigResponse | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [authData, setAuthData] = useState<AuthMeResponse | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const navigate = useCallback((to: string, replace = false) => {
    const normalized = normalizePathname(to);
    if (normalizePathname(window.location.pathname) !== normalized) {
      if (replace) {
        window.history.replaceState({}, '', normalized);
      } else {
        window.history.pushState({}, '', normalized);
      }
    }
    setPathname(normalized);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const fetchPublicConfig = useCallback(async (recheck = false) => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const res = await fetch(
        recheck ? '/api/public-config/recheck' : '/api/public-config',
        { method: recheck ? 'POST' : 'GET' }
      );
      if (!res.ok) {
        throw new Error('Gagal membaca konfigurasi server.');
      }
      const data = (await res.json()) as PublicConfigResponse;
      setConfig(data);
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : 'Gagal terhubung ke server.'
      );
    } finally {
      setConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPublicConfig(false);
  }, [fetchPublicConfig]);

  const supabase = useMemo(() => {
    if (!config?.supabaseUrl || !config?.supabaseAnonKey) {
      return null;
    }
    return getSupabaseClient(config.supabaseUrl, config.supabaseAnonKey);
  }, [config?.supabaseUrl, config?.supabaseAnonKey]);

  const getAccessToken = useCallback(async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  }, [supabase]);

  const restoreSession = useCallback(async () => {
    if (!supabase || !config?.schemaReady || config.missingSecrets.length > 0) {
      setSessionLoading(false);
      return;
    }

    setSessionLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setAuthData(null);
        return;
      }

      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        await supabase.auth.signOut();
        setAuthData(null);
        return;
      }

      const payload = (await res.json()) as AuthMeResponse;
      setAuthData(payload);
    } catch {
      setAuthData(null);
    } finally {
      setSessionLoading(false);
    }
  }, [supabase, config?.schemaReady, config?.missingSecrets.length, getAccessToken]);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  // Role guard ketat: pengguna tidak bisa membuka halaman peran lain
  useEffect(() => {
    if (sessionLoading || configLoading) return;

    if (!authData) {
      if (pathname !== '/' && pathname !== '/developer') {
        setNoticeMessage('Silakan masuk terlebih dahulu untuk mengakses halaman tersebut.');
        navigate('/', true);
      }
      return;
    }

    const allowedPath = ROLE_ROUTES[authData.profile.role];
    if (pathname !== allowedPath) {
      if (pathname !== '/') {
        setNoticeMessage(
          `Akses ditolak: Anda masuk sebagai ${ROLE_LABELS[authData.profile.role]} dan diarahkan ke halaman peran Anda.`
        );
      }
      navigate(allowedPath, true);
    }
  }, [authData, pathname, sessionLoading, configLoading, navigate]);

  async function handleLogout() {
    const previousRole = authData?.profile.role;
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAuthData(null);
    setNoticeMessage(null);
    navigate(previousRole === 'developer' ? '/developer' : '/', true);
  }

  if (configLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 text-[#0B2545] animate-spin" />
        <p className="text-sm font-medium text-slate-600">
          Menghubungkan ke server Kontrol Sekolah...
        </p>
      </div>
    );
  }

  if (configError || !config) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-red-200 p-6 text-center space-y-4">
          <h1 className="font-display text-lg font-bold text-red-900">
            Gagal Memuat Konfigurasi Server
          </h1>
          <p className="text-sm text-red-700">{configError || 'Respons server kosong.'}</p>
          <button
            type="button"
            onClick={() => void fetchPublicConfig(true)}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-[#0B2545] text-white text-sm font-semibold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  if (config.missingSecrets.length > 0 || !config.schemaReady || !supabase) {
    return (
      <SecretConfigError
        config={config}
        checking={configLoading}
        onRecheck={() => void fetchPublicConfig(true)}
      />
    );
  }

  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 text-[#0B2545] animate-spin" />
        <p className="text-sm font-medium text-slate-600">Memeriksa sesi login...</p>
      </div>
    );
  }

  if (!authData) {
    const loginMode = pathname === '/developer' ? 'developer' : 'school';
    return (
      <LoginView
        mode={loginMode}
        supabase={supabase}
        developerReady={config.developerReady}
        noticeMessage={noticeMessage}
        onNavigate={(to) => {
          setNoticeMessage(null);
          navigate(to);
        }}
        onLoginSuccess={(me) => {
          setNoticeMessage(null);
          setAuthData(me);
          navigate(ROLE_ROUTES[me.profile.role], true);
        }}
      />
    );
  }

  if (authData.profile.wajib_ganti_sandi) {
    return (
      <ForcePasswordChangeView
        supabase={supabase}
        profile={authData.profile}
        onPasswordChanged={() => {
          setAuthData((prev) =>
            prev
              ? {
                  ...prev,
                  profile: { ...prev.profile, wajib_ganti_sandi: false },
                }
              : null
          );
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (authData.profile.role === 'developer') {
    return (
      <DeveloperDashboard
        profile={authData.profile}
        getAccessToken={getAccessToken}
        noticeMessage={noticeMessage}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (authData.profile.role === 'wakasek') {
    return (
      <WakasekDashboard
        profile={authData.profile}
        school={authData.school}
        getAccessToken={getAccessToken}
        noticeMessage={noticeMessage}
        onRefreshSession={restoreSession}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (authData.profile.role === 'guru') {
    return (
      <GuruDashboard
        profile={authData.profile}
        school={authData.school}
        getAccessToken={getAccessToken}
        noticeMessage={noticeMessage}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <KepsekDashboard
      profile={authData.profile}
      school={authData.school}
      supabase={supabase}
      getAccessToken={getAccessToken}
      noticeMessage={noticeMessage}
      onLogout={() => void handleLogout()}
    />
  );
}
