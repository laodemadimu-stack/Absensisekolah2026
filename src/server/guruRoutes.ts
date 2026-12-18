import express from 'express';
import {
  DAY_NAMES_ID,
  type ClassAttendanceStatus,
  type SchoolTimezone,
  type TodayScheduleItem,
} from '../types/app.ts';
import { formatIsoInSchoolTz, getSchoolNow } from './schoolTime.ts';
import { requireActiveProfile } from './supabaseAdmin.ts';

export const guruRouter = express.Router();

const VALID_ATTENDANCE_STATUSES: ClassAttendanceStatus[] = [
  'Hadir',
  'Sakit',
  'Izin',
  'Alpa',
];

function normalizeTimeHms(t: string): string {
  const trimmed = t.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  return '07:00:00';
}

// Daftar kelas aktif di sekolah guru (untuk memilih kelas pada jadwal)
guruRouter.get('/classes', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Akun Guru belum terhubung ke sekolah.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('classes')
    .select('id, school_id, nama, tingkat, aktif')
    .eq('school_id', schoolId)
    .eq('aktif', true)
    .order('nama', { ascending: true });

  if (error) {
    res.status(500).json({ error: `Gagal memuat daftar kelas: ${error.message}` });
    return;
  }

  res.json({ classes: data || [] });
});

// Daftar jadwal milik guru sendiri
guruRouter.get('/schedules', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const [{ data: school }, { data, error }] = await Promise.all([
    auth.supabaseAdmin
      .from('schools')
      .select('zona_waktu')
      .eq('id', schoolId)
      .single(),
    auth.supabaseAdmin
      .from('schedules')
      .select(
        'id, school_id, teacher_id, class_id, mapel, hari, jam_ke_awal, jam_ke_akhir, jam_mulai, jam_selesai, aktif, created_at, classes(nama)'
      )
      .eq('school_id', schoolId)
      .eq('teacher_id', auth.profile.id)
      .order('hari', { ascending: true })
      .order('jam_mulai', { ascending: true }),
  ]);

  if (error) {
    res.status(500).json({ error: `Gagal memuat jadwal: ${error.message}` });
    return;
  }

  const zona = (school?.zona_waktu || 'WIB') as SchoolTimezone;
  const schoolNow = getSchoolNow(zona);

  const schedules = (data || []).map((row) => {
    const rawClass = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    return {
      id: row.id,
      school_id: row.school_id,
      teacher_id: row.teacher_id,
      class_id: row.class_id,
      class_name: rawClass?.nama || '-',
      mapel: row.mapel,
      hari: row.hari,
      jam_ke_awal: row.jam_ke_awal,
      jam_ke_akhir: row.jam_ke_akhir,
      jam_mulai: row.jam_mulai,
      jam_selesai: row.jam_selesai,
      aktif: row.aktif,
      created_at: row.created_at,
    };
  });

  res.json({ schedules, schoolNow, zonaWaktu: zona });
});

