import express from 'express';
import ExcelJS from 'exceljs';
import {
  DAY_NAMES_ID,
  type KepsekDashboardResponse,
  type KepsekScheduleTile,
  type ScheduleTileColor,
  type SchoolTimezone,
} from '../types/app.ts';
import { formatIsoInSchoolTz, getSchoolNow } from './schoolTime.ts';
import { requireActiveProfile } from './supabaseAdmin.ts';

export const kepsekRouter = express.Router();

function normalizeTimeHms(t: string): string {
  const trimmed = t.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  return '07:00:00';
}

function getIsoWeekdayFromDateStr(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return 1;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun .. 6 = Sat
  return day === 0 ? 7 : day;
}

async function buildKepsekDashboardData(
  supabaseAdmin: NonNullable<ReturnType<typeof import('./supabaseAdmin.ts').getSupabaseAdmin>>,
  schoolId: string,
  params: {
    date?: string;
    classId?: string;
    teacherId?: string;
  }
): Promise<{
  dashboard: KepsekDashboardResponse;
  gateStudentRows: Array<{
    nis: string;
    nama: string;
    class_name: string;
    jam_datang: string;
    status: string;
    jam_pulang: string;
  }>;
}> {
  const { data: school, error: schoolErr } = await supabaseAdmin
    .from('schools')
    .select('id, nama, zona_waktu')
    .eq('id', schoolId)
    .single();

  if (schoolErr || !school) {
    throw new Error('Data sekolah tidak ditemukan.');
  }

  const zona = (school.zona_waktu || 'WIB') as SchoolTimezone;
  const schoolNow = getSchoolNow(zona);
  const selectedDate =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date.trim())
      ? params.date.trim()
      : schoolNow.dateIso;
  const selectedWeekday = getIsoWeekdayFromDateStr(selectedDate);
  const classIdFilter = params.classId?.trim() || '';
  const teacherIdFilter = params.teacherId?.trim() || '';

  const [
    { data: classesData },
    { data: teachersData },
    { data: schedulesData, error: schedErr },
    { data: checkinsData, error: checkErr },
    { data: studentsData, error: studErr },
    { data: gateData, error: gateErr },
  ] = await Promise.all([
    supabaseAdmin
      .from('classes')
      .select('id, nama')
      .eq('school_id', schoolId)
      .eq('aktif', true)
      .order('nama', { ascending: true }),
    supabaseAdmin
      .from('profiles')
      .select('id, nama, mapel')
      .eq('school_id', schoolId)
      .eq('role', 'guru')
      .eq('aktif', true)
      .order('nama', { ascending: true }),
    (() => {
      let q = supabaseAdmin
        .from('schedules')
        .select(
          'id, teacher_id, class_id, mapel, jam_ke_awal, jam_ke_akhir, jam_mulai, jam_selesai, profiles(nama), classes(nama)'
        )
        .eq('school_id', schoolId)
        .eq('hari', selectedWeekday)
        .eq('aktif', true)
        .order('jam_mulai', { ascending: true });
      if (classIdFilter) q = q.eq('class_id', classIdFilter);
      if (teacherIdFilter) q = q.eq('teacher_id', teacherIdFilter);
      return q;
    })(),
    supabaseAdmin
      .from('teacher_checkins')
      .select('id, schedule_id, jam_masuk')
      .eq('school_id', schoolId)
      .eq('tanggal', selectedDate),
    (() => {
      let q = supabaseAdmin
        .from('students')
        .select('id, nis, nama, class_id, classes(nama)')
        .eq('school_id', schoolId)
        .eq('aktif', true)
        .order('nama', { ascending: true });
      if (classIdFilter) q = q.eq('class_id', classIdFilter);
      return q;
    })(),
    supabaseAdmin
      .from('gate_attendance')
      .select('student_id, jam_datang, terlambat, jam_pulang')
      .eq('school_id', schoolId)
      .eq('tanggal', selectedDate),
  ]);

  if (schedErr || checkErr || studErr || gateErr) {
    throw new Error(
      schedErr?.message ||
        checkErr?.message ||
        studErr?.message ||
        gateErr?.message ||
        'Gagal memuat data dashboard Kepala Sekolah.'
    );
  }

  const checkinMap = new Map<string, { id: string; jam_masuk: string }>();
  for (const ci of checkinsData || []) {
    checkinMap.set(ci.schedule_id, ci);
  }

  const tiles: KepsekScheduleTile[] = (schedulesData || []).map((s) => {
    const rawTeacher = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    const rawClass = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    const ci = checkinMap.get(s.id);
    const jamMulai = normalizeTimeHms(s.jam_mulai);

    let tileColor: ScheduleTileColor = 'ABU-ABU';
    let statusLabel = 'Belum Dimulai';
    let jamMasukLocal: string | null = null;

    if (ci) {
      tileColor = 'HIJAU';
      statusLabel = 'Sudah Masuk';
      jamMasukLocal = formatIsoInSchoolTz(ci.jam_masuk, zona);
    } else if (selectedDate < schoolNow.dateIso) {
      tileColor = 'MERAH';
      statusLabel = 'Belum Masuk';
    } else if (selectedDate > schoolNow.dateIso) {
      tileColor = 'ABU-ABU';
      statusLabel = 'Belum Dimulai';
    } else if (schoolNow.timeHms >= jamMulai) {
      tileColor = 'MERAH';
      statusLabel = 'Belum Masuk';
    } else {
      tileColor = 'ABU-ABU';
      statusLabel = 'Belum Dimulai';
    }

    return {
      schedule_id: s.id,
      teacher_id: s.teacher_id,
      teacher_name: rawTeacher?.nama || 'Guru',
      mapel: s.mapel,
      class_id: s.class_id,
      class_name: rawClass?.nama || '-',
      jam_ke_awal: s.jam_ke_awal,
      jam_ke_akhir: s.jam_ke_akhir,
      jam_mulai: s.jam_mulai,
      jam_selesai: s.jam_selesai,
      tile_color: tileColor,
      status_label: statusLabel,
      jam_masuk_local: jamMasukLocal,
    };
  });

  const gateMap = new Map<
    string,
    { jam_datang: string | null; terlambat: boolean; jam_pulang: string | null }
  >();
  for (const g of gateData || []) {
    gateMap.set(g.student_id, g);
  }

  let siswaHadir = 0;
  let siswaTerlambat = 0;
  let siswaPulang = 0;
  let siswaTidakHadir = 0;

  const gateStudentRows = (studentsData || []).map((st) => {
    const rawClass = Array.isArray(st.classes) ? st.classes[0] : st.classes;
    const g = gateMap.get(st.id);
    const jamDatang = formatIsoInSchoolTz(g?.jam_datang, zona);
    const jamPulang = formatIsoInSchoolTz(g?.jam_pulang, zona);

    if (jamDatang) {
      siswaHadir += 1;
      if (g?.terlambat) siswaTerlambat += 1;
    } else {
      siswaTidakHadir += 1;
    }

    if (jamPulang) {
      siswaPulang += 1;
    }

    return {
      nis: st.nis,
      nama: st.nama,
      class_name: rawClass?.nama || '-',
      jam_datang: jamDatang || '-',
      status: !jamDatang
        ? 'TIDAK HADIR'
        : g?.terlambat
          ? 'TERLAMBAT'
          : 'TEPAT WAKTU',
      jam_pulang: jamPulang || '-',
    };
  });

  const guruSudahMasuk = tiles.filter((t) => t.tile_color === 'HIJAU').length;
  const guruBelumMasuk = tiles.filter((t) => t.tile_color === 'MERAH').length;
  const guruBelumMulai = tiles.filter((t) => t.tile_color === 'ABU-ABU').length;

  return {
    dashboard: {
      schoolName: school.nama,
      zonaWaktu: zona,
      selectedDate,
      todayDate: schoolNow.dateIso,
      serverTimeHm: schoolNow.timeHm,
      hariNama: DAY_NAMES_ID[selectedWeekday] || '',
      tiles,
      summary: {
        totalJadwal: tiles.length,
        guruSudahMasuk,
        guruBelumMasuk,
        guruBelumMulai,
        totalSiswa: (studentsData || []).length,
        siswaHadir,
        siswaTerlambat,
        siswaPulang,
        siswaTidakHadir,
      },
      filters: {
        classes: classesData || [],
        teachers: teachersData || [],
      },
    },
    gateStudentRows,
  };
}

