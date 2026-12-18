import express from 'express';
import ExcelJS from 'exceljs';
import {
  normalizeWaPhoneNumber,
  type DailyRecapRow,
  type MonthlyRecapRow,
  type SchoolTimezone,
} from '../types/app.ts';
import { formatIsoInSchoolTz, getSchoolNow, isTimeAfterThreshold } from './schoolTime.ts';
import { requireActiveProfile } from './supabaseAdmin.ts';
import { dispatchGateWaNotification } from './waService.ts';

export const wakasekRouter = express.Router();

function parseCsvLines(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

async function extractRowsFromFile(
  buffer: Buffer,
  fileName?: string
): Promise<Record<string, string>[]> {
  const isZipXlsx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const isCsv = fileName?.toLowerCase().endsWith('.csv') || !isZipXlsx;

  if (isCsv) {
    const table = parseCsvLines(buffer.toString('utf-8'));
    if (table.length < 2) return [];
    const headers = table[0].map((h) => h.trim());
    return table.slice(1).map((cells) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = (cells[i] ?? '').trim();
      });
      return obj;
    });
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]
  );
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  const rows: Record<string, string>[] = [];
  let headers: string[] = [];

  worksheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    const values = excelRow.values as unknown[];
    const cells = values.slice(1).map((cell) => {
      if (cell == null) return '';
      if (typeof cell === 'object' && 'text' in cell) {
        return String((cell as { text?: unknown }).text ?? '').trim();
      }
      return String(cell).trim();
    });

    if (rowNumber === 1) {
      headers = cells;
      return;
    }

    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) {
        obj[h] = cells[i] ?? '';
      }
    });
    rows.push(obj);
  });

  return rows;
}

// ============================================================================
// KELOLA KELAS
// ============================================================================
wakasekRouter.get('/classes', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Akun Wakasek belum terhubung ke sekolah.' });
    return;
  }

  const [{ data: classes, error: classErr }, { data: students }] = await Promise.all([
    auth.supabaseAdmin
      .from('classes')
      .select('id, school_id, nama, tingkat, aktif, created_at')
      .eq('school_id', schoolId)
      .order('nama', { ascending: true }),
    auth.supabaseAdmin
      .from('students')
      .select('class_id')
      .eq('school_id', schoolId)
      .eq('aktif', true),
  ]);

  if (classErr) {
    res.status(500).json({ error: `Gagal memuat daftar kelas: ${classErr.message}` });
    return;
  }

  const counts = new Map<string, number>();
  for (const s of students || []) {
    if (s.class_id) {
      counts.set(s.class_id, (counts.get(s.class_id) || 0) + 1);
    }
  }

  res.json({
    classes: (classes || []).map((c) => ({
      ...c,
      student_count: counts.get(c.id) || 0,
    })),
  });
});

wakasekRouter.post('/classes', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as { nama?: string; tingkat?: string };
  const nama = body.nama?.trim() || '';
  const tingkat = body.tingkat?.trim() || '';
  if (!nama) {
    res.status(400).json({ error: 'Nama kelas wajib diisi.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('classes')
    .insert({ school_id: schoolId, nama, tingkat, aktif: true })
    .select('id, school_id, nama, tingkat, aktif, created_at')
    .single();

  if (error) {
    res.status(400).json({
      error: error.message.includes('duplicate')
        ? `Kelas "${nama}" sudah ada.`
        : `Gagal menambah kelas: ${error.message}`,
    });
    return;
  }

  res.status(201).json({ classItem: { ...data, student_count: 0 } });
});

wakasekRouter.delete('/classes/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  const classId = req.params.id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const { error } = await auth.supabaseAdmin
    .from('classes')
    .delete()
    .eq('id', classId)
    .eq('school_id', schoolId);

  if (error) {
    res.status(400).json({ error: `Gagal menghapus kelas: ${error.message}` });
    return;
  }

  res.json({ ok: true });
});

// ============================================================================
// KELOLA SISWA & IMPORT EXCEL / CSV
// ============================================================================
wakasekRouter.get('/students', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('students')
    .select('id, school_id, class_id, nis, nama, nama_ortu, wa_ortu, aktif, created_at, classes(nama)')
    .eq('school_id', schoolId)
    .order('nama', { ascending: true });

  if (error) {
    res.status(500).json({ error: `Gagal memuat data siswa: ${error.message}` });
    return;
  }

  const students = (data || []).map((row) => {
    const rawClass = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    return {
      id: row.id,
      school_id: row.school_id,
      class_id: row.class_id,
      nis: row.nis,
      nama: row.nama,
      nama_ortu: row.nama_ortu,
      wa_ortu: row.wa_ortu,
      aktif: row.aktif,
      created_at: row.created_at,
      class_name: rawClass?.nama || null,
    };
  });

  res.json({ students });
});

