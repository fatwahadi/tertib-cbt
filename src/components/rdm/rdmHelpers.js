import * as XLSX from 'xlsx';

// Palet warna Pastel Ungu & Cream untuk konsistensi UI RDM
export const RDM_THEME = {
  canvas: '#FAF8F5',
  card: '#FFFFFF',
  creamSoft: '#F5EFE6',
  border: '#E9E2D8',
  plumDark: '#574182',
  plumPrimary: '#7C65A9',
  plumSoft: '#EFEAF8',
  plumBorder: '#D8CEF0',
  sageBg: '#E8F5E9',
  sageText: '#2E7D32',
  amberBg: '#FFF8E1',
  amberText: '#9A6700',
  roseBg: '#FDECEC',
  roseText: '#B42318',
};

/**
 * Menghitung rata-rata TP, nilai rapor (pembulatan bobot), predikat,
 * dan deskripsi capaian Kurikulum Merdeka secara otomatis.
 */
export function hitungNilaiDanCapaian({
  tpScores = [],
  nilaiSas = 0,
  bobotMateri = 60,
  bobotSas = 40,
  namaSiswa = 'Peserta didik',
}) {
  const validTps = tpScores
    .map((item) => {
      if (typeof item === 'number') {
        return Number.isFinite(item)
          ? { kode_tp: 'TP', deskripsi_tp: 'capaian materi', nilai: item }
          : null;
      }
      const num = Number(item?.nilai);
      if (item && Number.isFinite(num) && item.nilai !== '' && item.nilai !== null) {
        return { ...item, nilai: num };
      }
      return null;
    })
    .filter(Boolean);

  const avgTp =
    validTps.length > 0
      ? Number((validTps.reduce((acc, cur) => acc + cur.nilai, 0) / validTps.length).toFixed(2))
      : 0;

  const sasNum = Number.isFinite(Number(nilaiSas)) ? Number(nilaiSas) : 0;
  const basisMateri = validTps.length > 0 ? avgTp : sasNum;
  const totalBobot = (Number(bobotMateri) || 0) + (Number(bobotSas) || 0) || 100;

  const nilaiRapor = Math.round(
    (basisMateri * (Number(bobotMateri) || 60) + sasNum * (Number(bobotSas) || 40)) / totalBobot
  );

  let predikat = 'Perlu Bimbingan';
  if (nilaiRapor >= 90) predikat = 'Sangat Baik';
  else if (nilaiRapor >= 80) predikat = 'Baik';
  else if (nilaiRapor >= 75) predikat = 'Cukup';

  let deskripsi = '';
  if (validTps.length > 0) {
    const sorted = [...validTps].sort((a, b) => b.nilai - a.nilai);
    const tertinggi = sorted[0];
    const terendah = sorted[sorted.length - 1];

    const kalimatTinggi = `${namaSiswa} menunjukkan penguasaan sangat baik dalam ${tertinggi.deskripsi_tp.toLowerCase()} (${tertinggi.nilai})`;
    const kalimatRendah =
      validTps.length > 1 && terendah.id !== tertinggi.id
        ? `, serta perlu bimbingan dan pendampingan pada ${terendah.deskripsi_tp.toLowerCase()} (${terendah.nilai})`
        : '';

    deskripsi = `${kalimatTinggi}${kalimatRendah}.`;
  } else {
    deskripsi = `${namaSiswa} mencapai nilai akhir ${nilaiRapor} (${predikat}) pada mata pelajaran ini.`;
  }

  return {
    rata_rata_tp: avgTp,
    nilai_sas: sasNum,
    nilai_rapor: Math.max(0, Math.min(100, nilaiRapor)),
    predikat,
    deskripsi_capaian: deskripsi,
  };
}

/**
 * Mencari skor CBT terbaik/terbaru dari tabel `submissions` & `exams`
 * berdasarkan kecocokan nama mapel dan/atau kelas rombel siswa.
 */
export function cariNilaiCbtSiswa({ student, mapelNama, rombelNama, exams = [], submissions = [] }) {
  if (!student?.id || !Array.isArray(submissions) || submissions.length === 0) {
    return null;
  }

  const mapelLower = String(mapelNama || '').toLowerCase().trim();
  const rombelLower = String(rombelNama || student.class_name || '').toLowerCase().trim();
  const examMap = new Map((exams || []).map((ex) => [ex.id, ex]));

  const kandidat = submissions
    .filter((sub) => String(sub.student_id) === String(student.id))
    .map((sub) => {
      const ex = examMap.get(sub.exam_id);
      const exSubject = String(ex?.subject || ex?.title || '').toLowerCase();
      const exClass = String(ex?.target_class || '').toLowerCase();

      const matchMapel = mapelLower
        ? exSubject.includes(mapelLower) || mapelLower.includes(exSubject.split(' ')[0] || '___')
        : true;
      const matchKelas = rombelLower && exClass ? exClass.includes(rombelLower) : true;

      const score =
        sub.total_score !== null && sub.total_score !== undefined
          ? Number(sub.total_score)
          : (Number(sub.pg_score) || 0) + (Number(sub.essay_score) || 0);

      return {
        submission: sub,
        exam: ex,
        score: Number.isFinite(score) ? score : 0,
        scorePriority: (matchMapel ? 2 : 0) + (matchKelas ? 1 : 0),
        submittedAt: new Date(sub.submitted_at || 0).getTime(),
      };
    })
    .filter((item) => item.scorePriority >= 2)
    .sort((a, b) => b.scorePriority - a.scorePriority || b.submittedAt - a.submittedAt);

  if (kandidat.length === 0) return null;

  return {
    nilai: Number(kandidat[0].score.toFixed(2)),
    examId: kandidat[0].exam?.id || kandidat[0].submission?.exam_id || null,
    examTitle: kandidat[0].exam?.title || kandidat[0].exam?.subject || 'Ujian CBT',
  };
}

/**
 * Export array of objects ke file Excel (.xlsx)
 */
export function exportRowsToExcel(rows, fileName = 'rekap-rdm.xlsx', sheetName = 'Rekap Nilai') {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, fileName);
}

/**
 * Membaca file Excel (.xlsx / .csv) menjadi array objek baris pertama
 */
export async function parseExcelFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json(worksheet, { defval: '' });
}
