-- ============================================================================
-- KONTROL SEKOLAH - SKEMA DATABASE SUPABASE (MULTI-SEKOLAH)
-- Jalankan file ini sekali jalan di Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tabel Sekolah
CREATE TABLE IF NOT EXISTS public.schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL,
  npsn TEXT UNIQUE NOT NULL,
  alamat TEXT NOT NULL DEFAULT '',
  zona_waktu TEXT NOT NULL DEFAULT 'WIB' CHECK (zona_waktu IN ('WIB', 'WITA', 'WIT')),
  batas_jam_terlambat TIME NOT NULL DEFAULT '07:15:00',
  jam_pulang TIME NOT NULL DEFAULT '14:00:00',
  wa_mode TEXT NOT NULL DEFAULT 'MANUAL' CHECK (wa_mode IN ('MANUAL', 'OTOMATIS')),
  wa_notif_datang BOOLEAN NOT NULL DEFAULT true,
  wa_notif_terlambat BOOLEAN NOT NULL DEFAULT true,
  wa_notif_pulang BOOLEAN NOT NULL DEFAULT true,
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migrasi aman jika tabel schools sudah dibuat sebelumnya
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS wa_mode TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS wa_notif_datang BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS wa_notif_terlambat BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS wa_notif_pulang BOOLEAN NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'schools_wa_mode_check'
      AND conrelid = 'public.schools'::regclass
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_wa_mode_check CHECK (wa_mode IN ('MANUAL', 'OTOMATIS'));
  END IF;
END
$$;

-- 2. Tabel Rahasia Sekolah (Token Fonnte per sekolah - hanya dibaca server via service_role)
CREATE TABLE IF NOT EXISTS public.school_secrets (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  fonnte_token TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tabel Profil Pengguna (terhubung ke auth.users)
-- NIP disimpan sebagai TEXT agar nol di depan tidak hilang.
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id UUID REFERENCES public.schools(id) ON DELETE SET NULL,
  nip TEXT UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('developer', 'kepsek', 'wakasek', 'guru')),
  mapel TEXT,
  aktif BOOLEAN NOT NULL DEFAULT true,
  wajib_ganti_sandi BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profiles_school_required_non_dev CHECK (
    role = 'developer' OR school_id IS NOT NULL
  )
);

-- 4. Tabel Kelas
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  nama TEXT NOT NULL,
  tingkat TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, nama)
);

-- 5. Tabel Siswa (NIS unik per sekolah)
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  nis TEXT NOT NULL,
  nama TEXT NOT NULL,
  nama_ortu TEXT NOT NULL,
  wa_ortu TEXT NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, nis)
);

-- 6. Tabel Jadwal Mengajar Guru
-- hari: 1 = Senin, 2 = Selasa, ..., 7 = Minggu (ISO weekday)
CREATE TABLE IF NOT EXISTS public.schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  mapel TEXT NOT NULL,
  hari SMALLINT NOT NULL CHECK (hari BETWEEN 1 AND 7),
  jam_ke_awal SMALLINT NOT NULL CHECK (jam_ke_awal >= 1),
  jam_ke_akhir SMALLINT NOT NULL CHECK (jam_ke_akhir >= jam_ke_awal),
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jam_selesai > jam_mulai)
);

-- 7. Tabel Check-in Guru Masuk Kelas (unik per jadwal per tanggal)
CREATE TABLE IF NOT EXISTS public.teacher_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL,
  jam_masuk TIMESTAMPTZ NOT NULL DEFAULT now(),
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, tanggal)
);

-- 8. Tabel Absensi Siswa Per Jam Pelajaran
CREATE TABLE IF NOT EXISTS public.class_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  checkin_id UUID NOT NULL REFERENCES public.teacher_checkins(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Hadir' CHECK (status IN ('Hadir', 'Sakit', 'Izin', 'Alpa')),
  keterangan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (checkin_id, student_id)
);