wakasekRouter.post('/students', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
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
    nis?: string;
    nama?: string;
    class_id?: string | null;
    nama_ortu?: string;
    wa_ortu?: string;
  };

  const nis = String(body.nis ?? '').trim();
  const nama = body.nama?.trim() || '';
  const namaOrtu = body.nama_ortu?.trim() || '';
  const waOrtu = normalizeWaPhoneNumber(body.wa_ortu || '');
  const classId = body.class_id?.trim() || null;

  if (!nis || !nama || !namaOrtu || !waOrtu) {
    res.status(400).json({
      error: 'NIS, nama siswa, nama orang tua, dan nomor WA orang tua wajib diisi.',
    });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('students')
    .insert({
      school_id: schoolId,
      class_id: classId,
      nis,
      nama,
      nama_ortu: namaOrtu,
      wa_ortu: waOrtu,
      aktif: true,
    })
    .select('id, school_id, class_id, nis, nama, nama_ortu, wa_ortu, aktif, created_at, classes(nama)')
    .single();

  if (error || !data) {
    res.status(400).json({
      error: error?.message.includes('duplicate')
        ? `NIS ${nis} sudah terdaftar di sekolah ini.`
        : `Gagal menambah siswa: ${error?.message || 'Error tidak diketahui'}`,
    });
    return;
  }

  const rawClass = Array.isArray(data.classes) ? data.classes[0] : data.classes;
  res.status(201).json({
    student: {
      ...data,
      class_name: rawClass?.nama || null,
    },
  });
});

wakasekRouter.patch('/students/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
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
    nis?: string;
    nama?: string;
    class_id?: string | null;
    nama_ortu?: string;
    wa_ortu?: string;
    aktif?: boolean;
  };

  const nis = String(body.nis ?? '').trim();
  const nama = body.nama?.trim() || '';
  const namaOrtu = body.nama_ortu?.trim() || '';
  const waOrtu = normalizeWaPhoneNumber(body.wa_ortu || '');
  const classId = body.class_id?.trim() || null;

  if (!nis || !nama || !namaOrtu || !waOrtu) {
    res.status(400).json({
      error: 'NIS, nama siswa, nama orang tua, dan nomor WA orang tua wajib diisi.',
    });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('students')
    .update({
      nis,
      nama,
      class_id: classId,
      nama_ortu: namaOrtu,
      wa_ortu: waOrtu,
      ...(typeof body.aktif === 'boolean' ? { aktif: body.aktif } : {}),
    })
    .eq('id', req.params.id)
    .eq('school_id', schoolId)
    .select('id, school_id, class_id, nis, nama, nama_ortu, wa_ortu, aktif, created_at, classes(nama)')
    .maybeSingle();

  if (error || !data) {
    res.status(400).json({
      error: error?.message.includes('duplicate')
        ? `NIS ${nis} sudah digunakan siswa lain.`
        : `Gagal memperbarui data siswa: ${error?.message || 'Siswa tidak ditemukan'}`,
    });
    return;
  }

  const rawClass = Array.isArray(data.classes) ? data.classes[0] : data.classes;
  res.json({
    student: {
      ...data,
      class_name: rawClass?.nama || null,
    },
  });
});

wakasekRouter.delete('/students/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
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
    .from('students')
    .delete()
    .eq('id', req.params.id)
    .eq('school_id', schoolId);

  if (error) {
    res.status(400).json({ error: `Gagal menghapus siswa: ${error.message}` });
    return;
  }

  res.json({ ok: true });
});

