import express from 'express';
import { type WaMode } from '../types/app.ts';
import { requireActiveProfile } from './supabaseAdmin.ts';
import { retrySingleWaLogViaFonnte } from './waService.ts';

export const waRouter = express.Router();

const VALID_WA_MODES: WaMode[] = ['MANUAL', 'OTOMATIS'];

function resolveTargetSchoolId(
  profile: { role: string; school_id: string | null },
  requestedSchoolId?: string | null
): string | null {
  if (profile.role === 'developer') {
    return requestedSchoolId?.trim() || null;
  }
  return profile.school_id;
}

// Ambil pengaturan WA sekolah (tanpa pernah mengirim token Fonnte ke frontend)
waRouter.get('/school/wa-settings', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer', 'wakasek', 'kepsek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = resolveTargetSchoolId(
    auth.profile,
    typeof req.query.schoolId === 'string' ? req.query.schoolId : null
  );

  if (!schoolId) {
    res.status(400).json({ error: 'ID sekolah belum ditentukan.' });
    return;
  }

  const { supabaseAdmin } = auth;
  const { data: school, error: schoolErr } = await supabaseAdmin
    .from('schools')
    .select(
      'id, nama, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang'
    )
    .eq('id', schoolId)
    .maybeSingle();

  if (schoolErr || !school) {
    res.status(404).json({ error: 'Sekolah tidak ditemukan.' });
    return;
  }

  const { data: secretRow } = await supabaseAdmin
    .from('school_secrets')
    .select('fonnte_token')
    .eq('school_id', schoolId)
    .maybeSingle();

  res.json({
    school_id: school.id,
    school_name: school.nama,
    wa_mode: school.wa_mode,
    wa_notif_datang: school.wa_notif_datang,
    wa_notif_terlambat: school.wa_notif_terlambat,
    wa_notif_pulang: school.wa_notif_pulang,
    has_fonnte_token: Boolean(secretRow?.fonnte_token?.trim()),
  });
});

// Ubah mode pengiriman WA (MANUAL / OTOMATIS) & jenis notifikasi sekolah
// Wakasek dan Developer boleh mengubah mode; pesan lama di wa_logs tidak dikirim ulang.
waRouter.patch('/school/wa-settings', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer', 'wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const body = req.body as {
    school_id?: string;
    wa_mode?: WaMode;
    wa_notif_datang?: boolean;
    wa_notif_terlambat?: boolean;
    wa_notif_pulang?: boolean;
  };

  const schoolId = resolveTargetSchoolId(auth.profile, body.school_id);
  if (!schoolId) {
    res.status(400).json({ error: 'ID sekolah tidak ditemukan.' });
    return;
  }

  if (!body.wa_mode || !VALID_WA_MODES.includes(body.wa_mode)) {
    res.status(400).json({ error: 'Mode WA harus MANUAL atau OTOMATIS.' });
    return;
  }

  const { supabaseAdmin } = auth;
  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('schools')
    .update({
      wa_mode: body.wa_mode,
      wa_notif_datang: Boolean(body.wa_notif_datang),
      wa_notif_terlambat: Boolean(body.wa_notif_terlambat),
      wa_notif_pulang: Boolean(body.wa_notif_pulang),
    })
    .eq('id', schoolId)
    .select(
      'id, nama, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang'
    )
    .maybeSingle();

  if (updateErr || !updated) {
    res.status(400).json({
      error: `Gagal menyimpan pengaturan WA: ${updateErr?.message || 'Sekolah tidak ditemukan'}`,
    });
    return;
  }

  const { data: secretRow } = await supabaseAdmin
    .from('school_secrets')
    .select('fonnte_token')
    .eq('school_id', schoolId)
    .maybeSingle();

  res.json({
    school_id: updated.id,
    school_name: updated.nama,
    wa_mode: updated.wa_mode,
    wa_notif_datang: updated.wa_notif_datang,
    wa_notif_terlambat: updated.wa_notif_terlambat,
    wa_notif_pulang: updated.wa_notif_pulang,
    has_fonnte_token: Boolean(secretRow?.fonnte_token?.trim()),
  });
});

// Daftar Antrean WA / Log WA sekolah
waRouter.get('/wa/logs', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer', 'wakasek', 'kepsek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const schoolId = resolveTargetSchoolId(
    auth.profile,
    typeof req.query.schoolId === 'string' ? req.query.schoolId : null
  );

  if (!schoolId) {
    res.status(400).json({ error: 'ID sekolah belum ditentukan.' });
    return;
  }

  const filter = req.query.filter === 'queue' ? 'queue' : 'all';

  let query = auth.supabaseAdmin
    .from('wa_logs')
    .select(
      'id, school_id, gate_attendance_id, student_id, tipe, mode, target_wa, pesan, status, response_detail, opened_at, opened_by, sent_at, created_at, students(nis, nama, nama_ortu, classes(nama))'
    )
    .eq('school_id', schoolId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (filter === 'queue') {
    query = query.in('status', ['antrean', 'gagal']);
  }

  const { data, error } = await query;
  if (error) {
    res.status(500).json({ error: `Gagal memuat antrean WA: ${error.message}` });
    return;
  }

  const logs = (data || []).map((row) => {
    const rawStudent = Array.isArray(row.students) ? row.students[0] : row.students;
    const rawClass = rawStudent?.classes
      ? Array.isArray(rawStudent.classes)
        ? rawStudent.classes[0]
        : rawStudent.classes
      : null;

    return {
      ...row,
      student: rawStudent
        ? {
            nis: rawStudent.nis,
            nama: rawStudent.nama,
            nama_ortu: rawStudent.nama_ortu,
            class_name: rawClass?.nama || null,
          }
        : undefined,
    };
  });

  res.json({ logs });
});

// Tandai pesan WA manual/cadangan sebagai "dibuka" setelah tombol wa.me diklik
waRouter.post('/wa/logs/:id/mark-opened', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer', 'wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const logId = req.params.id;
  const { supabaseAdmin, profile } = auth;

  let query = supabaseAdmin
    .from('wa_logs')
    .update({
      status: 'dibuka',
      opened_at: new Date().toISOString(),
      opened_by: profile.id,
    })
    .eq('id', logId);

  if (profile.role !== 'developer' && profile.school_id) {
    query = query.eq('school_id', profile.school_id);
  }

  const { data, error } = await query.select('*').maybeSingle();
  if (error || !data) {
    res.status(400).json({
      error: error?.message || 'Data antrean WA tidak ditemukan.',
    });
    return;
  }

  res.json({ log: data });
});

// Kirim ulang satu pesan secara eksplisit via Fonnte (tidak otomatis saat ganti mode)
waRouter.post('/wa/logs/:id/retry-fonnte', async (req, res) => {
  const auth = await requireActiveProfile(req, ['developer', 'wakasek']);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const logId = req.params.id;
  const schoolId =
    auth.profile.role === 'developer'
      ? (req.body as { school_id?: string })?.school_id?.trim() || ''
      : auth.profile.school_id || '';

  if (!schoolId) {
    res.status(400).json({ error: 'ID sekolah diperlukan untuk kirim ulang Fonnte.' });
    return;
  }

  try {
    const updatedLog = await retrySingleWaLogViaFonnte(
      auth.supabaseAdmin,
      schoolId,
      logId
    );
    res.json({ log: updatedLog });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim ulang via Fonnte.',
    });
  }
});