-- 9. Tabel Absensi Gerbang Siswa (unik per siswa per tanggal)
CREATE TABLE IF NOT EXISTS public.gate_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL,
  jam_datang TIMESTAMPTZ,
  terlambat BOOLEAN NOT NULL DEFAULT false,
  jam_pulang TIMESTAMPTZ,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, tanggal)
);

-- 10. Tabel Log & Antrean Pengiriman WhatsApp (MANUAL wa.me & OTOMATIS Fonnte)
CREATE TABLE IF NOT EXISTS public.wa_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  gate_attendance_id UUID REFERENCES public.gate_attendance(id) ON DELETE SET NULL,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  tipe TEXT NOT NULL CHECK (tipe IN ('DATANG', 'TERLAMBAT', 'PULANG')),
  mode TEXT NOT NULL DEFAULT 'MANUAL' CHECK (mode IN ('MANUAL', 'OTOMATIS')),
  target_wa TEXT NOT NULL,
  pesan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'antrean' CHECK (status IN ('antrean', 'dibuka', 'terkirim ke Fonnte', 'gagal')),
  response_detail TEXT,
  opened_at TIMESTAMPTZ,
  opened_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migrasi aman jika tabel wa_logs sudah dibuat di versi sebelumnya
ALTER TABLE public.wa_logs
  ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opened_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'wa_logs_status_check'
      AND conrelid = 'public.wa_logs'::regclass
  ) THEN
    ALTER TABLE public.wa_logs DROP CONSTRAINT wa_logs_status_check;
  END IF;

  ALTER TABLE public.wa_logs
    ADD CONSTRAINT wa_logs_status_check
    CHECK (status IN ('antrean', 'dibuka', 'terkirim ke Fonnte', 'gagal'));

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'wa_logs_mode_check'
      AND conrelid = 'public.wa_logs'::regclass
  ) THEN
    ALTER TABLE public.wa_logs
      ADD CONSTRAINT wa_logs_mode_check CHECK (mode IN ('MANUAL', 'OTOMATIS'));
  END IF;
END
$$;

