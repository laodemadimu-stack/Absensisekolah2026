import { useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  LogOut,
  MessageSquare,
  QrCode,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { SchoolRecord, UserProfile } from '../types/app.ts';
import { WaSettingsAndQueue } from './WaSettingsAndQueue.tsx';
import { WakasekGateScanner } from './WakasekGateScanner.tsx';
import { WakasekRecapView } from './WakasekRecapView.tsx';
import { WakasekStudentsView } from './WakasekStudentsView.tsx';

interface WakasekDashboardProps {
  profile: UserProfile;
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
  noticeMessage?: string | null;
  onRefreshSession: () => Promise<void>;
  onLogout: () => void;
}

type WakasekTab = 'scan' | 'students' | 'recap' | 'wa-queue' | 'wa-settings';

export function WakasekDashboard({
  profile,
  school,
  getAccessToken,
  noticeMessage,
  onRefreshSession,
  onLogout,
}: WakasekDashboardProps) {
  const [activeTab, setActiveTab] = useState<WakasekTab>('scan');

  const navItems: Array<{
    id: WakasekTab;
    label: string;
    shortLabel: string;
    icon: typeof QrCode;
  }> = [
    { id: 'scan', label: 'Scan Gerbang', shortLabel: 'Scan', icon: QrCode },
    { id: 'students', label: 'Siswa & Kartu A4', shortLabel: 'Siswa', icon: Users },
    { id: 'recap', label: 'Rekap & Ekspor', shortLabel: 'Rekap', icon: BarChart3 },
    { id: 'wa-queue', label: 'Antrean WA', shortLabel: 'Antrean', icon: MessageSquare },
    { id: 'wa-settings', label: 'Pengaturan WA', shortLabel: 'Mode WA', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside className="no-print hidden lg:flex lg:w-68 lg:flex-col bg-[#0B2545] text-white p-6 justify-between shrink-0">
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
                Wakasek Kesiswaan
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
                  onClick={() => setActiveTab(item.id)}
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
      <header className="no-print lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-3">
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
      <main className="flex-1 p-4 sm:p-6 lg:p-10 pb-24 lg:pb-10">
        <div className="max-w-6xl mx-auto space-y-6">
          {noticeMessage && (
            <div
              role="alert"
              className="no-print rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 text-sm text-amber-950 flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span>{noticeMessage}</span>
            </div>
          )}

          {activeTab === 'scan' && (
            <WakasekGateScanner school={school} getAccessToken={getAccessToken} />
          )}

          {activeTab === 'students' && (
            <WakasekStudentsView school={school} getAccessToken={getAccessToken} />
          )}

          {activeTab === 'recap' && (
            <WakasekRecapView school={school} getAccessToken={getAccessToken} />
          )}

          {(activeTab === 'wa-queue' || activeTab === 'wa-settings') && (
            <WaSettingsAndQueue
              getAccessToken={getAccessToken}
              schoolId={school?.id}
              initialView={activeTab === 'wa-settings' ? 'settings' : 'queue'}
              canEditSettings={true}
              onSettingsUpdated={() => void onRefreshSession()}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Navigasi Wakasek"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 text-[10px] font-semibold cursor-pointer ${
                active ? 'text-[#0B2545]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