// Tambah jadwal mengajar milik guru sendiri
guruRouter.post('/schedules', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as {
    class_id?: string;
    mapel?: string;
    hari?: number;
    jam_ke_awal?: number;
    jam_ke_akhir?: number;
    jam_mulai?: string;
    jam_selesai?: string;
  };

  const classId = body.class_id?.trim() || '';
  const mapel = body.mapel?.trim() || auth.profile.mapel || '';
  const hari = Number(body.hari);
  const jamKeAwal = Number(body.jam_ke_awal);
  const jamKeAkhir = Number(body.jam_ke_akhir);
  const jamMulai = normalizeTimeHms(body.jam_mulai || '');
  const jamSelesai = normalizeTimeHms(body.jam_selesai || '');

  if (!classId || !mapel) {
    res.status(400).json({ error: 'Kelas dan mata pelajaran wajib diisi.' });
    return;
  }
  if (!Number.isInteger(hari) || hari < 1 || hari > 7) {
    res.status(400).json({ error: 'Hari harus dipilih antara Senin sampai Minggu.' });
    return;
  }
  if (
    !Number.isInteger(jamKeAwal) ||
    !Number.isInteger(jamKeAkhir) ||
    jamKeAwal < 1 ||
    jamKeAkhir < jamKeAwal
  ) {
    res.status(400).json({ error: 'Jam ke-akhir harus lebih besar atau sama dengan jam ke-awal.' });
    return;
  }
  if (jamSelesai <= jamMulai) {
    res.status(400).json({ error: 'Jam selesai harus lebih akhir daripada jam mulai.' });
    return;
  }

  const { data: classRow } = await auth.supabaseAdmin
    .from('classes')
    .select('id, nama')
    .eq('id', classId)
    .eq('school_id', schoolId)
    .maybeSingle();

  if (!classRow) {
    res.status(400).json({ error: 'Kelas tidak ditemukan di sekolah Anda.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('schedules')
    .insert({
      school_id: schoolId,
      teacher_id: auth.profile.id,
      class_id: classId,
      mapel,
      hari,
      jam_ke_awal: jamKeAwal,
      jam_ke_akhir: jamKeAkhir,
      jam_mulai: jamMulai,
      jam_selesai: jamSelesai,
      aktif: true,
    })
    .select('*')
    .single();

  if (error || !data) {
    res.status(400).json({
      error: `Gagal menyimpan jadwal: ${error?.message || 'Error tidak diketahui'}`,
    });
    return;
  }

  res.status(201).json({
    schedule: {
      ...data,
      class_name: classRow.nama,
    },
  });
});

// Ubah jadwal milik guru sendiri
guruRouter.patch('/schedules/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as {
    class_id?: string;
    mapel?: string;
    hari?: number;
    jam_ke_awal?: number;
    jam_ke_akhir?: number;
    jam_mulai?: string;
    jam_selesai?: string;
  };

  const classId = body.class_id?.trim() || '';
  const mapel = body.mapel?.trim() || auth.profile.mapel || '';
  const hari = Number(body.hari);
  const jamKeAwal = Number(body.jam_ke_awal);
  const jamKeAkhir = Number(body.jam_ke_akhir);
  const jamMulai = normalizeTimeHms(body.jam_mulai || '');
  const jamSelesai = normalizeTimeHms(body.jam_selesai || '');

  if (!classId || !mapel || !Number.isInteger(hari) || hari < 1 || hari > 7) {
    res.status(400).json({ error: 'Kelas, mapel, dan hari wajib diisi dengan benar.' });
    return;
  }
  if (jamKeAwal < 1 || jamKeAkhir < jamKeAwal || jamSelesai <= jamMulai) {
    res.status(400).json({ error: 'Rentang jam ke dan waktu mulai/selesai tidak valid.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('schedules')
    .update({
      class_id: classId,
      mapel,
      hari,
      jam_ke_awal: jamKeAwal,
      jam_ke_akhir: jamKeAkhir,
      jam_mulai: jamMulai,
      jam_selesai: jamSelesai,
    })
    .eq('id', req.params.id)
    .eq('teacher_id', auth.profile.id)
    .eq('school_id', schoolId)
    .select('*, classes(nama)')
    .maybeSingle();

  if (error || !data) {
    res.status(400).json({
      error: error?.message || 'Jadwal tidak ditemukan atau bukan milik Anda.',
    });
    return;
  }

  const rawClass = Array.isArray(data.classes) ? data.classes[0] : data.classes;
  res.json({
    schedule: {
      ...data,
      class_name: rawClass?.nama || '-',
    },
  });
});

// Hapus jadwal milik guru sendiri
guruRouter.delete('/schedules/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const { error } = await auth.supabaseAdmin
    .from('schedules')
    .delete()
    .eq('id', req.params.id)
    .eq('teacher_id', auth.profile.id)
    .eq('school_id', schoolId);

  if (error) {
    res.status(400).json({ error: `Gagal menghapus jadwal: ${error.message}` });
    return;
  }

  res.json({ ok: true });
});

// Jadwal hari ini berdasarkan jam server & zona waktu sekolah
guruRouter.get('/today', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const { data: school, error: schoolErr } = await auth.supabaseAdmin
    .from('schools')
    .select('id, nama, zona_waktu')
    .eq('id', schoolId)
    .single();

  if (schoolErr || !school) {
    res.status(400).json({ error: 'Data sekolah tidak ditemukan.' });
    return;
  }

  const zona = (school.zona_waktu || 'WIB') as SchoolTimezone;
  const schoolNow = getSchoolNow(zona);

  const [{ data: schedules, error: schedErr }, { data: checkins, error: checkErr }] =
    await Promise.all([
      auth.supabaseAdmin
        .from('schedules')
        .select(
          'id, school_id, teacher_id, class_id, mapel, hari, jam_ke_awal, jam_ke_akhir, jam_mulai, jam_selesai, aktif, classes(nama)'
        )
        .eq('school_id', schoolId)
        .eq('teacher_id', auth.profile.id)
        .eq('hari', schoolNow.weekdayIso)
        .eq('aktif', true)
        .order('jam_mulai', { ascending: true }),
      auth.supabaseAdmin
        .from('teacher_checkins')
        .select('id, schedule_id, jam_masuk, catatan')
        .eq('school_id', schoolId)
        .eq('teacher_id', auth.profile.id)
        .eq('tanggal', schoolNow.dateIso),
    ]);

  if (schedErr || checkErr) {
    res.status(500).json({
      error: schedErr?.message || checkErr?.message || 'Gagal memuat jadwal hari ini.',
    });
    return;
  }

  const checkinMap = new Map<
    string,
    { id: string; jam_masuk: string; catatan: string | null }
  >();
  for (const c of checkins || []) {
    checkinMap.set(c.schedule_id, c);
  }

  const items: TodayScheduleItem[] = (schedules || []).map((s) => {
    const rawClass = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    const ci = checkinMap.get(s.id);
    const jamMulai = normalizeTimeHms(s.jam_mulai);
    const jamSelesai = normalizeTimeHms(s.jam_selesai);

    let windowStatus: TodayScheduleItem['windowStatus'] = 'belum_mulai';
    if (ci) {
      windowStatus = 'sudah_masuk';
    } else if (schoolNow.timeHms < jamMulai) {
      windowStatus = 'belum_mulai';
    } else if (schoolNow.timeHms > jamSelesai) {
      windowStatus = 'sudah_lewat';
    } else {
      windowStatus = 'sedang_berlangsung';
    }

    return {
      id: s.id,
      school_id: s.school_id,
      teacher_id: s.teacher_id,
      class_id: s.class_id,
      class_name: rawClass?.nama || '-',
      mapel: s.mapel,
      hari: s.hari,
      jam_ke_awal: s.jam_ke_awal,
      jam_ke_akhir: s.jam_ke_akhir,
      jam_mulai: s.jam_mulai,
      jam_selesai: s.jam_selesai,
      aktif: s.aktif,
      isCheckedIn: Boolean(ci),
      checkin: ci
        ? {
            id: ci.id,
            jam_masuk_local: formatIsoInSchoolTz(ci.jam_masuk, zona) || '-',
            catatan: ci.catatan,
          }
        : null,
      windowStatus,
    };
  });

  res.json({
    schoolNow,
    zonaWaktu: zona,
    hariNama: DAY_NAMES_ID[schoolNow.weekdayIso] || '',
    schedules: items,
  });
});

// Ambil daftar siswa untuk jadwal tertentu (beserta absensi hari ini jika sudah disimpan)
guruRouter.get('/schedules/:id/students', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const [{ data: school }, { data: schedule, error: schedErr }] = await Promise.all([
    auth.supabaseAdmin
      .from('schools')
      .select('zona_waktu')
      .eq('id', schoolId)
      .single(),
    auth.supabaseAdmin
      .from('schedules')
      .select('id, class_id, mapel, hari, jam_ke_awal, jam_ke_akhir, jam_mulai, jam_selesai, classes(nama)')
      .eq('id', req.params.id)
      .eq('teacher_id', auth.profile.id)
      .eq('school_id', schoolId)
      .maybeSingle(),
  ]);

  if (schedErr || !schedule) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }

  const zona = (school?.zona_waktu || 'WIB') as SchoolTimezone;
  const schoolNow = getSchoolNow(zona);

  const [{ data: students, error: studErr }, { data: checkin }] = await Promise.all([
    auth.supabaseAdmin
      .from('students')
      .select('id, nis, nama')
      .eq('school_id', schoolId)
      .eq('class_id', schedule.class_id)
      .eq('aktif', true)
      .order('nama', { ascending: true }),
    auth.supabaseAdmin
      .from('teacher_checkins')
      .select('id, jam_masuk, catatan')
      .eq('schedule_id', schedule.id)
      .eq('tanggal', schoolNow.dateIso)
      .maybeSingle(),
  ]);

  if (studErr) {
    res.status(500).json({ error: `Gagal memuat daftar siswa: ${studErr.message}` });
    return;
  }

  const savedAttendance = new Map<string, { status: ClassAttendanceStatus; keterangan: string | null }>();
  if (checkin) {
    const { data: attRows } = await auth.supabaseAdmin
      .from('class_attendance')
      .select('student_id, status, keterangan')
      .eq('checkin_id', checkin.id);

    for (const r of attRows || []) {
      savedAttendance.set(r.student_id, {
        status: r.status as ClassAttendanceStatus,
        keterangan: r.keterangan,
      });
    }
  }

  const rawClass = Array.isArray(schedule.classes)
    ? schedule.classes[0]
    : schedule.classes;

  res.json({
    schedule: {
      ...schedule,
      class_name: rawClass?.nama || '-',
    },
    alreadyCheckedIn: Boolean(checkin),
    checkin: checkin
      ? {
          id: checkin.id,
          jam_masuk_local: formatIsoInSchoolTz(checkin.jam_masuk, zona) || '-',
          catatan: checkin.catatan,
        }
      : null,
    students: (students || []).map((st) => {
      const saved = savedAttendance.get(st.id);
      return {
        id: st.id,
        nis: st.nis,
        nama: st.nama,
        status: saved?.status || ('Hadir' as ClassAttendanceStatus),
        keterangan: saved?.keterangan || '',
      };
    }),
  });
});