wakasekRouter.post('/students/import', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as { file_name?: string; file_base64?: string };
  if (!body.file_base64) {
    res.status(400).json({ error: 'File Excel atau CSV wajib diunggah.' });
    return;
  }

  try {
    const buffer = Buffer.from(body.file_base64, 'base64');
    const rawRows = await extractRowsFromFile(buffer, body.file_name);
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'File kosong atau tidak memiliki data siswa.' });
      return;
    }

    const { data: existingClasses } = await auth.supabaseAdmin
      .from('classes')
      .select('id, nama')
      .eq('school_id', schoolId);

    const classMap = new Map<string, string>();
    for (const c of existingClasses || []) {
      classMap.set(c.nama.trim().toLowerCase(), c.id);
    }

    let createdCount = 0;
    let failedCount = 0;
    const results: Array<{
      row: number;
      nis: string;
      nama: string;
      status: 'berhasil' | 'gagal';
      message: string;
    }> = [];

    for (let idx = 0; idx < rawRows.length; idx += 1) {
      const rowObj = rawRows[idx];
      const map = new Map<string, string>();
      for (const [k, v] of Object.entries(rowObj)) {
        map.set(k.trim().toLowerCase(), String(v ?? '').trim());
      }

      const nis = map.get('nis') || '';
      const nama = map.get('nama') || map.get('nama siswa') || '';
      const kelas = map.get('kelas') || '';
      const namaOrtu =
        map.get('nama_ortu') ||
        map.get('nama ortu') ||
        map.get('nama orang tua') ||
        '';
      const rawWa =
        map.get('wa_ortu') ||
        map.get('wa ortu') ||
        map.get('no wa') ||
        map.get('nomor wa') ||
        '';
      const waOrtu = normalizeWaPhoneNumber(rawWa);

      try {
        if (!nis || !nama || !namaOrtu || !waOrtu) {
          throw new Error('Kolom NIS, nama, nama_ortu, dan wa_ortu wajib terisi.');
        }

        let classId: string | null = null;
        if (kelas) {
          const existingClassId = classMap.get(kelas.toLowerCase());
          if (existingClassId) {
            classId = existingClassId;
          } else {
            const { data: createdClass, error: createClassErr } =
              await auth.supabaseAdmin
                .from('classes')
                .insert({
                  school_id: schoolId,
                  nama: kelas,
                  tingkat: kelas.split(' ')[0] || '',
                  aktif: true,
                })
                .select('id, nama')
                .single();

            if (!createClassErr && createdClass) {
              classId = createdClass.id;
              classMap.set(kelas.toLowerCase(), createdClass.id);
            }
          }
        }

        const { error: insertErr } = await auth.supabaseAdmin
          .from('students')
          .insert({
            school_id: schoolId,
            class_id: classId,
            nis,
            nama,
            nama_ortu: namaOrtu,
            wa_ortu: waOrtu,
            aktif: true,
          });

        if (insertErr) {
          throw new Error(
            insertErr.message.includes('duplicate')
              ? `NIS ${nis} sudah terdaftar.`
              : insertErr.message
          );
        }

        createdCount += 1;
        results.push({
          row: idx + 2,
          nis,
          nama,
          status: 'berhasil',
          message: `Tersimpan (WA: ${waOrtu})`,
        });
      } catch (err) {
        failedCount += 1;
        results.push({
          row: idx + 2,
          nis,
          nama,
          status: 'gagal',
          message: err instanceof Error ? err.message : 'Gagal menyimpan baris',
        });
      }
    }

    res.json({ createdCount, failedCount, results });
  } catch (err) {
    res.status(400).json({
      error: `Gagal membaca file: ${
        err instanceof Error ? err.message : 'Format tidak didukung'
      }`,
    });
  }
});

