import express from 'express';
import ExcelJS from 'exceljs';
import {
  computeInitialPassword,
  nipToInternalEmail,
  type SchoolTimezone,
  type UserRole,
  type WaMode,
} from '../types/app.ts';
import { requireActiveProfile } from './supabaseAdmin.ts';

export const developerRouter = express.Router();

const VALID_TIMEZONES: SchoolTimezone[] = ['WIB', 'WITA', 'WIT'];
const VALID_WA_MODES: WaMode[] = ['MANUAL', 'OTOMATIS'];
const VALID_MANAGED_ROLES: Extract<UserRole, 'kepsek' | 'wakasek' | 'guru'>[] = [
  'kepsek',
  'wakasek',
  'guru',
];

function normalizeTimeString(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  return fallback;
}

// Daftar semua sekolah + status ketersediaan token Fonnte (tanpa mengirim token)
developerRouter.get('/schools', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { supabaseAdmin } = auth;
  const { data: schools, error: schoolsErr } = await supabaseAdmin
    .from('schools')
    .select(
      'id, nama, npsn, alamat, zona_waktu, batas_jam_terlambat, jam_pulang, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang, aktif, created_at'
    )
    .order('created_at', { ascending: false });

  if (schoolsErr) {
    res.status(500).json({ error: `Gagal memuat daftar sekolah: ${schoolsErr.message}` });
    return;
  }

  const { data: secretRows, error: secretErr } = await supabaseAdmin
    .from('school_secrets')
    .select('school_id, fonnte_token');

  if (secretErr) {
    res.status(500).json({ error: `Gagal memeriksa status token sekolah: ${secretErr.message}` });
    return;
  }

  const tokenPresence = new Set(
    (secretRows || [])
      .filter((r) => typeof r.fonnte_token === 'string' && r.fonnte_token.trim().length > 0)
      .map((r) => r.school_id)
  );

  const result = (schools || []).map((s) => ({
    ...s,
    has_fonnte_token: tokenPresence.has(s.id),
  }));

  res.json({ schools: result });
});

// Tambah sekolah baru + token Fonnte opsional (disimpan di school_secrets)
developerRouter.post('/schools', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const body = req.body as {
    nama?: string;
    npsn?: string;
    alamat?: string;
    zona_waktu?: SchoolTimezone;
    batas_jam_terlambat?: string;
    jam_pulang?: string;
    wa_mode?: WaMode;
    wa_notif_datang?: boolean;
    wa_notif_terlambat?: boolean;
    wa_notif_pulang?: boolean;
    fonnte_token?: string;
  };

  const nama = body.nama?.trim() || '';
  const npsn = body.npsn?.trim() || '';
  const alamat = body.alamat?.trim() || '';
  const zonaWaktu = body.zona_waktu && VALID_TIMEZONES.includes(body.zona_waktu)
    ? body.zona_waktu
    : 'WIB';
  const waMode = body.wa_mode && VALID_WA_MODES.includes(body.wa_mode)
    ? body.wa_mode
    : 'MANUAL';

  if (!nama || !npsn) {
    res.status(400).json({ error: 'Nama sekolah dan NPSN wajib diisi.' });
    return;
  }

  const { supabaseAdmin } = auth;
  const { data: created, error: createErr } = await supabaseAdmin
    .from('schools')
    .insert({
      nama,
      npsn,
      alamat,
      zona_waktu: zonaWaktu,
      batas_jam_terlambat: normalizeTimeString(body.batas_jam_terlambat, '07:15:00'),
      jam_pulang: normalizeTimeString(body.jam_pulang, '14:00:00'),
      wa_mode: waMode,
      wa_notif_datang: body.wa_notif_datang ?? true,
      wa_notif_terlambat: body.wa_notif_terlambat ?? true,
      wa_notif_pulang: body.wa_notif_pulang ?? true,
      aktif: true,
    })
    .select(
      'id, nama, npsn, alamat, zona_waktu, batas_jam_terlambat, jam_pulang, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang, aktif, created_at'
    )
    .single();

  if (createErr || !created) {
    res.status(400).json({
      error: createErr?.message.includes('duplicate')
        ? `NPSN ${npsn} sudah terdaftar.`
        : `Gagal menambah sekolah: ${createErr?.message || 'Error tidak diketahui'}`,
    });
    return;
  }

  const token = body.fonnte_token?.trim() || '';
  if (token) {
    const { error: secretErr } = await supabaseAdmin
      .from('school_secrets')
      .upsert(
        { school_id: created.id, fonnte_token: token },
        { onConflict: 'school_id' }
      );

    if (secretErr) {
      res.status(500).json({
        error: `Sekolah dibuat tetapi gagal menyimpan token Fonnte: ${secretErr.message}`,
      });
      return;
    }
  }

  res.status(201).json({
    school: {
      ...created,
      has_fonnte_token: token.length > 0,
    },
  });
});