-- ============================================================================
-- INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_school_id ON public.profiles(school_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_nip ON public.profiles(nip);

CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes(school_id);

CREATE INDEX IF NOT EXISTS idx_students_school_id ON public.students(school_id);
CREATE INDEX IF NOT EXISTS idx_students_class_id ON public.students(class_id);
CREATE INDEX IF NOT EXISTS idx_students_nis ON public.students(school_id, nis);

CREATE INDEX IF NOT EXISTS idx_schedules_school_hari ON public.schedules(school_id, hari);
CREATE INDEX IF NOT EXISTS idx_schedules_teacher_id ON public.schedules(teacher_id);
CREATE INDEX IF NOT EXISTS idx_schedules_class_id ON public.schedules(class_id);

CREATE INDEX IF NOT EXISTS idx_teacher_checkins_school_tanggal ON public.teacher_checkins(school_id, tanggal);
CREATE INDEX IF NOT EXISTS idx_teacher_checkins_teacher_tanggal ON public.teacher_checkins(teacher_id, tanggal);
CREATE INDEX IF NOT EXISTS idx_teacher_checkins_schedule_id ON public.teacher_checkins(schedule_id);

CREATE INDEX IF NOT EXISTS idx_class_attendance_school_id ON public.class_attendance(school_id);
CREATE INDEX IF NOT EXISTS idx_class_attendance_checkin_id ON public.class_attendance(checkin_id);
CREATE INDEX IF NOT EXISTS idx_class_attendance_student_id ON public.class_attendance(student_id);

CREATE INDEX IF NOT EXISTS idx_gate_attendance_school_tanggal ON public.gate_attendance(school_id, tanggal);
CREATE INDEX IF NOT EXISTS idx_gate_attendance_student_tanggal ON public.gate_attendance(student_id, tanggal);

CREATE INDEX IF NOT EXISTS idx_wa_logs_school_sent ON public.wa_logs(school_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_logs_school_status ON public.wa_logs(school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_logs_gate_attendance_id ON public.wa_logs(gate_attendance_id);
CREATE INDEX IF NOT EXISTS idx_wa_logs_student_id ON public.wa_logs(student_id);

-- ============================================================================
-- TRIGGER HELPER: updated_at & PROTEKSI KOLOM SENSITIF PROFILES
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_schools_updated_at ON public.schools;
CREATE TRIGGER trg_schools_updated_at
  BEFORE UPDATE ON public.schools
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_school_secrets_updated_at ON public.school_secrets;
CREATE TRIGGER trg_school_secrets_updated_at
  BEFORE UPDATE ON public.school_secrets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_students_updated_at ON public.students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_gate_attendance_updated_at ON public.gate_attendance;
CREATE TRIGGER trg_gate_attendance_updated_at
  BEFORE UPDATE ON public.gate_attendance
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- FUNGSI SECURITY DEFINER UNTUK CEK ROLE & SCHOOL_ID (ANTI-REKURSI RLS)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_school_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT school_id FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_is_active()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(aktif, false) FROM public.profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_school_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_is_active() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_user_school_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_user_is_active() TO authenticated, service_role;

-- Trigger agar pengguna biasa tidak bisa mengubah role, school_id, nip, atau aktif miliknya sendiri
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.current_user_role() = 'developer' THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
    OR NEW.school_id IS DISTINCT FROM OLD.school_id
    OR NEW.nip IS DISTINCT FROM OLD.nip
    OR NEW.aktif IS DISTINCT FROM OLD.aktif THEN
    RAISE EXCEPTION 'Tidak diizinkan mengubah role, school_id, nip, atau status aktif.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- ============================================================================
-- AKTIFKAN ROW LEVEL SECURITY (RLS) DI SEMUA TABEL
-- ============================================================================
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- KEBIJAKAN RLS (ROW LEVEL SECURITY POLICIES)
-- ============================================================================

-- CATATAN KHUSUS: public.school_secrets memiliki RLS aktif TANPA policy sama sekali
-- untuk pengguna (authenticated/anon), sehingga hanya bisa diakses server (service_role).

-- 1. SCHOOLS
DROP POLICY IF EXISTS "schools_developer_all" ON public.schools;
CREATE POLICY "schools_developer_all" ON public.schools
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "schools_member_select" ON public.schools;
CREATE POLICY "schools_member_select" ON public.schools
  FOR SELECT
  TO authenticated
  USING (
    id = public.current_user_school_id()
    AND public.current_user_is_active()
  );

-- 2. PROFILES
DROP POLICY IF EXISTS "profiles_developer_all" ON public.profiles;
CREATE POLICY "profiles_developer_all" ON public.profiles
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "profiles_self_select" ON public.profiles;
CREATE POLICY "profiles_self_select" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS "profiles_school_select" ON public.profiles;
CREATE POLICY "profiles_school_select" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek', 'guru')
  );

DROP POLICY IF EXISTS "profiles_self_update" ON public.profiles;
CREATE POLICY "profiles_self_update" ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid() AND public.current_user_is_active())
  WITH CHECK (
    id = auth.uid()
    AND public.current_user_is_active()
    AND role = public.current_user_role()
    AND school_id IS NOT DISTINCT FROM public.current_user_school_id()
  );

-- 3. CLASSES
DROP POLICY IF EXISTS "classes_developer_all" ON public.classes;
CREATE POLICY "classes_developer_all" ON public.classes
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "classes_school_select" ON public.classes;
CREATE POLICY "classes_school_select" ON public.classes
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek', 'guru')
  );

DROP POLICY IF EXISTS "classes_wakasek_manage" ON public.classes;
CREATE POLICY "classes_wakasek_manage" ON public.classes
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  );

-- 4. STUDENTS
DROP POLICY IF EXISTS "students_developer_all" ON public.students;
CREATE POLICY "students_developer_all" ON public.students
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "students_school_select" ON public.students;
CREATE POLICY "students_school_select" ON public.students
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek', 'guru')
  );

DROP POLICY IF EXISTS "students_wakasek_manage" ON public.students;
CREATE POLICY "students_wakasek_manage" ON public.students
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  );

