import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildWaMeUrl,
  normalizeWaPhoneNumber,
  type WaLogRecord,
  type WaMode,
  type WaNotificationType,
} from '../types/app.ts';

export interface GateWaMessageInput {
  namaOrtu: string;
  namaSiswa: string;
  kelas: string;
  tipe: WaNotificationType;
  jam: string;
  tanggal: string;
  namaSekolah: string;
}

export function formatGateWaMessage(input: GateWaMessageInput): string {
  return `Yth. Bapak/Ibu ${input.namaOrtu}, ananda ${input.namaSiswa} kelas ${input.kelas} tercatat ${input.tipe} pukul ${input.jam} pada ${input.tanggal}. - ${input.namaSekolah}`;
}

export interface FonnteSendResult {
  success: boolean;
  detail: string;
}

export async function sendViaFonnte(
  token: string,
  target62: string,
  message: string
): Promise<FonnteSendResult> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return {
      success: false,
      detail: 'Token Fonnte sekolah belum diisi.',
    };
  }

  const target = normalizeWaPhoneNumber(target62);
  if (!target) {
    return {
      success: false,
      detail: 'Nomor WhatsApp orang tua tidak valid.',
    };
  }

  try {
    const formBody = new URLSearchParams();
    formBody.set('target', target);
    formBody.set('message', message);

    const response = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: cleanToken,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    const rawText = await response.text();
    let parsed: { status?: boolean; reason?: string; detail?: string } | null = null;
    try {
      parsed = JSON.parse(rawText) as { status?: boolean; reason?: string; detail?: string };
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const reason = parsed?.reason || parsed?.detail || rawText || `HTTP ${response.status}`;
      return {
        success: false,
        detail: `Fonnte gagal (${response.status}): ${reason}`,
      };
    }

    if (parsed && parsed.status === false) {
      const reason = parsed.reason || parsed.detail || 'Pengiriman ditolak oleh Fonnte (cek kuota atau token).';
      return {
        success: false,
        detail: reason,
      };
    }

    return {
      success: true,
      detail: parsed?.detail || 'Terkirim ke API Fonnte',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Koneksi ke API Fonnte gagal';
    return {
      success: false,
      detail: msg,
    };
  }
}

export interface DispatchGateWaParams {
  schoolId: string;
  studentId: string;
  gateAttendanceId: string | null;
  targetWa: string;
  messageInput: GateWaMessageInput;
}

export interface DispatchGateWaResult {
  skipped: boolean;
  skipReason?: string;
  log?: WaLogRecord;
  waMeUrl?: string;
}

