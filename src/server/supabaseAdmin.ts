import type express from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '../types/app.ts';

export const REQUIRED_SECRETS = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEVELOPER_NIP',
  'DEVELOPER_PASSWORD',
] as const;

export function getMissingSecrets(): string[] {
  return REQUIRED_SECRETS.filter((name) => {
    const val = process.env[name];
    return !val || val.trim().length === 0;
  });
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export type AuthUserResult =
  | { ok: true; supabaseAdmin: SupabaseClient; userId: string }
  | { ok: false; status: number; error: string };

export async function extractAuthenticatedUser(
  req: express.Request
): Promise<AuthUserResult> {
  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return {
      ok: false,
      error: 'Konfigurasi Supabase server belum lengkap.',
      status: 500,
    };
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';

  if (!token) {
    return {
      ok: false,
      error: 'Sesi login tidak ditemukan. Silakan masuk kembali.',
      status: 401,
    };
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    return {
      ok: false,
      error: 'Sesi login tidak valid atau telah kedaluwarsa.',
      status: 401,
    };
  }

  return { ok: true, supabaseAdmin, userId: userData.user.id };
}

export type AuthProfileResult =
  | { ok: true; supabaseAdmin: SupabaseClient; profile: UserProfile }
  | { ok: false; status: number; error: string };

export async function requireActiveProfile(
  req: express.Request,
  allowedRoles?: UserProfile['role'][]
): Promise<AuthProfileResult> {
  const auth = await extractAuthenticatedUser(req);
  if (!auth.ok) {
    return auth;
  }

  const { supabaseAdmin, userId } = auth;
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('id, school_id, nip, nama, role, mapel, aktif, wajib_ganti_sandi, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 500, error: `Gagal memuat profil: ${error.message}` };
  }

  if (!profile) {
    return { ok: false, status: 403, error: 'Profil pengguna tidak ditemukan.' };
  }

  if (!profile.aktif) {
    return {
      ok: false,
      status: 403,
      error: 'Akun Anda sedang dinonaktifkan.',
    };
  }

  if (allowedRoles && !allowedRoles.includes(profile.role as UserProfile['role'])) {
    return {
      ok: false,
      status: 403,
      error: 'Anda tidak memiliki hak akses untuk tindakan ini.',
    };
  }

  return {
    ok: true,
    supabaseAdmin,
    profile: profile as UserProfile,
  };
}