-- 5. SCHEDULES
DROP POLICY IF EXISTS "schedules_developer_all" ON public.schedules;
CREATE POLICY "schedules_developer_all" ON public.schedules
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "schedules_school_select" ON public.schedules;
CREATE POLICY "schedules_school_select" ON public.schedules
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek', 'guru')
  );

DROP POLICY IF EXISTS "schedules_guru_manage" ON public.schedules;
CREATE POLICY "schedules_guru_manage" ON public.schedules
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND teacher_id = auth.uid()
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND teacher_id = auth.uid()
    AND public.current_user_is_active()
  );

-- 6. TEACHER_CHECKINS
DROP POLICY IF EXISTS "teacher_checkins_developer_all" ON public.teacher_checkins;
CREATE POLICY "teacher_checkins_developer_all" ON public.teacher_checkins
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "teacher_checkins_kepsek_select" ON public.teacher_checkins;
CREATE POLICY "teacher_checkins_kepsek_select" ON public.teacher_checkins
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek')
  );

DROP POLICY IF EXISTS "teacher_checkins_guru_manage" ON public.teacher_checkins;
CREATE POLICY "teacher_checkins_guru_manage" ON public.teacher_checkins
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND teacher_id = auth.uid()
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND teacher_id = auth.uid()
    AND public.current_user_is_active()
  );

-- 7. CLASS_ATTENDANCE
DROP POLICY IF EXISTS "class_attendance_developer_all" ON public.class_attendance;
CREATE POLICY "class_attendance_developer_all" ON public.class_attendance
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "class_attendance_kepsek_select" ON public.class_attendance;
CREATE POLICY "class_attendance_kepsek_select" ON public.class_attendance
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek')
  );

DROP POLICY IF EXISTS "class_attendance_guru_manage" ON public.class_attendance;
CREATE POLICY "class_attendance_guru_manage" ON public.class_attendance
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND public.current_user_is_active()
    AND EXISTS (
      SELECT 1 FROM public.teacher_checkins tc
      WHERE tc.id = checkin_id AND tc.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'guru'
    AND public.current_user_is_active()
    AND EXISTS (
      SELECT 1 FROM public.teacher_checkins tc
      WHERE tc.id = checkin_id AND tc.teacher_id = auth.uid()
    )
  );

-- 8. GATE_ATTENDANCE
DROP POLICY IF EXISTS "gate_attendance_developer_all" ON public.gate_attendance;
CREATE POLICY "gate_attendance_developer_all" ON public.gate_attendance
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "gate_attendance_school_select" ON public.gate_attendance;
CREATE POLICY "gate_attendance_school_select" ON public.gate_attendance
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() IN ('kepsek', 'wakasek', 'guru')
  );

DROP POLICY IF EXISTS "gate_attendance_wakasek_manage" ON public.gate_attendance;
CREATE POLICY "gate_attendance_wakasek_manage" ON public.gate_attendance
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  );

-- 9. WA_LOGS
DROP POLICY IF EXISTS "wa_logs_developer_all" ON public.wa_logs;
CREATE POLICY "wa_logs_developer_all" ON public.wa_logs
  FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'developer' AND public.current_user_is_active())
  WITH CHECK (public.current_user_role() = 'developer' AND public.current_user_is_active());

DROP POLICY IF EXISTS "wa_logs_kepsek_select" ON public.wa_logs;
CREATE POLICY "wa_logs_kepsek_select" ON public.wa_logs
  FOR SELECT
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_is_active()
    AND public.current_user_role() = 'kepsek'
  );

DROP POLICY IF EXISTS "wa_logs_wakasek_manage" ON public.wa_logs;
CREATE POLICY "wa_logs_wakasek_manage" ON public.wa_logs
  FOR ALL
  TO authenticated
  USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role() = 'wakasek'
    AND public.current_user_is_active()
  );

-- ============================================================================
-- AKTIFKAN REALTIME UNTUK teacher_checkins DAN gate_attendance
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'teacher_checkins'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.teacher_checkins;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'gate_attendance'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.gate_attendance;
  END IF;
END
$$;