// ============================================================================
// SCAN GERBANG: DATANG & PULANG + NOTIFIKASI WA
// ============================================================================
wakasekRouter.post('/gate/scan', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const body = req.body as { nis?: string; mode?: 'DATANG' | 'PULANG' };
  const nis = String(body.nis ?? '').trim();
  const mode = body.mode === 'PULANG' ? 'PULANG' : body.mode === 'DATANG' ? 'DATANG' : null;

  if (!nis) {
    res.status(400).json({ error: 'Barcode / NIS tidak boleh kosong.' });
    return;
  }
  if (!mode) {
    res.status(400).json({ error: 'Mode scan harus DATANG atau PULANG.' });
    return;
  }

  const { supabaseAdmin, profile } = auth;

  const [{ data: school, error: schoolErr }, { data: student, error: studentErr }] =
    await Promise.all([
      supabaseAdmin
        .from('schools')
        .select('id, nama, zona_waktu, batas_jam_terlambat, aktif')
        .eq('id', schoolId)
        .maybeSingle(),
      supabaseAdmin
        .from('students')
        .select('id, nis, nama, nama_ortu, wa_ortu, aktif, classes(nama)')
        .eq('school_id', schoolId)
        .eq('nis', nis)
        .maybeSingle(),
    ]);

  if (schoolErr || !school || !school.aktif) {
    res.status(400).json({ error: 'Data sekolah tidak ditemukan atau nonaktif.' });
    return;
  }

  if (studentErr || !student || !student.aktif) {
    res.status(404).json({
      error: `Siswa dengan NIS "${nis}" tidak ditemukan atau sedang nonaktif.`,
    });
    return;
  }

  const rawClass = Array.isArray(student.classes)
    ? student.classes[0]
    : student.classes;
  const className = rawClass?.nama || '-';
  const zonaWaktu = (school.zona_waktu || 'WIB') as SchoolTimezone;
  const nowServer = new Date();
  const localNow = getSchoolNow(zonaWaktu, nowServer);

  const { data: existingGate, error: existingErr } = await supabaseAdmin
    .from('gate_attendance')
    .select('id, jam_datang, terlambat, jam_pulang')
    .eq('student_id', student.id)
    .eq('tanggal', localNow.dateIso)
    .maybeSingle();

  if (existingErr) {
    res.status(500).json({ error: `Gagal memeriksa absen harian: ${existingErr.message}` });
    return;
  }

  const studentSummary = {
    id: student.id,
    nis: student.nis,
    nama: student.nama,
    class_name: className,
    nama_ortu: student.nama_ortu,
    wa_ortu: student.wa_ortu,
  };

  if (mode === 'DATANG') {
    if (existingGate?.jam_datang) {
      const jamPrev = formatIsoInSchoolTz(existingGate.jam_datang, zonaWaktu) || '-';
      res.status(409).json({
        error: `${student.nama} (${className}) sudah tercatat DATANG hari ini pukul ${jamPrev}.`,
        duplicate: true,
        student: studentSummary,
      });
      return;
    }

    const terlambat = isTimeAfterThreshold(
      localNow.timeHms,
      school.batas_jam_terlambat
    );
    const statusLabel: 'DATANG' | 'TERLAMBAT' = terlambat ? 'TERLAMBAT' : 'DATANG';

    let gateId: string | null = existingGate?.id || null;
    if (existingGate) {
      const { error: updErr } = await supabaseAdmin
        .from('gate_attendance')
        .update({
          jam_datang: nowServer.toISOString(),
          terlambat,
          recorded_by: profile.id,
        })
        .eq('id', existingGate.id);

      if (updErr) {
        res.status(500).json({ error: `Gagal mencatat kedatangan: ${updErr.message}` });
        return;
      }
    } else {
      const { data: insertedGate, error: insErr } = await supabaseAdmin
        .from('gate_attendance')
        .insert({
          school_id: schoolId,
          student_id: student.id,
          tanggal: localNow.dateIso,
          jam_datang: nowServer.toISOString(),
          terlambat,
          recorded_by: profile.id,
        })
        .select('id')
        .single();

      if (insErr) {
        res.status(500).json({ error: `Gagal menyimpan absen datang: ${insErr.message}` });
        return;
      }
      gateId = insertedGate.id;
    }

    let waResult: {
      skipped: boolean;
      skipReason?: string;
      error?: string;
      log?: unknown;
      waMeUrl?: string;
    };

    try {
      waResult = await dispatchGateWaNotification(supabaseAdmin, {
        schoolId,
        studentId: student.id,
        gateAttendanceId: gateId,
        targetWa: student.wa_ortu,
        messageInput: {
          namaOrtu: student.nama_ortu,
          namaSiswa: student.nama,
          kelas: className,
          tipe: statusLabel,
          jam: localNow.timeHm,
          tanggal: localNow.dateDisplay,
          namaSekolah: school.nama,
        },
      });
    } catch (waErr) {
      waResult = {
        skipped: false,
        error:
          waErr instanceof Error
            ? waErr.message
            : 'Gagal memproses notifikasi WhatsApp.',
      };
    }

    res.json({
      status: statusLabel,
      jam: localNow.timeHm,
      tanggal: localNow.dateDisplay,
      student: studentSummary,
      waResult,
    });
    return;
  }

  // mode === 'PULANG'
  if (existingGate?.jam_pulang) {
    const jamPrev = formatIsoInSchoolTz(existingGate.jam_pulang, zonaWaktu) || '-';
    res.status(409).json({
      error: `${student.nama} (${className}) sudah tercatat PULANG hari ini pukul ${jamPrev}.`,
      duplicate: true,
      student: studentSummary,
    });
    return;
  }

  let gateId: string | null = existingGate?.id || null;
  if (existingGate) {
    const { error: updErr } = await supabaseAdmin
      .from('gate_attendance')
      .update({
        jam_pulang: nowServer.toISOString(),
        recorded_by: profile.id,
      })
      .eq('id', existingGate.id);

    if (updErr) {
      res.status(500).json({ error: `Gagal mencatat kepulangan: ${updErr.message}` });
      return;
    }
  } else {
    const { data: insertedGate, error: insErr } = await supabaseAdmin
      .from('gate_attendance')
      .insert({
        school_id: schoolId,
        student_id: student.id,
        tanggal: localNow.dateIso,
        jam_pulang: nowServer.toISOString(),
        recorded_by: profile.id,
      })
      .select('id')
      .single();

    if (insErr) {
      res.status(500).json({ error: `Gagal menyimpan absen pulang: ${insErr.message}` });
      return;
    }
    gateId = insertedGate.id;
  }

  let waResult: {
    skipped: boolean;
    skipReason?: string;
    error?: string;
    log?: unknown;
    waMeUrl?: string;
  };

  try {
    waResult = await dispatchGateWaNotification(supabaseAdmin, {
      schoolId,
      studentId: student.id,
      gateAttendanceId: gateId,
      targetWa: student.wa_ortu,
      messageInput: {
        namaOrtu: student.nama_ortu,
        namaSiswa: student.nama,
        kelas: className,
        tipe: 'PULANG',
        jam: localNow.timeHm,
        tanggal: localNow.dateDisplay,
        namaSekolah: school.nama,
      },
    });
  } catch (waErr) {
    waResult = {
      skipped: false,
      error:
        waErr instanceof Error
          ? waErr.message
          : 'Gagal memproses notifikasi WhatsApp.',
    };
  }

  res.json({
    status: 'PULANG',
    jam: localNow.timeHm,
    tanggal: localNow.dateDisplay,
    student: studentSummary,
    waResult,
  });
});

