export type UserRole = 'developer' | 'kepsek' | 'wakasek' | 'guru';

export type SchoolTimezone = 'WIB' | 'WITA' | 'WIT';

export interface SchoolRecord {
  id: string;
  nama: string;
  npsn: string;
  alamat: string;
  zona_waktu: SchoolTimezone;
  batas_jam_terlambat: string;
  jam_pulang: string;
  aktif: boolean;
  created_at?: string;
}

export interface UserProfile {
  id: string;
  school_id: string | null;
  nip: string;
  nama: string;
  role: UserRole;
  mapel: string | null;
  aktif: boolean;
  wajib_ganti_sandi: boolean;
  created_at?: string;
}

export interface PublicConfigResponse {
  supabaseUrl: string;
  supabaseAnonKey: string;
  missingSecrets: string[];
  schemaReady: boolean;
  schemaMessage: string | null;
  developerReady: boolean;
  developerNipHint?: string;
}

export interface AuthMeResponse {
  profile: UserProfile;
  school: SchoolRecord | null;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  developer: 'Developer',
  kepsek: 'Kepala Sekolah',
  wakasek: 'Wakasek Kesiswaan',
  guru: 'Guru Mapel',
};

export const ROLE_ROUTES: Record<UserRole, string> = {
  developer: '/developer',
  kepsek: '/kepsek',
  wakasek: '/wakasek',
  guru: '/guru',
};

export function nipToInternalEmail(nip: string): string {
  const cleanNip = nip.trim();
  return `${cleanNip}@sekolah.local`;
}
