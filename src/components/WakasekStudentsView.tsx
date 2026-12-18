import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  normalizeWaPhoneNumber,
  type ClassRecord,
  type SchoolRecord,
  type StudentRecord,
} from '../types/app.ts';
import { BarcodeSvg } from './BarcodeSvg.tsx';

interface WakasekStudentsViewProps {
  school: SchoolRecord | null;
  getAccessToken: () => Promise<string | null>;
}

interface ImportStudentResult {
  row: number;
  nis: string;
  nama: string;
  status: 'berhasil' | 'gagal';
  message: string;
}

export function WakasekStudentsView({
  school,
  getAccessToken,
}: WakasekStudentsViewProps) {
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Kelola Kelas
  const [newClassName, setNewClassName] = useState('');
  const [savingClass, setSavingClass] = useState(false);

  // Form Siswa
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nis, setNis] = useState('');
  const [nama, setNama] = useState('');
  const [classId, setClassId] = useState('');
  const [namaOrtu, setNamaOrtu] = useState('');
  const [waOrtu, setWaOrtu] = useState('');
  const [savingStudent, setSavingStudent] = useState(false);

  // Import Excel/CSV
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<ImportStudentResult[] | null>(null);

  // Filter & Cetak Kartu A4
  const [filterClassId, setFilterClassId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [printMode, setPrintMode] = useState<'none' | 'single' | 'class'>('none');
  const [printSingleStudent, setPrintSingleStudent] = useState<StudentRecord | null>(null);
  const [printClassId, setPrintClassId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const [classesRes, studentsRes] = await Promise.all([
        fetch('/api/wakasek/classes', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/wakasek/students', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const classesData = (await classesRes.json()) as {
        classes?: ClassRecord[];
        error?: string;
      };
      const studentsData = (await studentsRes.json()) as {
        students?: StudentRecord[];
        error?: string;
      };

      if (!classesRes.ok) throw new Error(classesData.error || 'Gagal memuat kelas.');
      if (!studentsRes.ok) throw new Error(studentsData.error || 'Gagal memuat siswa.');

      const loadedClasses = classesData.classes || [];
      setClasses(loadedClasses);
      setStudents(studentsData.students || []);
      if (loadedClasses.length > 0) {
        setPrintClassId((prev) => prev || loadedClasses[0].id);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memuat data siswa & kelas.'
      );
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleAddClass(e: FormEvent) {
    e.preventDefault();
    if (!newClassName.trim()) return;
    setSavingClass(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch('/api/wakasek/classes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nama: newClassName.trim(),
          tingkat: newClassName.trim().split(' ')[0] || '',
        }),
      });
      const payload = (await res.json()) as {
        classItem?: ClassRecord;
        error?: string;
      };
      if (!res.ok || !payload.classItem) {
        throw new Error(payload.error || 'Gagal menambah kelas.');
      }

      setNewClassName('');
      setClassId(payload.classItem.id);
      setSuccessMessage(`Kelas "${payload.classItem.nama}" ditambahkan.`);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menambah kelas.'
      );
    } finally {
      setSavingClass(false);
    }
  }

  function resetStudentForm() {
    setEditingId(null);
    setNis('');
    setNama('');
    setClassId('');
    setNamaOrtu('');
    setWaOrtu('');
  }

  function startEditStudent(s: StudentRecord) {
    setEditingId(s.id);
    setNis(s.nis);
    setNama(s.nama);
    setClassId(s.class_id || '');
    setNamaOrtu(s.nama_ortu);
    setWaOrtu(s.wa_ortu);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSaveStudent(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const normalizedWa = normalizeWaPhoneNumber(waOrtu);
    if (!nis.trim() || !nama.trim() || !namaOrtu.trim() || !normalizedWa) {
      setErrorMessage(
        'NIS, nama siswa, nama orang tua, dan nomor WA orang tua wajib diisi.'
      );
      return;
    }

    setSavingStudent(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const isEdit = Boolean(editingId);
      const res = await fetch(
        isEdit ? `/api/wakasek/students/${editingId}` : '/api/wakasek/students',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            nis: nis.trim(),
            nama: nama.trim(),
            class_id: classId || null,
            nama_ortu: namaOrtu.trim(),
            wa_ortu: normalizedWa,
          }),
        }
      );

      const payload = (await res.json()) as {
        student?: StudentRecord;
        error?: string;
      };
      if (!res.ok || !payload.student) {
        throw new Error(payload.error || 'Gagal menyimpan data siswa.');
      }

      setSuccessMessage(
        isEdit
          ? `Data siswa "${payload.student.nama}" diperbarui.`
          : `Siswa "${payload.student.nama}" ditambahkan (WA: ${payload.student.wa_ortu}).`
      );
      resetStudentForm();
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan data siswa.'
      );
    } finally {
      setSavingStudent(false);
    }
  }

  async function handleDeleteStudent(s: StudentRecord) {
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const res = await fetch(`/api/wakasek/students/${s.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'Gagal menghapus siswa.');

      setSuccessMessage(`Data siswa "${s.nama}" dihapus.`);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghapus siswa.'
      );
    }
  }

  async function handleImportStudents(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setImportResults(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi berakhir.');

      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }

      const res = await fetch('/api/wakasek/students/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          file_name: file.name,
          file_base64: btoa(binary),
        }),
      });

      const payload = (await res.json()) as {
        createdCount?: number;
        failedCount?: number;
        results?: ImportStudentResult[];
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || 'Gagal mengimpor data siswa.');

      setImportResults(payload.results || []);
      setSuccessMessage(
        `Import siswa selesai: ${payload.createdCount ?? 0} berhasil, ${payload.failedCount ?? 0} gagal.`
      );
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengimpor file siswa.'
      );
    } finally {
      setImporting(false);
    }
  }

  function downloadStudentTemplateCsv() {
    const csv =
      'NIS,nama,kelas,nama_ortu,wa_ortu\n2026001,Ahmad Fauzi,X IPA 1,Bapak Hendra,081234567890\n2026002,Dewi Lestari,X IPA 1,Ibu Ratna,085611223344\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_import_siswa.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (filterClassId && s.class_id !== filterClassId) return false;
      if (
        q &&
        !s.nama.toLowerCase().includes(q) &&
        !s.nis.toLowerCase().includes(q) &&
        !s.nama_ortu.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, filterClassId, searchQuery]);

  const cardsToPrint = useMemo(() => {
    if (printMode === 'single' && printSingleStudent) {
      return [printSingleStudent];
    }
    if (printMode === 'class') {
      return students.filter((s) =>
        printClassId ? s.class_id === printClassId : true
      );
    }
    return [];
  }, [printMode, printSingleStudent, printClassId, students]);

  if (printMode !== 'none') {
    return (
      <div className="space-y-6">
        <div className="no-print bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B2545]">
              Pratinjau Cetak Kartu Siswa (Ukuran A4)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              {cardsToPrint.length} kartu siap cetak · Barcode Code128 dari NIS siswa
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {printMode === 'class' && (
              <select
                value={printClassId}
                onChange={(e) => setPrintClassId(e.target.value)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              >
                <option value="">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nama}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              disabled={cardsToPrint.length === 0}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak A4</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPrintMode('none');
                setPrintSingleStudent(null);
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Tutup</span>
            </button>
          </div>
        </div>

        {cardsToPrint.length === 0 ? (
          <div className="no-print bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-600">
            Tidak ada siswa pada kelas yang dipilih.
          </div>
        ) : (
          <div className="print-a4-grid grid grid-cols-1 md:grid-cols-2 gap-4 bg-white p-4 sm:p-6 rounded-3xl border border-slate-200">
            {cardsToPrint.map((s) => (
              <div
                key={s.id}
                className="print-card-item rounded-2xl border-2 border-[#0B2545] overflow-hidden bg-white"
              >
                <div className="bg-[#0B2545] text-white px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-sm truncate">
                    {school?.nama || 'Kontrol Sekolah'}
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-200 shrink-0">
                    Kartu Siswa
                  </span>
                </div>
                <div className="p-4 flex flex-col items-center text-center gap-2">
                  <div>
                    <p className="font-display font-bold text-base text-[#0B2545]">
                      {s.nama}
                    </p>
                    <p className="text-xs text-slate-600">
                      Kelas {s.class_name || '-'} · NIS{' '}
                      <span className="font-mono-tabular font-semibold">{s.nis}</span>
                    </p>
                  </div>
                  <div className="pt-1 w-full flex justify-center">
                    <BarcodeSvg value={s.nis} height={42} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3.5 text-sm text-red-900 flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 text-sm text-emerald-900 flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Form Tambah / Ubah Siswa */}
        <section className="xl:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#0B2545]">
              {editingId ? 'Ubah Data Siswa' : 'Tambah Siswa Baru'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetStudentForm}
                className="text-xs font-semibold text-slate-600 hover:text-[#0B2545] cursor-pointer"
              >
                Batal Ubah
              </button>
            )}
          </div>

          <form onSubmit={handleSaveStudent} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  NIS (Teks)
                </label>
                <input
                  type="text"
                  value={nis}
                  onChange={(e) => setNis(e.target.value)}
                  placeholder="Contoh: 2026001"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Kelas
                </label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Pilih kelas...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Nama Siswa
              </label>
              <input
                type="text"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Nama lengkap siswa"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Nama Orang Tua
                </label>
                <input
                  type="text"
                  value={namaOrtu}
                  onChange={(e) => setNamaOrtu(e.target.value)}
                  placeholder="Nama orang tua / wali"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Nomor WA Orang Tua
                </label>
                <input
                  type="text"
                  value={waOrtu}
                  onChange={(e) => setWaOrtu(e.target.value)}
                  placeholder="0812... atau 62812..."
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono-tabular text-sm"
                />
              </div>
            </div>

            {waOrtu.trim() && (
              <p className="text-xs text-slate-600">
                Disimpan sebagai:{' '}
                <span className="font-mono-tabular font-semibold text-[#0B2545]">
                  {normalizeWaPhoneNumber(waOrtu)}
                </span>
              </p>
            )}

            <button
              type="submit"
              disabled={savingStudent}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {savingStudent ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>{editingId ? 'Simpan Perubahan Siswa' : 'Tambah Siswa'}</span>
            </button>
          </form>

          {/* Tambah Kelas Cepat */}
          <form
            onSubmit={handleAddClass}
            className="pt-4 border-t border-slate-200 space-y-2"
          >
            <label className="block text-xs font-semibold text-slate-600">
              Tambah Kelas Baru ({classes.length} kelas tersedia)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="Contoh: X IPA 1"
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="submit"
                disabled={savingClass || !newClassName.trim()}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#0B2545] text-sm font-semibold cursor-pointer shrink-0"
              >
                {savingClass ? '...' : 'Tambah'}
              </button>
            </div>
          </form>
        </section>

        {/* Import Excel/CSV & Cetak Kartu Per Kelas */}
        <section className="xl:col-span-7 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B2545]">
                  Import Siswa Excel / CSV & Cetak Kartu A4
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  Kolom import: <span className="font-semibold">NIS, nama, kelas, nama_ortu, wa_ortu</span>.
                  Nomor WA otomatis dikonversi ke <code className="font-mono-tabular">62...</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadStudentTemplateCsv}
                className="text-xs font-semibold text-[#0B2545] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Template CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="min-h-[52px] px-4 py-3 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#0B2545] bg-slate-50 hover:bg-slate-100/70 transition-colors flex items-center justify-center gap-2 text-sm font-semibold text-[#0B2545] cursor-pointer">
                {importing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Mengimpor Siswa...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Import Excel / CSV Siswa</span>
                  </>
                )}
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  disabled={importing}
                  onChange={handleImportStudents}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={() => setPrintMode('class')}
                disabled={students.length === 0}
                className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#0B2545] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>Cetak Kartu Per Kelas (A4)</span>
              </button>
            </div>

            {importResults && importResults.length > 0 && (
              <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 text-xs">
                {importResults.map((r) => (
                  <div
                    key={`${r.row}-${r.nis}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-2"
                  >
                    <span>
                      Baris {r.row}: <strong>{r.nama || '-'}</strong> ({r.nis || '-'}) ·{' '}
                      {r.message}
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        r.status === 'berhasil' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Daftar Siswa */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-[#0B2545]">
                Daftar Siswa ({filteredStudents.length})
              </h2>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari NIS / nama..."
                    className="w-full sm:w-44 min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <select
                  value={filterClassId}
                  onChange={(e) => setFilterClassId(e.target.value)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Semua Kelas</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama} ({c.student_count ?? 0})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Memuat data siswa...</span>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-600">
                Belum ada data siswa yang cocok.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                {filteredStudents.map((s) => (
                  <div
                    key={s.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                        <span className="font-bold text-[#0B2545]">{s.nama}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono-tabular text-xs text-slate-700">
                          NIS {s.nis}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-700">{s.class_name || 'Tanpa Kelas'}</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Ortu: {s.nama_ortu} · WA{' '}
                        <span className="font-mono-tabular">{s.wa_ortu}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPrintSingleStudent(s);
                          setPrintMode('single');
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Kartu</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditStudent(s)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Ubah</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteStudent(s)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
