import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { nipToInternalEmail } from './src/types/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REQUIRED_SECRETS = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'FONNTE_TOKEN',
  'DEVELOPER_NIP',
  'DEVELOPER_PASSWORD',
] as const;

interface BootstrapStatus {
  schemaReady: boolean;
  schemaMessage: string | null;
  developerReady: boolean;
}

let bootstrapStatus: BootstrapStatus = {
  schemaReady: false,
  schemaMessage: null,
  developerReady: false,
};

function getMissingSecrets(): string[] {
  return REQUIRED_SECRETS.filter((name) => {
    const val = process.env[name];
    return !val || val.trim().length === 0;
  });
}

function getSupabaseAdmin(): SupabaseClient | null {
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

async function findAuthUserByEmail(
  supabaseAdmin: SupabaseClient,
  targetEmail: string
): Promise<string | null> {
  let page = 1;
  const perPage = 200;
  const normalizedTarget = targetEmail.toLowerCase();

  while (page <= 20) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error || !data?.users?.length) {
      return null;
    }
    const found = data.users.find(
      (u) => u.email?.toLowerCase() === normalizedTarget
    );
    if (found) {
      return found.id;
    }
    if (data.users.length < perPage) {
      return null;
    }
    page += 1;
  }
  return null;
}

async function bootstrapDeveloperAccount(): Promise<BootstrapStatus> {
  const missing = getMissingSecrets();
  const supabaseAdmin = getSupabaseAdmin();
  const devNip = process.env.DEVELOPER_NIP?.trim() || '';
  const devPassword = process.env.DEVELOPER_PASSWORD || '';

  if (!supabaseAdmin) {
    bootstrapStatus = {
      schemaReady: false,
      schemaMessage:
        'Koneksi Supabase belum siap karena SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur.',
      developerReady: false,
    };
    return bootstrapStatus;
  }

  try {
    // Cek apakah skema tabel sudah dijalankan di Supabase
    const { error: schemaCheckError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .limit(1);

    if (schemaCheckError) {
      const msg = schemaCheckError.message || '';
      const isMissingTable =
        schemaCheckError.code === '42P01' ||
        schemaCheckError.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('Could not find the table');

      bootstrapStatus = {
        schemaReady: false,
        schemaMessage: isMissingTable
          ? 'Tabel database Supabase belum dibuat. Jalankan isi file supabase/schema.sql di Supabase SQL Editor terlebih dahulu.'
          : `Gagal memeriksa tabel profiles di Supabase: ${msg}`,
        developerReady: false,
      };
      return bootstrapStatus;
    }

    if (!devNip || !devPassword) {
      bootstrapStatus = {
        schemaReady: true,
        schemaMessage: null,
        developerReady: false,
      };
      return bootstrapStatus;
    }

    if (devPassword.length < 6) {
      bootstrapStatus = {
        schemaReady: true,
        schemaMessage:
          'DEVELOPER_PASSWORD minimal 6 karakter agar sesuai kebijakan sandi Supabase Auth.',
        developerReady: false,
      };
      return bootstrapStatus;
    }

    // Cek apakah profil dengan DEVELOPER_NIP sudah ada
    const { data: existingProfile, error: profileReadError } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('nip', devNip)
      .maybeSingle();

    if (profileReadError) {
      bootstrapStatus = {
        schemaReady: true,
        schemaMessage: `Gagal membaca profil developer: ${profileReadError.message}`,
        developerReady: false,
      };
      return bootstrapStatus;
    }

    if (existingProfile) {
      bootstrapStatus = {
        schemaReady: true,
        schemaMessage: null,
        developerReady: true,
      };
      return bootstrapStatus;
    }

    const email = nipToInternalEmail(devNip);
    let userId = await findAuthUserByEmail(supabaseAdmin, email);

    if (!userId) {
      const { data: createdAuth, error: createAuthError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password: devPassword,
          email_confirm: true,
          user_metadata: {
            nip: devNip,
            role: 'developer',
            nama: 'Developer Sistem',
          },
        });

      if (createAuthError || !createdAuth.user) {
        bootstrapStatus = {
          schemaReady: true,
          schemaMessage: `Gagal membuat akun developer di Supabase Auth: ${
            createAuthError?.message || 'Error tidak diketahui'
          }`,
          developerReady: false,
        };
        return bootstrapStatus;
      }
      userId = createdAuth.user.id;
    }

    const { error: insertProfileError } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: userId,
          school_id: null,
          nip: devNip,
          nama: 'Developer Sistem',
          role: 'developer',
          mapel: null,
          aktif: true,
          wajib_ganti_sandi: false,
        },
        { onConflict: 'id' }
      );

    if (insertProfileError) {
      bootstrapStatus = {
        schemaReady: true,
        schemaMessage: `Gagal menyimpan profil developer: ${insertProfileError.message}`,
        developerReady: false,
      };
      return bootstrapStatus;
    }

    console.log(
      `[Kontrol Sekolah] Akun developer siap untuk NIP ${devNip}. (Missing secrets: ${
        missing.length === 0 ? 'tidak ada' : missing.join(', ')
      })`
    );

    bootstrapStatus = {
      schemaReady: true,
      schemaMessage: null,
      developerReady: true,
    };
    return bootstrapStatus;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Kesalahan server tak terduga';
    bootstrapStatus = {
      schemaReady: false,
      schemaMessage: `Koneksi ke Supabase gagal: ${message}`,
      developerReady: false,
    };
    return bootstrapStatus;
  }
}