export async function dispatchGateWaNotification(
  supabaseAdmin: SupabaseClient,
  params: DispatchGateWaParams
): Promise<DispatchGateWaResult> {
  const { data: school, error: schoolError } = await supabaseAdmin
    .from('schools')
    .select(
      'id, nama, wa_mode, wa_notif_datang, wa_notif_terlambat, wa_notif_pulang'
    )
    .eq('id', params.schoolId)
    .maybeSingle();

  if (schoolError || !school) {
    throw new Error(schoolError?.message || 'Data sekolah tidak ditemukan.');
  }

  const notifEnabled =
    (params.messageInput.tipe === 'DATANG' && school.wa_notif_datang) ||
    (params.messageInput.tipe === 'TERLAMBAT' && school.wa_notif_terlambat) ||
    (params.messageInput.tipe === 'PULANG' && school.wa_notif_pulang);

  if (!notifEnabled) {
    return {
      skipped: true,
      skipReason: `Notifikasi tipe ${params.messageInput.tipe} dinonaktifkan di pengaturan sekolah.`,
    };
  }

  const targetWa = normalizeWaPhoneNumber(params.targetWa);
  const message = formatGateWaMessage({
    ...params.messageInput,
    namaSekolah: school.nama,
  });
  const mode = (school.wa_mode || 'MANUAL') as WaMode;
  const waMeUrl = buildWaMeUrl(targetWa, message);

  if (mode === 'MANUAL') {
    const { data: inserted, error: insertError } = await supabaseAdmin
      .from('wa_logs')
      .insert({
        school_id: params.schoolId,
        gate_attendance_id: params.gateAttendanceId,
        student_id: params.studentId,
        tipe: params.messageInput.tipe,
        mode: 'MANUAL',
        target_wa: targetWa,
        pesan: message,
        status: 'antrean',
        response_detail: 'Menunggu pengiriman manual via wa.me',
      })
      .select('*')
      .single();

    if (insertError) {
      throw new Error(`Gagal menyimpan antrean WA: ${insertError.message}`);
    }

    return {
      skipped: false,
      log: inserted as WaLogRecord,
      waMeUrl,
    };
  }

  // Mode OTOMATIS: baca token Fonnte dari school_secrets (server-only)
  const { data: secretRow, error: secretError } = await supabaseAdmin
    .from('school_secrets')
    .select('fonnte_token')
    .eq('school_id', params.schoolId)
    .maybeSingle();

  if (secretError) {
    throw new Error(`Gagal membaca konfigurasi token Fonnte: ${secretError.message}`);
  }

  const token = secretRow?.fonnte_token?.trim() || '';
  let status: 'terkirim ke Fonnte' | 'gagal' = 'gagal';
  let responseDetail = '';

  if (!token) {
    status = 'gagal';
    responseDetail =
      'Token Fonnte sekolah belum diisi oleh Developer. Pesan masuk ke Antrean WA dengan tombol wa.me sebagai cadangan.';
  } else {
    const fonnteResult = await sendViaFonnte(token, targetWa, message);
    status = fonnteResult.success ? 'terkirim ke Fonnte' : 'gagal';
    responseDetail = fonnteResult.detail;
  }

  const { data: inserted, error: insertError } = await supabaseAdmin
    .from('wa_logs')
    .insert({
      school_id: params.schoolId,
      gate_attendance_id: params.gateAttendanceId,
      student_id: params.studentId,
      tipe: params.messageInput.tipe,
      mode: 'OTOMATIS',
      target_wa: targetWa,
      pesan: message,
      status,
      response_detail: responseDetail,
    })
    .select('*')
    .single();

  if (insertError) {
    throw new Error(`Gagal menyimpan log WA: ${insertError.message}`);
  }

  return {
    skipped: false,
    log: inserted as WaLogRecord,
    waMeUrl,
  };
}

export async function retrySingleWaLogViaFonnte(
  supabaseAdmin: SupabaseClient,
  schoolId: string,
  logId: string
): Promise<WaLogRecord> {
  const { data: logRow, error: fetchError } = await supabaseAdmin
    .from('wa_logs')
    .select('*')
    .eq('id', logId)
    .eq('school_id', schoolId)
    .maybeSingle();

  if (fetchError || !logRow) {
    throw new Error('Data log WhatsApp tidak ditemukan.');
  }

  const { data: secretRow, error: secretError } = await supabaseAdmin
    .from('school_secrets')
    .select('fonnte_token')
    .eq('school_id', schoolId)
    .maybeSingle();

  if (secretError) {
    throw new Error(`Gagal membaca token Fonnte: ${secretError.message}`);
  }

  const token = secretRow?.fonnte_token?.trim() || '';
  if (!token) {
    throw new Error(
      'Token Fonnte sekolah belum diisi oleh Developer. Silakan gunakan tombol Kirim WA (wa.me).'
    );
  }

  const result = await sendViaFonnte(token, logRow.target_wa, logRow.pesan);
  const newStatus = result.success ? 'terkirim ke Fonnte' : 'gagal';

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('wa_logs')
    .update({
      mode: 'OTOMATIS',
      status: newStatus,
      response_detail: result.detail,
      sent_at: new Date().toISOString(),
    })
    .eq('id', logId)
    .eq('school_id', schoolId)
    .select('*')
    .single();

  if (updateError) {
    throw new Error(`Gagal memperbarui log WA: ${updateError.message}`);
  }

  return updated as WaLogRecord;
}