// Ubah sekolah + mode WA + token Fonnte (tidak pernah mengirim ulang pesan lama)
developerRouter.patch('/schools/:id', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = req.params.id;
  const body = req.body as {
    nama?: string;
    npsn?: string;
    alamat?: string;
    zona_waktu?: SchoolTimezone;
    batas_jam_terlambat?: string;
    jam_pulang?: string;
    wa_mode?: WaMode;
    wa_notif_datang?: boolean;
    wa_notif_terlambat?: boolean;
    wa_notif_pulang?: boolean;
    fonnte_token?: string;
    clear_fonnte_token?: boolean;
  };

  const nama = body.nama?.trim();
  const npsn = body.npsn?.trim();
  if (!nama || !npsn) {
    res.status(400).json({ error: 'Nama sekolah dan NPSN wajib diisi.' });
    return;
  }

  const zonaWaktu =
    body.zona_waktu && VALID_TIMEZONES.includes(body.zona_waktu)
      ? body.zona_waktu
      : 'WIB';
  const waMode =
    body.wa_mode && VALID_WA_MODES.includes(body.wa_mode)
      ? body.wa_mode
      : 'MANUAL';

  const { supabaseAdmin } = auth;
  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('schools')
    .update({
      nama,
      npsn,
      alamat: body.alamat?.trim() ?? '',
      zona_waktu: zonaWaktu,
      batas_jam_terlambat: normalizeTimeString(body.batas_jam_terlambat, '07:15:00'),
      jam_pulang: normalizeTimeString(body.jam_pulang, '14:00:00'),
      wa_mode: waMode,
      wa_notif_datang: body.wa_notif_datang ?? true,
      wa_notif_terlambat: body.wa_notif_terlambat ?? true,
      wa_notif_pulang: body.wa_notif_pulang ?? true,
    })
    .eq('id', schoolId)
    .select(
      'id, nama, npsn, alamat, zona_waktu, batas_jam_terlambat, jam_pulang, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang, aktif, created_at'
    )
    .maybeSingle();

  if (updateErr || !updated) {
    res.status(400).json({
      error: updateErr?.message.includes('duplicate')
        ? `NPSN ${npsn} sudah dipakai sekolah lain.`
        : `Gagal mengubah sekolah: ${updateErr?.message || 'Sekolah tidak ditemukan'}`,
    });
    return;
  }

  if (body.clear_fonnte_token) {
    await supabaseAdmin
      .from('school_secrets')
      .upsert(
        { school_id: schoolId, fonnte_token: null },
        { onConflict: 'school_id' }
      );
  } else if (typeof body.fonnte_token === 'string' && body.fonnte_token.trim().length > 0) {
    const { error: secretErr } = await supabaseAdmin
      .from('school_secrets')
      .upsert(
        { school_id: schoolId, fonnte_token: body.fonnte_token.trim() },
        { onConflict: 'school_id' }
      );

    if (secretErr) {
      res.status(500).json({
        error: `Gagal menyimpan token Fonnte sekolah: ${secretErr.message}`,
      });
      return;
    }
  }

  const { data: secretCheck } = await supabaseAdmin
    .from('school_secrets')
    .select('fonnte_token')
    .eq('school_id', schoolId)
    .maybeSingle();

  res.json({
    school: {
      ...updated,
      has_fonnte_token: Boolean(secretCheck?.fonnte_token?.trim()),
    },
  });
});

// Aktifkan / nonaktifkan sekolah
developerRouter.patch('/schools/:id/status', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { aktif } = req.body as { aktif?: boolean };
  if (typeof aktif !== 'boolean') {
    res.status(400).json({ error: 'Nilai status aktif harus boolean.' });
    return;
  }

  const { supabaseAdmin } = auth;
  const { data, error } = await supabaseAdmin
    .from('schools')
    .update({ aktif })
    .eq('id', req.params.id)
    .select('id, aktif')
    .maybeSingle();

  if (error || !data) {
    res.status(400).json({ error: error?.message || 'Sekolah tidak ditemukan.' });
    return;
  }

  res.json({ school: data });
});

// Daftar semua akun (kepsek, wakasek, guru) per sekolah atau seluruh sekolah
developerRouter.get('/users', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolIdFilter =
    typeof req.query.schoolId === 'string' && req.query.schoolId.trim()
      ? req.query.schoolId.trim()
      : null;

  const { supabaseAdmin } = auth;
  let query = supabaseAdmin
    .from('profiles')
    .select(
      'id, school_id, nip, nama, role, mapel, aktif, wajib_ganti_sandi, created_at, schools(id, nama, npsn)'
    )
    .neq('role', 'developer')
    .order('created_at', { ascending: false });

  if (schoolIdFilter) {
    query = query.eq('school_id', schoolIdFilter);
  }

  const { data, error } = await query;
  if (error) {
    res.status(500).json({ error: `Gagal memuat daftar akun: ${error.message}` });
    return;
  }

  res.json({ users: data || [] });
});