type AuthExtractResult =
  | { ok: true; supabaseAdmin: SupabaseClient; user: { id: string } }
  | { ok: false; status: number; error: string };

async function extractAuthenticatedUser(
  req: express.Request
): Promise<AuthExtractResult> {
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

  return { ok: true, supabaseAdmin, user: { id: userData.user.id } };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '5mb' }));

  await bootstrapDeveloperAccount();

  // Endpoint konfigurasi publik (hanya URL & ANON KEY, tanpa secret sensitif)
  app.get('/api/public-config', (_req, res) => {
    const missingSecrets = getMissingSecrets();
    res.json({
      supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
      supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || '',
      missingSecrets,
      schemaReady: bootstrapStatus.schemaReady,
      schemaMessage: bootstrapStatus.schemaMessage,
      developerReady: bootstrapStatus.developerReady,
    });
  });

  // Endpoint untuk menguji ulang koneksi & bootstrap developer setelah schema.sql dijalankan
  app.post('/api/public-config/recheck', async (_req, res) => {
    const status = await bootstrapDeveloperAccount();
    const missingSecrets = getMissingSecrets();
    res.json({
      supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
      supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || '',
      missingSecrets,
      schemaReady: status.schemaReady,
      schemaMessage: status.schemaMessage,
      developerReady: status.developerReady,
    });
  });

  // Endpoint profil pengguna terautentikasi + data sekolahnya
  app.get('/api/auth/me', async (req, res) => {
    const auth = await extractAuthenticatedUser(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const { supabaseAdmin, user } = auth;
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, school_id, nip, nama, role, mapel, aktif, wajib_ganti_sandi, created_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      res.status(500).json({ error: `Gagal memuat profil: ${profileError.message}` });
      return;
    }

    if (!profile) {
      res.status(403).json({
        error: 'Akun terdaftar di Auth tetapi profil pengguna belum ada di database.',
      });
      return;
    }

    if (!profile.aktif) {
      res.status(403).json({
        error: 'Akun Anda sedang dinonaktifkan. Hubungi Developer atau admin sekolah.',
      });
      return;
    }

    let school = null;
    if (profile.school_id) {
      const { data: schoolData, error: schoolError } = await supabaseAdmin
        .from('schools')
        .select('id, nama, npsn, alamat, zona_waktu, batas_jam_terlambat, jam_pulang, aktif, created_at')
        .eq('id', profile.school_id)
        .maybeSingle();

      if (schoolError) {
        res.status(500).json({ error: `Gagal memuat data sekolah: ${schoolError.message}` });
        return;
      }

      if (!schoolData || !schoolData.aktif) {
        res.status(403).json({
          error: 'Sekolah terkait akun ini tidak ditemukan atau sedang dinonaktifkan.',
        });
        return;
      }
      school = schoolData;
    }

    res.json({ profile, school });
  });

  // Tandai pengguna telah mengganti kata sandi awal
  app.post('/api/auth/password-changed', async (req, res) => {
    const auth = await extractAuthenticatedUser(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const { supabaseAdmin, user } = auth;
    const { error } = await supabaseAdmin
      .from('profiles')
      .update({ wajib_ganti_sandi: false })
      .eq('id', user.id);

    if (error) {
      res.status(500).json({ error: `Gagal memperbarui status sandi: ${error.message}` });
      return;
    }

    res.json({ ok: true });
  });

  // Fallback untuk endpoint API yang belum ada
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build aplikasi belum tersedia.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`[Kontrol Sekolah] Server berjalan di http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('[Kontrol Sekolah] Gagal menjalankan server:', err);
  process.exit(1);
});
