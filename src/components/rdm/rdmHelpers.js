import * as XLSX from 'xlsx';

// Palet warna disamakan dengan web app ujian (Slate & Indigo)
export const RDM_THEME = {
  canvas: '#F8FAFC',
  card: '#FFFFFF',
  surfaceSoft: '#F1F5F9',
  border: '#E2E8F0',
  primaryDark: '#1E1B4B',
  primary: '#4338CA',
  primaryHover: '#3730A3',
  primarySoft: '#EEF2FF',
  primaryBorder: '#C7D2FE',
  sageBg: '#DCFCE7',
  sageText: '#15803D',
  amberBg: '#FEF3C7',
  amberText: '#B45309',
  roseBg: '#FFE4E6',
  roseText: '#BE123C',
};

const MAPEL_ALIASES = {
  mtk: ['matematika', 'mtk'],
  matematika: ['matematika', 'mtk'],
  ipa: ['ipa', 'ilmu pengetahuan alam', 'sains'],
  ips: ['ips', 'ilmu pengetahuan sosial'],
  bin: ['bahasa indonesia', 'b indonesia', 'bindo', 'bin'],
  'bahasa indonesia': ['bahasa indonesia', 'b indonesia', 'bindo', 'bin'],
  big: ['bahasa inggris', 'b inggris', 'bing', 'big'],
  'bahasa inggris': ['bahasa inggris', 'b inggris', 'bing', 'big'],
  pjok: ['pjok', 'penjas', 'penjaskes', 'olahraga'],
  penjas: ['pjok', 'penjas', 'penjaskes', 'olahraga'],
  pkn: ['pkn', 'ppkn', 'pendidikan pancasila', 'kewarganegaraan'],
  ppkn: ['pkn', 'ppkn', 'pendidikan pancasila', 'kewarganegaraan'],
};

function normalizeText(str = '') {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMapelMatched(rdmMapelName = '', examSubject = '') {
  const normRdm = normalizeText(rdmMapelName);
  const normExam = normalizeText(examSubject);
  if (!normRdm || !normExam) return false;

  if (normRdm === normExam || normExam.includes(normRdm) || normRdm.includes(normExam)) {
    return true;
  }

  const rdmAliases = MAPEL_ALIASES[normRdm] || [normRdm];
  const examAliases = MAPEL_ALIASES[normExam] || [normExam];

  return rdmAliases.some((a) =>
    examAliases.some((b) => a === b || b.includes(a) || a.includes(b))
  );
}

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
 * Mengambil nilai ujian CBT langsung dari mapel ujian (`exam.subject`)
 * pada tabel `submissions` & `exams` untuk siswa tertentu.
 */
export function cariNilaiCbtSiswa({ student, mapelNama, rombelNama, exams = [], submissions = [] }) {
  if (!student?.id || !Array.isArray(submissions) || submissions.length === 0) {
    return null;
  }

  const rombelNorm = normalizeText(rombelNama || student.class_name || '');
  const examMap = new Map((exams || []).map((ex) => [String(ex.id), ex]));

  const kandidat = submissions
    .filter((sub) => String(sub.student_id) === String(student.id))
    .map((sub) => {
      const ex = examMap.get(String(sub.exam_id));
      const examSubject = ex?.subject || '';
      const examClassNorm = normalizeText(ex?.target_class || '');

      const mapelMatch = isMapelMatched(mapelNama, examSubject);
      const classMatch = rombelNorm && examClassNorm ? examClassNorm.includes(rombelNorm) : false;

      const score =
        sub.total_score !== null && sub.total_score !== undefined
          ? Number(sub.total_score)
          : (Number(sub.pg_score) || 0) + (Number(sub.essay_score) || 0);

      return {
        submission: sub,
        exam: ex,
        score: Number.isFinite(score) ? score : 0,
        mapelMatch,
        priority: (mapelMatch ? 10 : 0) + (classMatch ? 2 : 0),
        submittedAt: new Date(sub.submitted_at || 0).getTime(),
      };
    })
    .filter((item) => item.mapelMatch)
    .sort((a, b) => b.priority - a.priority || b.submittedAt - a.submittedAt);

  if (kandidat.length === 0) return null;

  return {
    nilai: Number(kandidat[0].score.toFixed(2)),
    examId: kandidat[0].exam?.id || kandidat[0].submission?.exam_id || null,
    examSubject: kandidat[0].exam?.subject || mapelNama || 'Mapel Ujian',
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
