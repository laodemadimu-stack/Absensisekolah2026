import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import type { PublicConfigResponse } from '../types/app.ts';

interface SecretConfigErrorProps {
  config: PublicConfigResponse;
  checking: boolean;
  onRecheck: () => void;
}

export function SecretConfigError({
  config,
  checking,
  onRecheck,
}: SecretConfigErrorProps) {
  const hasMissingSecrets = config.missingSecrets.length > 0;

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
            {hasMissingSecrets ? (
              <ShieldAlert className="w-6 h-6 text-red-700" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-amber-700" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold text-[#0B2545] tracking-tight text-balance">
              {hasMissingSecrets
                ? 'Konfigurasi Environment Belum Lengkap'
                : 'Skema Database Supabase Belum Siap'}
            </h1>
            <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
              {hasMissingSecrets
                ? 'Aplikasi Kontrol Sekolah tidak dapat terhubung sebelum semua secret wajib berikut diatur pada environment server.'
                : config.schemaMessage ||
                  'Pastikan file supabase/schema.sql telah dijalankan di Supabase SQL Editor.'}
            </p>
          </div>
        </div>

        {hasMissingSecrets && (
          <div className="mt-6 rounded-2xl bg-red-50/70 border border-red-200 p-4 sm:p-5">
            <p className="text-sm font-semibold text-red-900">
              Secret yang belum terisi:
            </p>
            <ul className="mt-3 space-y-2">
              {config.missingSecrets.map((secretName) => (
                <li
                  key={secretName}
                  className="flex items-center justify-between text-sm bg-white border border-red-200 rounded-xl px-3.5 py-2.5"
                >
                  <code className="font-mono-tabular font-semibold text-red-800">
                    {secretName}
                  </code>
                  <span className="text-xs font-medium text-red-700">
                    Belum diatur
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!hasMissingSecrets && !config.schemaReady && (
          <div className="mt-6 rounded-2xl bg-amber-50/80 border border-amber-200 p-4 sm:p-5 text-sm text-amber-950 space-y-2">
            <p className="font-semibold">Langkah perbaikan:</p>
            <ol className="list-decimal list-inside space-y-1 text-amber-900">
              <li>Buka proyek Supabase Anda lalu masuk ke menu SQL Editor.</li>
              <li>Salin seluruh isi file <code className="font-mono-tabular font-semibold">supabase/schema.sql</code>.</li>
              <li>Jalankan query tersebut hingga selesai tanpa error, lalu tekan tombol di bawah.</li>
            </ol>
          </div>
        )}

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onRecheck}
            disabled={checking}
            className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Memeriksa Koneksi...' : 'Periksa Ulang Koneksi'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
