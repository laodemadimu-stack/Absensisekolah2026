export type UserRole = 'developer' | 'kepsek' | 'wakasek' | 'guru';

export type SchoolTimezone = 'WIB' | 'WITA' | 'WIT';

export type WaMode = 'MANUAL' | 'OTOMATIS';

export type WaNotificationType = 'DATANG' | 'TERLAMBAT' | 'PULANG';

export type WaLogStatus =
  | 'antrean'
  | 'dibuka'
  | 'terkirim ke Fonnte'
  | 'gagal';

export interface SchoolRecord {
  id: string;
  nama: string;
  npsn: string;
  alamat: string;
  zona_waktu: SchoolTimezone;
  batas_jam_terlambat: string;
  jam_pulang: string;
  wa_mode: WaMode;
  wa_notif_datang: boolean;
  wa_notif_terlambat: boolean;
  wa_notif_pulang: boolean;
  aktif: boolean;
  has_fonnte_token?: boolean;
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

export interface ClassRecord {
  id: string;
  school_id: string;
  nama: string;
  tingkat: string;
  aktif: boolean;
  student_count?: number;
  created_at?: string;
}

export interface StudentRecord {
  id: string;
  school_id: string;
  class_id: string | null;
  nis: string;
  nama: string;
  nama_ortu: string;
  wa_ortu: string;
  aktif: boolean;
  created_at?: string;
  class_name?: string | null;
}

export interface WaLogRecord {
  id: string;
  school_id: string;
  gate_attendance_id: string | null;
  student_id: string;
  tipe: WaNotificationType;
  mode: WaMode;
  target_wa: string;
  pesan: string;
  status: WaLogStatus;
  response_detail: string | null;
  opened_at: string | null;
  opened_by: string | null;
  sent_at: string;
  created_at: string;
  student?: {
    nis: string;
    nama: string;
    nama_ortu: string;
    class_name?: string | null;
  };
}

export interface GateScanResponse {
  status: 'DATANG' | 'TERLAMBAT' | 'PULANG';
  jam: string;
  tanggal: string;
  student: {
    id: string;
    nis: string;
    nama: string;
    class_name: string;
    nama_ortu: string;
    wa_ortu: string;
  };
  waResult: {
    skipped: boolean;
    skipReason?: string;
    error?: string;
    log?: WaLogRecord;
    waMeUrl?: string;
  };
}

export interface DailyRecapRow {
  student_id: string;
  nis: string;
  nama: string;
  class_id: string | null;
  class_name: string;
  jam_datang: string | null;
  terlambat: boolean;
  jam_pulang: string | null;
  status_kehadiran: 'TEPAT WAKTU' | 'TERLAMBAT' | 'BELUM DATANG';
}

export interface MonthlyRecapRow {
  student_id: string;
  nis: string;
  nama: string;
  class_id: string | null;
  class_name: string;
  total_hadir: number;
  tepat_waktu: number;
  terlambat: number;
  total_pulang: number;
}

export type ClassAttendanceStatus = 'Hadir' | 'Sakit' | 'Izin' | 'Alpa';

export interface ScheduleRecord {
  id: string;
  school_id: string;
  teacher_id: string;
  class_id: string;
  class_name: string;
  mapel: string;
  hari: number; // 1 = Senin .. 7 = Minggu
  jam_ke_awal: number;
  jam_ke_akhir: number;
  jam_mulai: string;
  jam_selesai: string;
  aktif: boolean;
  created_at?: string;
}

export interface TodayScheduleItem extends ScheduleRecord {
  isCheckedIn: boolean;
  checkin: {
    id: string;
    jam_masuk_local: string;
    catatan: string | null;
  } | null;
  windowStatus: 'belum_mulai' | 'sedang_berlangsung' | 'sudah_lewat' | 'sudah_masuk';
}

export interface TeachingHistoryItem {
  id: string;
  tanggal: string;
  jam_masuk_local: string;
  catatan: string | null;
  mapel: string;
  class_name: string;
  hari: number;
  jam_ke_awal: number;
  jam_ke_akhir: number;
  jam_mulai: string;
  jam_selesai: string;
  counts: {
    hadir: number;
    sakit: number;
    izin: number;
    alpa: number;
  };
}

export const DAY_NAMES_ID: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

export type ScheduleTileColor = 'HIJAU' | 'MERAH' | 'ABU-ABU';

export interface KepsekScheduleTile {
  schedule_id: string;
  teacher_id: string;
  teacher_name: string;
  mapel: string;
  class_id: string;
  class_name: string;
  jam_ke_awal: number;
  jam_ke_akhir: number;
  jam_mulai: string;
  jam_selesai: string;
  tile_color: ScheduleTileColor;
  status_label: string;
  jam_masuk_local: string | null;
}

export interface KepsekDashboardResponse {
  schoolName: string;
  zonaWaktu: SchoolTimezone;
  selectedDate: string;
  todayDate: string;
  serverTimeHm: string;
  hariNama: string;
  tiles: KepsekScheduleTile[];
  summary: {
    totalJadwal: number;
    guruSudahMasuk: number;
    guruBelumMasuk: number;
    guruBelumMulai: number;
    totalSiswa: number;
    siswaHadir: number;
    siswaTerlambat: number;
    siswaPulang: number;
    siswaTidakHadir: number;
  };
  filters: {
    classes: Array<{ id: string; nama: string }>;
    teachers: Array<{ id: string; nama: string; mapel: string | null }>;
  };
}

export interface PublicConfigResponse {
  supabaseUrl: string;
  supabaseAnonKey: string;
  missingSecrets: string[];
  schemaReady: boolean;
  schemaMessage: string | null;
  developerReady: boolean;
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

export function normalizeWaPhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildWaMeUrl(targetWa62: string, message: string): string {
  const normalized = normalizeWaPhoneNumber(targetWa62);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function computeInitialPassword(nama: string): string {
  const exact = nama.trim();
  if (exact.length < 6) {
    return `${exact}123`;
  }
  return exact;
}