async function createSchoolAccount(
  supabaseAdmin: NonNullable<ReturnType<typeof import('./supabaseAdmin.ts').getSupabaseAdmin>>,
  input: {
    school_id: string;
    nip: string;
    nama: string;
    role: 'kepsek' | 'wakasek' | 'guru';
    mapel?: string | null;
    customPassword?: string;
  }
) {
  const nip = String(input.nip).trim();
  const nama = input.nama.trim();
  const mapel = input.mapel?.trim() || null;

  if (!nip || !nama || !input.school_id) {
    throw new Error('Sekolah, NIP, dan nama lengkap wajib diisi.');
  }

  if (nip.includes('@') || /\s/.test(nip)) {
    throw new Error('NIP tidak boleh mengandung spasi atau karakter @.');
  }

  // Aturan sandi awal:
  // Guru Mapel = nama guru persis seperti yang didaftarkan (+ "123" jika < 6 karakter).
  const initialPassword =
    input.role === 'guru'
      ? computeInitialPassword(nama)
      : input.customPassword && input.customPassword.trim().length >= 6
        ? input.customPassword.trim()
        : computeInitialPassword(nama);

  const { data: existingNip } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('nip', nip)
    .maybeSingle();

  if (existingNip) {
    throw new Error(`NIP ${nip} sudah terdaftar di sistem.`);
  }

  const internalEmail = nipToInternalEmail(nip);
  const { data: createdAuth, error: authErr } =
    await supabaseAdmin.auth.admin.createUser({
      email: internalEmail,
      password: initialPassword,
      email_confirm: true,
      user_metadata: {
        nip,
        role: input.role,
        nama,
        school_id: input.school_id,
      },
    });

  if (authErr || !createdAuth.user) {
    throw new Error(
      authErr?.message.includes('already')
        ? `Akun auth untuk NIP ${nip} sudah ada.`
        : `Gagal membuat akun Auth: ${authErr?.message || 'Error tidak diketahui'}`
    );
  }

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .insert({
      id: createdAuth.user.id,
      school_id: input.school_id,
      nip,
      nama,
      role: input.role,
      mapel: input.role === 'guru' ? mapel : null,
      aktif: true,
      wajib_ganti_sandi: true,
    })
    .select(
      'id, school_id, nip, nama, role, mapel, aktif, wajib_ganti_sandi, created_at, schools(id, nama, npsn)'
    )
    .single();

  if (profileErr || !profile) {
    await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
    throw new Error(`Gagal menyimpan profil: ${profileErr?.message || 'Error tidak diketahui'}`);
  }

  return { profile, initialPassword };
}

// Daftarkan 1 akun Kepala Sekolah / Wakasek Kesiswaan / Guru Mapel
developerRouter.post('/users', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const body = req.body as {
    school_id?: string;
    nip?: string;
    nama?: string;
    role?: UserRole;
    mapel?: string;
    initial_password?: string;
  };

  if (
    !body.role ||
    !VALID_MANAGED_ROLES.includes(
      body.role as Extract<UserRole, 'kepsek' | 'wakasek' | 'guru'>
    )
  ) {
    res.status(400).json({ error: 'Peran harus kepsek, wakasek, atau guru.' });
    return;
  }

  const managedRole = body.role as 'kepsek' | 'wakasek' | 'guru';
  if (managedRole === 'guru' && !body.mapel?.trim()) {
    res.status(400).json({ error: 'Mata pelajaran wajib diisi untuk Guru Mapel.' });
    return;
  }

  try {
    const result = await createSchoolAccount(auth.supabaseAdmin, {
      school_id: body.school_id?.trim() || '',
      nip: body.nip ?? '',
      nama: body.nama ?? '',
      role: managedRole,
      mapel: body.mapel ?? null,
      customPassword: body.initial_password,
    });

    res.status(201).json({
      user: result.profile,
      initialPassword: result.initialPassword,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal membuat akun pengguna.',
    });
  }
});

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