// Simpan absensi siswa kelas sekaligus mencatat guru sudah masuk (hanya pada hari & rentang jam jadwal)
guruRouter.post('/checkins', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as {
    schedule_id?: string;
    catatan?: string;
    attendance?: Array<{
      student_id?: string;
      status?: ClassAttendanceStatus;
      keterangan?: string;
    }>;
  };

  const scheduleId = body.schedule_id?.trim() || '';
  if (!scheduleId) {
    res.status(400).json({ error: 'ID jadwal wajib dikirim.' });
    return;
  }

  const [{ data: school, error: schoolErr }, { data: schedule, error: schedErr }] =
    await Promise.all([
      auth.supabaseAdmin
        .from('schools')
        .select('id, nama, zona_waktu, aktif')
        .eq('id', schoolId)
        .single(),
      auth.supabaseAdmin
        .from('schedules')
        .select('id, class_id, mapel, hari, jam_mulai, jam_selesai, aktif')
        .eq('id', scheduleId)
        .eq('teacher_id', auth.profile.id)
        .eq('school_id', schoolId)
        .maybeSingle(),
    ]);

  if (schoolErr || !school || !school.aktif) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan atau nonaktif.' });
    return;
  }

  if (schedErr || !schedule || !schedule.aktif) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan atau bukan milik Anda.' });
    return;
  }

  const zona = (school.zona_waktu || 'WIB') as SchoolTimezone;
  const nowServer = new Date();
  const schoolNow = getSchoolNow(zona, nowServer);

  // Validasi ketat berdasarkan jam server & zona waktu sekolah
  if (schoolNow.weekdayIso !== schedule.hari) {
    const schedDay = DAY_NAMES_ID[schedule.hari] || String(schedule.hari);
    const todayDay = DAY_NAMES_ID[schoolNow.weekdayIso] || String(schoolNow.weekdayIso);
    res.status(403).json({
      error: `Absen hanya dapat dilakukan pada hari ${schedDay}. Hari ini di server (${zona}) adalah ${todayDay}.`,
    });
    return;
  }

  const jamMulai = normalizeTimeHms(schedule.jam_mulai);
  const jamSelesai = normalizeTimeHms(schedule.jam_selesai);
  if (schoolNow.timeHms < jamMulai || schoolNow.timeHms > jamSelesai) {
    res.status(403).json({
      error: `Absen hanya dapat dilakukan pada rentang jam ${jamMulai.slice(0, 5)} - ${jamSelesai.slice(0, 5)} ${zona}. Jam server saat ini: ${schoolNow.timeHm} ${zona}.`,
    });
    return;
  }

  // Pastikan belum pernah masuk untuk jadwal & tanggal ini
  const { data: existingCheckin } = await auth.supabaseAdmin
    .from('teacher_checkins')
    .select('id')
    .eq('schedule_id', scheduleId)
    .eq('tanggal', schoolNow.dateIso)
    .maybeSingle();

  if (existingCheckin) {
    res.status(409).json({
      error: 'Anda sudah masuk dan menyimpan absensi untuk jadwal ini hari ini.',
    });
    return;
  }

  // Ambil daftar siswa valid di kelas tersebut
  const { data: classStudents, error: studErr } = await auth.supabaseAdmin
    .from('students')
    .select('id')
    .eq('school_id', schoolId)
    .eq('class_id', schedule.class_id)
    .eq('aktif', true);

  if (studErr) {
    res.status(500).json({ error: `Gagal memverifikasi siswa kelas: ${studErr.message}` });
    return;
  }

  const validStudentIds = new Set((classStudents || []).map((s) => s.id));
  const inputMap = new Map<
    string,
    { status: ClassAttendanceStatus; keterangan: string | null }
  >();

  for (const item of body.attendance || []) {
    if (item.student_id && validStudentIds.has(item.student_id)) {
      const st =
        item.status && VALID_ATTENDANCE_STATUSES.includes(item.status)
          ? item.status
          : 'Hadir';
      inputMap.set(item.student_id, {
        status: st,
        keterangan: item.keterangan?.trim() || null,
      });
    }
  }

  // Insert teacher_checkins terlebih dahulu, lalu class_attendance
  const { data: insertedCheckin, error: checkinErr } = await auth.supabaseAdmin
    .from('teacher_checkins')
    .insert({
      school_id: schoolId,
      schedule_id: scheduleId,
      teacher_id: auth.profile.id,
      tanggal: schoolNow.dateIso,
      jam_masuk: nowServer.toISOString(),
      catatan: body.catatan?.trim() || null,
    })
    .select('*')
    .single();

  if (checkinErr || !insertedCheckin) {
    res.status(500).json({
      error: `Gagal menyimpan kehadiran guru: ${checkinErr?.message || 'Error tidak diketahui'}`,
    });
    return;
  }

  const attendanceRows = Array.from(validStudentIds).map((studentId) => {
    const chosen = inputMap.get(studentId);
    return {
      school_id: schoolId,
      checkin_id: insertedCheckin.id,
      student_id: studentId,
      status: chosen?.status || 'Hadir',
      keterangan: chosen?.keterangan || null,
    };
  });

  if (attendanceRows.length > 0) {
    const { error: attErr } = await auth.supabaseAdmin
      .from('class_attendance')
      .insert(attendanceRows);

    if (attErr) {
      // Rollback teacher_checkins agar guru tidak dianggap masuk tanpa absensi siswa tersimpan
      await auth.supabaseAdmin
        .from('teacher_checkins')
        .delete()
        .eq('id', insertedCheckin.id);

      res.status(500).json({
        error: `Gagal menyimpan absensi siswa: ${attErr.message}`,
      });
      return;
    }
  }

  res.status(201).json({
    checkin: insertedCheckin,
    jam_masuk_local: schoolNow.timeHm,
    savedCount: attendanceRows.length,
  });
});