// Endpoint dashboard read-only Kepala Sekolah
kepsekRouter.get('/dashboard', async (req, res) => {
  const auth = await requireActiveProfile(req, ['kepsek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  try {
    const { dashboard } = await buildKepsekDashboardData(
      auth.supabaseAdmin,
      schoolId,
      {
        date: typeof req.query.date === 'string' ? req.query.date : undefined,
        classId: typeof req.query.classId === 'string' ? req.query.classId : undefined,
        teacherId:
          typeof req.query.teacherId === 'string' ? req.query.teacherId : undefined,
      }
    );
    res.json(dashboard);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Gagal memuat dashboard Kepala Sekolah.',
    });
  }
});

// Ekspor laporan Kepala Sekolah ke Excel (.xlsx) - read-only
kepsekRouter.get('/export', async (req, res) => {
  const auth = await requireActiveProfile(req, ['kepsek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  try {
    const { dashboard, gateStudentRows } = await buildKepsekDashboardData(
      auth.supabaseAdmin,
      schoolId,
      {
        date: typeof req.query.date === 'string' ? req.query.date : undefined,
        classId: typeof req.query.classId === 'string' ? req.query.classId : undefined,
        teacherId:
          typeof req.query.teacherId === 'string' ? req.query.teacherId : undefined,
      }
    );

    const workbook = new ExcelJS.Workbook();

    // Sheet 1: Monitoring Jadwal Guru
    const teacherSheet = workbook.addWorksheet('Monitoring Guru');
    teacherSheet.addRow([`Laporan Monitoring Mengajar - ${dashboard.schoolName}`]);
    teacherSheet.addRow([
      `Tanggal: ${dashboard.selectedDate} (${dashboard.hariNama}) · Zona Waktu: ${dashboard.zonaWaktu}`,
    ]);
    teacherSheet.addRow([]);
    teacherSheet.addRow([
      'No',
      'Nama Guru',
      'Mata Pelajaran',
      'Kelas',
      'Jam Ke',
      'Waktu Jadwal',
      'Status',
      'Jam Guru Masuk',
    ]);

    dashboard.tiles.forEach((t, idx) => {
      teacherSheet.addRow([
        idx + 1,
        t.teacher_name,
        t.mapel,
        t.class_name,
        `${t.jam_ke_awal} - ${t.jam_ke_akhir}`,
        `${t.jam_mulai.slice(0, 5)} - ${t.jam_selesai.slice(0, 5)}`,
        `${t.tile_color} (${t.status_label})`,
        t.jam_masuk_local || '-',
      ]);
    });

    teacherSheet.columns.forEach((col) => {
      col.width = 18;
    });
    if (teacherSheet.columns[0]) teacherSheet.columns[0].width = 6;
    if (teacherSheet.columns[1]) teacherSheet.columns[1].width = 26;

    // Sheet 2: Ringkasan Kehadiran Siswa
    const studentSheet = workbook.addWorksheet('Kehadiran Siswa');
    studentSheet.addRow([`Kehadiran Gerbang Siswa - ${dashboard.schoolName}`]);
    studentSheet.addRow([
      `Hadir: ${dashboard.summary.siswaHadir} | Terlambat: ${dashboard.summary.siswaTerlambat} | Pulang: ${dashboard.summary.siswaPulang} | Tidak Hadir: ${dashboard.summary.siswaTidakHadir}`,
    ]);
    studentSheet.addRow([]);
    studentSheet.addRow([
      'No',
      'NIS',
      'Nama Siswa',
      'Kelas',
      'Jam Datang',
      'Status',
      'Jam Pulang',
    ]);

    gateStudentRows.forEach((r, idx) => {
      studentSheet.addRow([
        idx + 1,
        r.nis,
        r.nama,
        r.class_name,
        r.jam_datang,
        r.status,
        r.jam_pulang,
      ]);
    });

    studentSheet.columns.forEach((col) => {
      col.width = 18;
    });
    if (studentSheet.columns[0]) studentSheet.columns[0].width = 6;
    if (studentSheet.columns[2]) studentSheet.columns[2].width = 26;

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="laporan-kepsek-${dashboard.selectedDate}.xlsx"`
    );
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mengekspor laporan Excel.',
    });
  }
});