async function extractTeacherRowsFromUpload(
  buffer: Buffer,
  fileName?: string
): Promise<Record<string, string>[]> {
  const isZipXlsx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const isCsv =
    fileName?.toLowerCase().endsWith('.csv') || !isZipXlsx;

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

// Import Guru Mapel dari file Excel/CSV (base64 file) - kolom: NIP, nama, mapel
developerRouter.post('/users/import', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const body = req.body as {
    school_id?: string;
    file_name?: string;
    file_base64?: string;
  };

  const schoolId = body.school_id?.trim() || '';
  if (!schoolId || !body.file_base64) {
    res.status(400).json({ error: 'Sekolah dan file Excel/CSV wajib disediakan.' });
    return;
  }

  try {
    const buffer = Buffer.from(body.file_base64, 'base64');
    const rawRows = await extractTeacherRowsFromUpload(buffer, body.file_name);

    if (rawRows.length === 0) {
      res.status(400).json({ error: 'File kosong atau tidak memiliki baris data.' });
      return;
    }

    const results: Array<{
      row: number;
      nip: string;
      nama: string;
      mapel: string;
      status: 'berhasil' | 'gagal';
      message: string;
      initialPassword?: string;
    }> = [];

    let createdCount = 0;
    let failedCount = 0;

    for (let idx = 0; idx < rawRows.length; idx += 1) {
      const rowObj = rawRows[idx];
      const normalizedMap = new Map<string, string>();
      for (const [k, v] of Object.entries(rowObj)) {
        normalizedMap.set(k.trim().toLowerCase(), String(v ?? '').trim());
      }

      const nip = normalizedMap.get('nip') || '';
      const nama = normalizedMap.get('nama') || normalizedMap.get('nama guru') || '';
      const mapel = normalizedMap.get('mapel') || normalizedMap.get('mata pelajaran') || '';

      try {
        if (!nip || !nama || !mapel) {
          throw new Error('Kolom NIP, nama, dan mapel wajib terisi.');
        }

        const created = await createSchoolAccount(auth.supabaseAdmin, {
          school_id: schoolId,
          nip,
          nama,
          role: 'guru',
          mapel,
        });

        createdCount += 1;
        results.push({
          row: idx + 2,
          nip,
          nama,
          mapel,
          status: 'berhasil',
          message: 'Akun berhasil dibuat',
          initialPassword: created.initialPassword,
        });
      } catch (err) {
        failedCount += 1;
        results.push({
          row: idx + 2,
          nip,
          nama,
          mapel,
          status: 'gagal',
          message: err instanceof Error ? err.message : 'Gagal membuat akun',
        });
      }
    }

    res.json({
      createdCount,
      failedCount,
      results,
    });
  } catch (err) {
    res.status(400).json({
      error: `Gagal membaca file Excel/CSV: ${
        err instanceof Error ? err.message : 'Format file tidak valid'
      }`,
    });
  }
});

// Reset sandi pengguna (wajib ganti sandi saat login berikutnya)
developerRouter.post('/users/:id/reset-password', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const userId = req.params.id;
  const body = req.body as { new_password?: string };

  const { supabaseAdmin } = auth;
  const { data: targetProfile, error: fetchErr } = await supabaseAdmin
    .from('profiles')
    .select('id, nip, nama, role')
    .eq('id', userId)
    .maybeSingle();

  if (fetchErr || !targetProfile) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }

  if (targetProfile.role === 'developer') {
    res.status(403).json({ error: 'Sandi akun developer diubah melalui environment.' });
    return;
  }

  const resetPassword =
    body.new_password && body.new_password.trim().length >= 6
      ? body.new_password.trim()
      : computeInitialPassword(targetProfile.nama);

  const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    password: resetPassword,
  });

  if (authErr) {
    res.status(500).json({ error: `Gagal mereset sandi: ${authErr.message}` });
    return;
  }

  const { error: profileErr } = await supabaseAdmin
    .from('profiles')
    .update({ wajib_ganti_sandi: true })
    .eq('id', userId);

  if (profileErr) {
    res.status(500).json({ error: `Gagal menandai wajib ganti sandi: ${profileErr.message}` });
    return;
  }

  res.json({
    ok: true,
    resetPassword,
    nip: targetProfile.nip,
    nama: targetProfile.nama,
  });
});

// Aktifkan / nonaktifkan akun pengguna
developerRouter.patch('/users/:id/status', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const userId = req.params.id;
  const { aktif } = req.body as { aktif?: boolean };
  if (typeof aktif !== 'boolean') {
    res.status(400).json({ error: 'Nilai status aktif harus boolean.' });
    return;
  }

  if (userId === auth.profile.id) {
    res.status(400).json({ error: 'Tidak dapat menonaktifkan akun sendiri.' });
    return;
  }

  const { data, error } = await auth.supabaseAdmin
    .from('profiles')
    .update({ aktif })
    .eq('id', userId)
    .neq('role', 'developer')
    .select('id, aktif')
    .maybeSingle();

  if (error || !data) {
    res.status(400).json({ error: error?.message || 'Akun tidak ditemukan.' });
    return;
  }

  res.json({ user: data });
});