// Riwayat mengajar milik guru sendiri
guruRouter.get('/history', async (req, res) => {
  const auth = await requireActiveProfile(req, ['guru']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const [{ data: school }, { data: checkins, error: checkErr }] = await Promise.all([
    auth.supabaseAdmin
      .from('schools')
      .select('zona_waktu')
      .eq('id', schoolId)
      .single(),
    auth.supabaseAdmin
      .from('teacher_checkins')
      .select(
        'id, tanggal, jam_masuk, catatan, schedules(mapel, hari, jam_ke_awal, jam_ke_akhir, jam_mulai, jam_selesai, classes(nama))'
      )
      .eq('school_id', schoolId)
      .eq('teacher_id', auth.profile.id)
      .order('tanggal', { ascending: false })
      .order('jam_masuk', { ascending: false })
      .limit(100),
  ]);

  if (checkErr) {
    res.status(500).json({ error: `Gagal memuat riwayat mengajar: ${checkErr.message}` });
    return;
  }

  const zona = (school?.zona_waktu || 'WIB') as SchoolTimezone;
  const checkinIds = (checkins || []).map((c) => c.id);

  const countMap = new Map<
    string,
    { hadir: number; sakit: number; izin: number; alpa: number }
  >();

  if (checkinIds.length > 0) {
    const { data: attRows } = await auth.supabaseAdmin
      .from('class_attendance')
      .select('checkin_id, status')
      .in('checkin_id', checkinIds);

    for (const r of attRows || []) {
      const cur = countMap.get(r.checkin_id) || {
        hadir: 0,
        sakit: 0,
        izin: 0,
        alpa: 0,
      };
      if (r.status === 'Hadir') cur.hadir += 1;
      else if (r.status === 'Sakit') cur.sakit += 1;
      else if (r.status === 'Izin') cur.izin += 1;
      else if (r.status === 'Alpa') cur.alpa += 1;
      countMap.set(r.checkin_id, cur);
    }
  }

  const history = (checkins || []).map((c) => {
    const rawSched = Array.isArray(c.schedules) ? c.schedules[0] : c.schedules;
    const rawClass = rawSched?.classes
      ? Array.isArray(rawSched.classes)
        ? rawSched.classes[0]
        : rawSched.classes
      : null;

    return {
      id: c.id,
      tanggal: c.tanggal,
      jam_masuk_local: formatIsoInSchoolTz(c.jam_masuk, zona) || '-',
      catatan: c.catatan,
      mapel: rawSched?.mapel || '-',
      class_name: rawClass?.nama || '-',
      hari: rawSched?.hari || 1,
      jam_ke_awal: rawSched?.jam_ke_awal || 1,
      jam_ke_akhir: rawSched?.jam_ke_akhir || 1,
      jam_mulai: rawSched?.jam_mulai || '',
      jam_selesai: rawSched?.jam_selesai || '',
      counts: countMap.get(c.id) || { hadir: 0, sakit: 0, izin: 0, alpa: 0 },
    };
  });

  res.json({ history, zonaWaktu: zona });
});