// ============================================================================
// REKAP HARIAN & BULANAN + EKSPOR EXCEL
// ============================================================================
async function buildRecapData(
  supabaseAdmin: NonNullable<ReturnType<typeof import('./supabaseAdmin.ts').getSupabaseAdmin>>,
  schoolId: string,
  params: {
    type: 'daily' | 'monthly';
    date?: string;
    month?: string;
    classId?: string;
  }
) {
  const { data: school, error: schoolErr } = await supabaseAdmin
    .from('schools')
    .select('id, nama, zona_waktu')
    .eq('id', schoolId)
    .single();

  if (schoolErr || !school) {
    throw new Error('Data sekolah tidak ditemukan.');
  }

  const zona = (school.zona_waktu || 'WIB') as SchoolTimezone;
  const nowLocal = getSchoolNow(zona);
  const targetDate = params.date?.trim() || nowLocal.dateIso;
  const targetMonth = params.month?.trim() || nowLocal.monthIso;

  let studentQuery = supabaseAdmin
    .from('students')
    .select('id, nis, nama, class_id, classes(nama)')
    .eq('school_id', schoolId)
    .eq('aktif', true)
    .order('nama', { ascending: true });

  if (params.classId?.trim()) {
    studentQuery = studentQuery.eq('class_id', params.classId.trim());
  }

  const { data: students, error: studentErr } = await studentQuery;
  if (studentErr) {
    throw new Error(`Gagal memuat data siswa: ${studentErr.message}`);
  }

  if (params.type === 'daily') {
    const { data: gateRows, error: gateErr } = await supabaseAdmin
      .from('gate_attendance')
      .select('student_id, jam_datang, terlambat, jam_pulang')
      .eq('school_id', schoolId)
      .eq('tanggal', targetDate);

    if (gateErr) {
      throw new Error(`Gagal memuat absensi harian: ${gateErr.message}`);
    }

    const gateMap = new Map<
      string,
      { jam_datang: string | null; terlambat: boolean; jam_pulang: string | null }
    >();
    for (const g of gateRows || []) {
      gateMap.set(g.student_id, g);
    }

    const rows: DailyRecapRow[] = (students || []).map((s) => {
      const rawClass = Array.isArray(s.classes) ? s.classes[0] : s.classes;
      const g = gateMap.get(s.id);
      const jamDatang = formatIsoInSchoolTz(g?.jam_datang, zona);
      const jamPulang = formatIsoInSchoolTz(g?.jam_pulang, zona);
      const status: DailyRecapRow['status_kehadiran'] = !jamDatang
        ? 'BELUM DATANG'
        : g?.terlambat
          ? 'TERLAMBAT'
          : 'TEPAT WAKTU';

      return {
        student_id: s.id,
        nis: s.nis,
        nama: s.nama,
        class_id: s.class_id,
        class_name: rawClass?.nama || '-',
        jam_datang: jamDatang,
        terlambat: Boolean(g?.terlambat),
        jam_pulang: jamPulang,
        status_kehadiran: status,
      };
    });

    const summary = {
      totalSiswa: rows.length,
      tepatWaktu: rows.filter((r) => r.status_kehadiran === 'TEPAT WAKTU').length,
      terlambat: rows.filter((r) => r.status_kehadiran === 'TERLAMBAT').length,
      pulang: rows.filter((r) => Boolean(r.jam_pulang)).length,
      belumDatang: rows.filter((r) => r.status_kehadiran === 'BELUM DATANG').length,
    };

    return {
      schoolName: school.nama,
      zonaWaktu: zona,
      periodLabel: targetDate,
      dailyRows: rows,
      monthlyRows: [] as MonthlyRecapRow[],
      summary,
    };
  }

  // Monthly recap
  const [yearStr, monthStr] = targetMonth.split('-');
  const yearNum = Number(yearStr) || Number(nowLocal.monthIso.slice(0, 4));
  const monthNum = Number(monthStr) || Number(nowLocal.monthIso.slice(5, 7));
  const startDate = `${String(yearNum).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const endDate = `${String(yearNum).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const { data: gateRows, error: gateErr } = await supabaseAdmin
    .from('gate_attendance')
    .select('student_id, jam_datang, terlambat, jam_pulang')
    .eq('school_id', schoolId)
    .gte('tanggal', startDate)
    .lte('tanggal', endDate);

  if (gateErr) {
    throw new Error(`Gagal memuat absensi bulanan: ${gateErr.message}`);
  }

  const aggMap = new Map<
    string,
    { total_hadir: number; tepat_waktu: number; terlambat: number; total_pulang: number }
  >();

  for (const g of gateRows || []) {
    const cur = aggMap.get(g.student_id) || {
      total_hadir: 0,
      tepat_waktu: 0,
      terlambat: 0,
      total_pulang: 0,
    };
    if (g.jam_datang) {
      cur.total_hadir += 1;
      if (g.terlambat) {
        cur.terlambat += 1;
      } else {
        cur.tepat_waktu += 1;
      }
    }
    if (g.jam_pulang) {
      cur.total_pulang += 1;
    }
    aggMap.set(g.student_id, cur);
  }

  const monthlyRows: MonthlyRecapRow[] = (students || []).map((s) => {
    const rawClass = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    const stats = aggMap.get(s.id) || {
      total_hadir: 0,
      tepat_waktu: 0,
      terlambat: 0,
      total_pulang: 0,
    };
    return {
      student_id: s.id,
      nis: s.nis,
      nama: s.nama,
      class_id: s.class_id,
      class_name: rawClass?.nama || '-',
      ...stats,
    };
  });

  const summary = {
    totalSiswa: monthlyRows.length,
    tepatWaktu: monthlyRows.reduce((acc, r) => acc + r.tepat_waktu, 0),
    terlambat: monthlyRows.reduce((acc, r) => acc + r.terlambat, 0),
    pulang: monthlyRows.reduce((acc, r) => acc + r.total_pulang, 0),
    belumDatang: monthlyRows.reduce((acc, r) => acc + r.total_hadir, 0),
  };

  return {
    schoolName: school.nama,
    zonaWaktu: zona,
    periodLabel: `${String(yearNum).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}`,
    dailyRows: [] as DailyRecapRow[],
    monthlyRows,
    summary,
  };
}

wakasekRouter.get('/attendance/recap', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const type = req.query.type === 'monthly' ? 'monthly' : 'daily';
  try {
    const recap = await buildRecapData(auth.supabaseAdmin, schoolId, {
      type,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      month: typeof req.query.month === 'string' ? req.query.month : undefined,
      classId: typeof req.query.classId === 'string' ? req.query.classId : undefined,
    });
    res.json(recap);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal memuat rekap absensi.',
    });
  }
});

wakasekRouter.get('/attendance/export', async (req, res) => {
  const auth = await requireActiveProfile(req, ['wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = auth.profile.school_id;
  if (!schoolId) {
    res.status(400).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const type = req.query.type === 'monthly' ? 'monthly' : 'daily';
  try {
    const recap = await buildRecapData(auth.supabaseAdmin, schoolId, {
      type,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      month: typeof req.query.month === 'string' ? req.query.month : undefined,
      classId: typeof req.query.classId === 'string' ? req.query.classId : undefined,
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(
      type === 'daily' ? 'Rekap Harian' : 'Rekap Bulanan'
    );

    sheet.addRow([`Rekap Absensi Gerbang - ${recap.schoolName}`]);
    sheet.addRow([`Periode: ${recap.periodLabel} (${recap.zonaWaktu})`]);
    sheet.addRow([]);

    if (type === 'daily') {
      sheet.addRow([
        'No',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'Jam Datang',
        'Status Datang',
        'Jam Pulang',
      ]);
      recap.dailyRows.forEach((r, idx) => {
        sheet.addRow([
          idx + 1,
          r.nis,
          r.nama,
          r.class_name,
          r.jam_datang || '-',
          r.status_kehadiran,
          r.jam_pulang || '-',
        ]);
      });
    } else {
      sheet.addRow([
        'No',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'Total Hadir',
        'Tepat Waktu',
        'Terlambat',
        'Total Pulang',
      ]);
      recap.monthlyRows.forEach((r, idx) => {
        sheet.addRow([
          idx + 1,
          r.nis,
          r.nama,
          r.class_name,
          r.total_hadir,
          r.tepat_waktu,
          r.terlambat,
          r.total_pulang,
        ]);
      });
    }

    sheet.columns.forEach((col) => {
      col.width = 18;
    });
    if (sheet.columns[0]) sheet.columns[0].width = 6;
    if (sheet.columns[2]) sheet.columns[2].width = 28;

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `rekap-absensi-${type}-${recap.periodLabel}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mengekspor Excel.',
    });
  }
});
