import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Calendar, Activity, KeyRound, Award, Eye, RefreshCw,
  FileSpreadsheet, Printer, FileText, Users, BookOpen,
  AlertTriangle, TrendingUp
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import TabButton from '../common/TabButton';
import BeritaAcaraAttendancePanel from '../shared/BeritaAcaraAttendancePanel';
import GradeAnalyticsPanel from '../shared/GradeAnalyticsPanel';

export default function PrincipalDashboard({ currentUser, users, exams, submissions, schedules = [], showToast }) {
  const [tab, setTab] = useState('schedules'); // schedules | live | tokens | grades | berita_acara

  // Filter Jadwal (WAJIB pilih Tanggal terlebih dahulu: '')
  const [scheduleDateFilter, setScheduleDateFilter] = useState('');
  const [scheduleDayFilter, setScheduleDayFilter] = useState('ALL');

  // Filter Token Paket Soal (WAJIB pilih Kelas atau Mapel terlebih dahulu: '')
  const [tokenClassFilter, setTokenClassFilter] = useState('');
  const [tokenSubjectFilter, setTokenSubjectFilter] = useState('');

  // Filter Nilai & KKM Analisis (WAJIB pilih Kelas terlebih dahulu: '')
  const [gradeClassFilter, setGradeClassFilter] = useState('');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');
  const [kkmThreshold, setKkmThreshold] = useState(75);

  // Live Monitoring (Filter berdasarkan Mata Pelajaran & Kelas saja)
  const [liveSubjectFilter, setLiveSubjectFilter] = useState('ALL');
  const [liveClassFilter, setLiveClassFilter] = useState('ALL');
  const [liveSessions, setLiveSessions] = useState([]);
  const [loadingLive, setLoadingLive] = useState(false);

  const fetchLiveSessions = useCallback(async () => {
    setLoadingLive(true);
    try {
      const { data } = await supabase
        .from('exam_sessions')
        .select('*')
        .order('last_active', { ascending: false });
      if (data) setLiveSessions(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingLive(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'live') {
      fetchLiveSessions();
      const timer = setInterval(fetchLiveSessions, 15000);
      return () => clearInterval(timer);
    }
  }, [tab, fetchLiveSessions]);

  // ==================== RINGKASAN STATISTIK MAKRO (KPI CARDS) ====================
  const executiveStats = useMemo(() => {
    const totalStudents = users.filter((u) => u.role === 'siswa').length;
    const totalTeachers = users.filter((u) => u.role === 'guru').length;
    const totalExams = exams.length;
    const totalSchedules = schedules.length;
    const terminatedCount = submissions.filter((s) => s.status === 'terminated').length;
    const validScores = submissions
      .map((s) => Number(s.total_score))
      .filter((n) => Number.isFinite(n));
    const avgScore =
      validScores.length > 0
        ? (validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(1)
        : '0.0';

    return {
      totalStudents,
      totalTeachers,
      totalExams,
      totalSchedules,
      terminatedCount,
      totalSubmissions: submissions.length,
      avgScore,
    };
  }, [users, exams, schedules, submissions]);

  const formatIndoDate = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const getDayName = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('id-ID', { weekday: 'long' });
  };

  // ==================== JADWAL UJIAN (WAJIB PILIH TANGGAL) ====================
  const availableScheduleDates = [...new Set(schedules.map((s) => s.exam_date).filter(Boolean))].sort();
  const availableScheduleDays = [...new Set(schedules.map((s) => getDayName(s.exam_date)).filter(Boolean))];
  const isScheduleFilterSelected = Boolean(scheduleDateFilter);

  const filteredSchedules = isScheduleFilterSelected
    ? schedules.filter((sch) => {
        if (scheduleDateFilter !== 'ALL' && sch.exam_date !== scheduleDateFilter) return false;
        if (scheduleDayFilter !== 'ALL' && getDayName(sch.exam_date) !== scheduleDayFilter) return false;
        return true;
      })
    : [];

  // ==================== TOKEN PAKET SOAL (WAJIB PILIH KELAS ATAU MAPEL) ====================
  const availableTokenClasses = [...new Set(exams.map((e) => e.target_class).filter(Boolean))].sort();
  const availableSubjects = [...new Set(exams.map((e) => e.subject).filter(Boolean))].sort();
  const isTokenFilterSelected = Boolean(tokenClassFilter || tokenSubjectFilter);

  const filteredExams = isTokenFilterSelected
    ? exams.filter((ex) => {
        if (tokenClassFilter && tokenClassFilter !== 'ALL' && ex.target_class !== tokenClassFilter) return false;
        if (tokenSubjectFilter && tokenSubjectFilter !== 'ALL' && ex.subject !== tokenSubjectFilter) return false;
        return true;
      })
    : [];

  // ==================== LIHAT NILAI & ANALISIS PER KELAS/MAPEL (WAJIB PILIH KELAS) ====================
  const availableClasses = [...new Set(users.filter((u) => u.role === 'siswa').map((u) => u.class_name).filter(Boolean))].sort();
  const isGradeClassSelected = Boolean(gradeClassFilter);

  const availableGradeClassSubjects = isGradeClassSelected
    ? [
        ...new Set(
          submissions
            .filter((sub) => {
              const stu = users.find((u) => String(u.id) === String(sub.student_id));
              return String(stu?.class_name || '').trim().toUpperCase() === gradeClassFilter;
            })
            .map((sub) => exams.find((e) => String(e.id) === String(sub.exam_id))?.subject)
            .filter(Boolean)
        ),
      ].sort()
    : [];

  const filteredGradeSubmissions = isGradeClassSelected
    ? submissions.filter((sub) => {
        const stu = users.find((u) => String(u.id) === String(sub.student_id));
        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
        const stuCls = String(stu?.class_name || '').trim().toUpperCase();
        if (stuCls !== gradeClassFilter) return false;
        if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
        return true;
      })
    : [];

  const gradeAnalysis = useMemo(() => {
    if (filteredGradeSubmissions.length === 0) {
      return { count: 0, avg: 0, highest: 0, lowest: 0, passedCount: 0, passRate: 0 };
    }
    const scores = filteredGradeSubmissions.map((s) => Number(s.total_score) || 0);
    const total = scores.reduce((a, b) => a + b, 0);
    const avg = Number((total / scores.length).toFixed(1));
    const highest = Math.max(...scores);
    const lowest = Math.min(...scores);
    const passedCount = scores.filter((sc) => sc >= Number(kkmThreshold || 0)).length;
    const passRate = Math.round((passedCount / scores.length) * 100);

    return { count: scores.length, avg, highest, lowest, passedCount, passRate };
  }, [filteredGradeSubmissions, kkmThreshold]);

  const exportGradesToExcel = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mengunduh rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih.', 'error');
      return;
    }

    const sortedList = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => u.id === a.student_id);
      const stuB = users.find((u) => u.id === b.student_id);
      const clsCompare = (stuA?.class_name || '').localeCompare(stuB?.class_name || '');
      if (clsCompare !== 0) return clsCompare;
      return (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rows = sortedList.map((sub, idx) => {
      const stu = users.find((u) => u.id === sub.student_id);
      const ex = exams.find((e) => e.id === sub.exam_id);
      const isPassed = (Number(sub.total_score) || 0) >= Number(kkmThreshold || 0);
      return {
        No: idx + 1,
        No_Peserta: stu?.exam_number || '-',
        NISN_Username: stu?.username || '-',
        Nama_Siswa: stu?.name || '-',
        Kelas: stu?.class_name || '-',
        Mata_Pelajaran: ex?.subject || '-',
        Judul_Ujian: ex?.title || '-',
        Skor_Auto: sub.pg_score,
        Skor_Esai: sub.essay_score,
        Nilai_Akhir: sub.total_score,
        Keterangan_KKM: isPassed ? `Tuntas (>= ${kkmThreshold})` : `Belum Tuntas (< ${kkmThreshold})`,
        Status_Nilai: sub.is_essay_graded ? 'Final' : 'Sementara',
        Status_Ujian: sub.status === 'terminated' ? 'Dihentikan (Pelanggaran)' : 'Selesai',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai_Kepsek');
    XLSX.writeFile(wb, `Rekap_Nilai_Ujian_${gradeClassFilter}_${gradeSubjectFilter}.xlsx`);
    showToast(`Berhasil mengunduh ${rows.length} data nilai.`);
  };

  const handlePrintClassGradesPDF = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mencetak PDF rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter saat ini untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const sorted = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => u.id === a.student_id);
      const stuB = users.find((u) => u.id === b.student_id);
      return (stuA?.class_name || '').localeCompare(stuB?.class_name || '') || (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rowsHtml = sorted
      .map((sub, idx) => {
        const stu = users.find((u) => u.id === sub.student_id);
        const ex = exams.find((e) => e.id === sub.exam_id);
        const isPassed = (Number(sub.total_score) || 0) >= Number(kkmThreshold || 0);
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${stu?.exam_number || stu?.username || '-'}</td>
            <td>${stu?.name || '-'}</td>
            <td style="text-align:center;">${stu?.class_name || '-'}</td>
            <td>${ex?.subject || '-'}</td>
            <td>${ex?.title || '-'}</td>
            <td style="text-align:center; font-weight:bold;">${sub.total_score}</td>
            <td style="text-align:center; color:${isPassed ? '#047857' : '#be123c'}; font-weight:bold;">
              ${isPassed ? 'Tuntas' : 'Remidi'}
            </td>
            <td style="text-align:center;">${sub.is_essay_graded ? 'Final' : 'Sementara'}</td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Rekap Nilai Ujian - Kepala Madrasah</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          .header { text-align: center; border-bottom: 3px double #1e293b; padding-bottom: 10px; margin-bottom: 14px; }
          .header h1 { margin: 0; font-size: 18px; text-transform: uppercase; }
          .header p { margin: 4px 0 0 0; font-size: 12px; color: #475569; }
          .stats-box {
            display: flex;
            justify-content: space-between;
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            padding: 8px 14px;
            margin-bottom: 14px;
            font-size: 11.5px;
          }
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>MTS SUBANUL YAUM</h1>
          <p>Laporan Rekapitulasi Nilai Ujian Online (Kelas: ${gradeClassFilter} | Mapel: ${gradeSubjectFilter} | KKM: ${kkmThreshold})</p>
        </div>
        <div class="stats-box">
          <span>Jumlah Data: <strong>${gradeAnalysis.count}</strong></span>
          <span>Rata-Rata: <strong>${gradeAnalysis.avg}</strong></span>
          <span>Tertinggi: <strong>${gradeAnalysis.highest}</strong></span>
          <span>Terendah: <strong>${gradeAnalysis.lowest}</strong></span>
          <span>Ketuntasan: <strong>${gradeAnalysis.passedCount}/${gradeAnalysis.count} (${gradeAnalysis.passRate}%)</strong></span>
        </div>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>No. Peserta</th>
              <th>Nama Siswa</th>
              <th>Kelas</th>
              <th>Mata Pelajaran</th>
              <th>Judul Ujian</th>
              <th>Nilai</th>
              <th>KKM (${kkmThreshold})</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">
          <div class="sign">
            <p>Mengetahui,<br/>Kepala Madrasah</p>
            <br/><br/><br/>
            <p><strong><u>${currentUser.name}</u></strong></p>
          </div>
        </div>
        <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // ==================== FILTER LIVE MONITORING (BERDASARKAN MAPEL & KELAS SAJA) ====================
  const availableLiveSubjects = useMemo(() => {
    const set = new Set();
    exams.forEach((ex) => {
      if (ex.subject) set.add(String(ex.subject).trim());
    });
    liveSessions.forEach((sess) => {
      const ex = exams.find((e) => String(e.id) === String(sess.exam_id));
      const subj = ex?.subject || sess.subject;
      if (subj) set.add(String(subj).trim());
    });
    return Array.from(set).sort();
  }, [exams, liveSessions]);

  const availableLiveClasses = useMemo(() => {
    const set = new Set();
    users.forEach((u) => {
      if (u.role === 'siswa' && u.class_name) {
        set.add(String(u.class_name).trim().toUpperCase());
      }
    });
    liveSessions.forEach((sess) => {
      if (sess.class_name) {
        set.add(String(sess.class_name).trim().toUpperCase());
      }
    });
    return Array.from(set).sort();
  }, [users, liveSessions]);

  const filteredLiveSessions = useMemo(() => {
    return liveSessions.filter((sess) => {
      const ex = exams.find((e) => String(e.id) === String(sess.exam_id));
      const sessionSubject = String(ex?.subject || sess.subject || '').trim();
      const sessionClass = String(sess.class_name || '').trim().toUpperCase();

      if (liveSubjectFilter !== 'ALL' && sessionSubject !== liveSubjectFilter) return false;
      if (liveClassFilter !== 'ALL' && sessionClass !== liveClassFilter) return false;
      return true;
    });
  }, [liveSessions, exams, liveSubjectFilter, liveClassFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-indigo-900 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5">
          <Eye className="w-5 h-5 text-amber-300 shrink-0" />
          <div>
            <p className="font-bold text-sm">Mode Monitoring Kepala Madrasah (Hanya Lihat & Cetak Laporan)</p>
            <p className="text-xs text-indigo-200">
              Pantau ringkasan statistik ujian, jadwal, aktivitas peserta secara langsung, grafik analisis nilai, dan berita acara.
            </p>
          </div>
        </div>
      </div>

      {/* 4 KARTU RINGKASAN STATISTIK EKSEKUTIF */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Total Peserta Ujian</p>
            <p className="text-xl font-extrabold text-slate-800">{executiveStats.totalStudents} Siswa</p>
            <p className="text-[11px] text-slate-400">{executiveStats.totalTeachers} Guru / Pengawas</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Paket Soal & Jadwal</p>
            <p className="text-xl font-extrabold text-slate-800">{executiveStats.totalExams} Paket Soal</p>
            <p className="text-[11px] text-slate-400">{executiveStats.totalSchedules} Hari Terjadwal</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Ujian Dihentikan</p>
            <p className="text-xl font-extrabold text-rose-600">{executiveStats.terminatedCount} Kasus</p>
            <p className="text-[11px] text-slate-400">Pelanggaran batas 3x keluar</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Rata-Rata Nilai Global</p>
            <p className="text-xl font-extrabold text-emerald-700">{executiveStats.avgScore}</p>
            <p className="text-[11px] text-slate-400">Dari {executiveStats.totalSubmissions} lembar masuk</p>
          </div>
        </div>
      </div>

      {/* NAVIGASI TAB */}
      <div className="flex overflow-x-auto gap-2 pb-1">
        <TabButton
          active={tab === 'schedules'}
          onClick={() => setTab('schedules')}
          icon={<Calendar className="w-4 h-4" />}
          label={`Jadwal Ujian (${schedules.length})`}
        />
        <TabButton
          active={tab === 'live'}
          onClick={() => setTab('live')}
          icon={<Activity className="w-4 h-4" />}
          label="Live Monitoring"
        />
        <TabButton
          active={tab === 'tokens'}
          onClick={() => setTab('tokens')}
          icon={<KeyRound className="w-4 h-4" />}
          label={`Token Paket Soal (${exams.length})`}
        />
        <TabButton
          active={tab === 'grades'}
          onClick={() => setTab('grades')}
          icon={<Award className="w-4 h-4" />}
          label={`Lihat Nilai & Grafik (${submissions.length})`}
        />
        <TabButton
          active={tab === 'berita_acara'}
          onClick={() => setTab('berita_acara')}
          icon={<FileText className="w-4 h-4" />}
          label="Berita Acara & Absensi"
        />
      </div>

      {/* TAB 1: JADWAL UJIAN */}
      {tab === 'schedules' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Jadwal Pelaksanaan Ujian</h2>
              <p className="text-xs text-slate-500">
                Silakan pilih tanggal pelaksanaan ujian terlebih dahulu untuk memuat detail jadwal sesi dan pengawas.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  1. Pilih Tanggal Pelaksanaan (Wajib)
                </label>
                <select
                  value={scheduleDateFilter}
                  onChange={(e) => setScheduleDateFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                    !isScheduleFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Tanggal Ujian Terlebih Dahulu --</option>
                  {availableScheduleDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatIndoDate(dt)}
                    </option>
                  ))}
                  {availableScheduleDates.length > 0 && (
                    <option value="ALL">Tampilkan Semua Tanggal ({availableScheduleDates.length})</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">2. Filter Hari</label>
                <select
                  disabled={!isScheduleFilterSelected}
                  value={scheduleDayFilter}
                  onChange={(e) => setScheduleDayFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold ${
                    !isScheduleFilterSelected
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  {!isScheduleFilterSelected ? (
                    <option value="ALL">Pilih tanggal terlebih dahulu...</option>
                  ) : (
                    <>
                      <option value="ALL">Semua Hari</option>
                      {availableScheduleDays.map((day) => (
                        <option key={day} value={day}>
                          {day}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>
            </div>
          </div>

          {!isScheduleFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Tanggal Ujian Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Tanggal Ujian Terlebih Dahulu --"</strong> di atas untuk melihat rincian sesi, ruang, dan pengawas ujian.
              </p>
            </div>
          ) : (
            <>
              {filteredSchedules.map((sch) => (
                <div key={sch.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="bg-slate-800 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm">{formatIndoDate(sch.exam_date)}</span>
                    <span className="text-xs bg-white/15 px-2.5 py-1 rounded-lg">
                      {sch.sessions_per_day || (sch.slots || []).length} Sesi Ujian
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">Sesi & Waktu</th>
                          <th className="px-4 py-2.5">Mata Pelajaran</th>
                          <th className="px-4 py-2.5">Kelas</th>
                          <th className="px-4 py-2.5">Ruang</th>
                          <th className="px-4 py-2.5">Pengawas</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(sch.slots || []).map((slot, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-bold text-indigo-700">
                              Sesi {slot.session || i + 1} ({slot.start_time || '-'} - {slot.end_time || '-'})
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-800">{slot.subject || '-'}</td>
                            <td className="px-4 py-3">{slot.class_name || slot.target_class || '-'}</td>
                            <td className="px-4 py-3">{slot.room || '-'}</td>
                            <td className="px-4 py-3 font-medium text-slate-700">{slot.proctor_name || slot.teacher_name || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              {filteredSchedules.length === 0 && (
                <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
                  Belum ada jadwal ujian pada filter yang dipilih.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: LIVE MONITORING (FILTER MAPEL & KELAS SAJA) */}
      {tab === 'live' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-[260px]">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Filter Mata Pelajaran</label>
                <select
                  value={liveSubjectFilter}
                  onChange={(e) => setLiveSubjectFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Mata Pelajaran</option>
                  {availableLiveSubjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Filter Kelas</label>
                <select
                  value={liveClassFilter}
                  onChange={(e) => setLiveClassFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Kelas</option>
                  {availableLiveClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={loadingLive}
              onClick={fetchLiveSessions}
              className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLive ? 'animate-spin' : ''}`} />
              <span>{loadingLive ? 'Memuat...' : 'Segarkan Data'}</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Siswa & Kelas</th>
                    <th className="px-4 py-3">Mata Pelajaran & Ujian</th>
                    <th className="px-4 py-3">Progres Jawaban</th>
                    <th className="px-4 py-3">Sisa Waktu</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLiveSessions.map((sess) => {
                    const ex = exams.find((e) => String(e.id) === String(sess.exam_id));
                    const mins = Math.floor((sess.remaining_seconds || 0) / 60);
                    return (
                      <tr key={sess.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-800">{sess.student_name}</p>
                          <p className="text-slate-500 font-semibold">{sess.class_name || '-'}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-[11px] font-bold text-indigo-600 uppercase block">
                            {ex?.subject || sess.subject || '-'}
                          </span>
                          <span className="font-medium text-slate-700">{ex?.title || '-'}</span>
                        </td>
                        <td className="px-4 py-3 font-bold text-indigo-700">
                          {sess.answered_count || 0} / {sess.total_questions || 0} Soal
                        </td>
                        <td className="px-4 py-3 font-mono font-bold">{mins} Menit</td>
                        <td className="px-4 py-3">
                          {sess.status === 'working' ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold">
                              Sedang Mengerjakan
                            </span>
                          ) : sess.status === 'kicked' ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold">
                              Dihentikan
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
                              Selesai
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredLiveSessions.length === 0 && (
                    <tr>
                      <td colSpan="5" className="text-center py-8 text-slate-400">
                        Belum ada aktivitas sesi ujian pada filter mata pelajaran / kelas yang dipilih.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TOKEN PAKET SOAL */}
      {tab === 'tokens' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Daftar Token & Paket Soal Ujian</h2>
              <p className="text-xs text-slate-500">
                Silakan pilih kelas atau mata pelajaran terlebih dahulu untuk menampilkan paket ujian beserta tokennya.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  1. Pilih Kelas (Wajib)
                </label>
                <select
                  value={tokenClassFilter}
                  onChange={(e) => setTokenClassFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
                  {availableTokenClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                  {availableTokenClasses.length > 0 && (
                    <option value="ALL">Tampilkan Semua Kelas ({exams.length})</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  2. Atau Pilih Mata Pelajaran
                </label>
                <select
                  value={tokenSubjectFilter}
                  onChange={(e) => setTokenSubjectFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {availableSubjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                  {availableSubjects.length > 0 && (
                    <option value="ALL">Semua Mata Pelajaran</option>
                  )}
                </select>
              </div>
            </div>
          </div>

          {!isTokenFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <KeyRound className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Kelas atau Mata Pelajaran Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> atau <strong>"-- Pilih Mata Pelajaran --"</strong> di atas untuk melihat daftar paket soal dan token ujian.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredExams.map((ex) => {
                const teacher = users.find((u) => u.id === ex.teacher_id);
                return (
                  <div key={ex.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-3">
                    <div>
                      <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg">
                        Kelas {ex.target_class} • {ex.subject}
                      </span>
                      <h3 className="font-bold text-slate-800 text-base mt-1.5">{ex.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Guru: {teacher?.name || '-'} • {ex.duration_minutes} Menit • {ex.questions?.length || 0} Soal
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Token Soal</span>
                      <span className="px-3.5 py-1.5 bg-amber-100 border border-amber-300 text-amber-950 font-mono font-extrabold rounded-xl text-base tracking-widest">
                        {ex.token}
                      </span>
                    </div>
                  </div>
                );
              })}
              {filteredExams.length === 0 && (
                <div className="col-span-full bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
                  Tidak ada paket ujian / token pada filter yang dipilih.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: LIHAT NILAI, GRAFIK ANALISIS & CETAK PDF */}
      {tab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Rekap & Grafik Analisis Nilai Ujian</h2>
                <p className="text-xs text-slate-500">Pilih kelas terlebih dahulu untuk menampilkan statistik grafik & rekap nilai siswa.</p>
              </div>
              {isGradeClassSelected && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handlePrintClassGradesPDF}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF Rekap</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportGradesToExcel}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Download Excel ({filteredGradeSubmissions.length})</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  1. Pilih Kelas Tujuan (Wajib)
                </label>
                <select
                  value={gradeClassFilter}
                  onChange={(e) => {
                    setGradeClassFilter(e.target.value);
                    setGradeSubjectFilter('ALL');
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                    !isGradeClassSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">2. Filter Mata Pelajaran</label>
                <select
                  disabled={!isGradeClassSelected}
                  value={gradeSubjectFilter}
                  onChange={(e) => setGradeSubjectFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold ${
                    !isGradeClassSelected
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  {!isGradeClassSelected ? (
                    <option value="ALL">Pilih kelas terlebih dahulu...</option>
                  ) : (
                    <>
                      <option value="ALL">Semua Mata Pelajaran (Kelas {gradeClassFilter})</option>
                      {availableGradeClassSubjects.map((subj) => (
                        <option key={subj} value={subj}>
                          {subj}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  3. Standar KKM Ketuntasan
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  disabled={!isGradeClassSelected}
                  value={kkmThreshold}
                  onChange={(e) => setKkmThreshold(Number(e.target.value) || 0)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold ${
                    !isGradeClassSelected
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'border-slate-300 text-indigo-700 bg-white'
                  }`}
                />
              </div>
            </div>
          </div>

          {!isGradeClassSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Award className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Kelas Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> di atas untuk memuat grafik analisis dan daftar nilai siswa kelas tersebut.
              </p>
            </div>
          ) : (
            <>
              {/* KOMPONEN GRAFIK SEBARAN NILAI & PERBANDINGAN ANTAR KELAS */}
              <GradeAnalyticsPanel
                filteredSubmissions={filteredGradeSubmissions}
                allSubmissions={submissions}
                users={users}
                exams={exams}
                selectedClass={gradeClassFilter}
                selectedSubject={gradeSubjectFilter}
                kkm={kkmThreshold}
              />

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                      <tr>
                        <th className="px-4 py-3">Siswa & No. Peserta</th>
                        <th className="px-4 py-3">Kelas</th>
                        <th className="px-4 py-3">Mata Pelajaran & Ujian</th>
                        <th className="px-4 py-3">Skor Auto / Esai</th>
                        <th className="px-4 py-3">Nilai Akhir</th>
                        <th className="px-4 py-3">Ketuntasan</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredGradeSubmissions.map((sub) => {
                        const stu = users.find((u) => u.id === sub.student_id);
                        const ex = exams.find((e) => e.id === sub.exam_id);
                        const isPassed = (Number(sub.total_score) || 0) >= Number(kkmThreshold || 0);
                        return (
                          <tr key={sub.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3.5">
                              <p className="font-bold text-slate-800">{stu?.name || '-'}</p>
                              <p className="text-[11px] text-slate-500">No. Peserta: {stu?.exam_number || stu?.username || '-'}</p>
                            </td>
                            <td className="px-4 py-3.5 text-xs font-bold text-slate-700">{stu?.class_name || '-'}</td>
                            <td className="px-4 py-3.5">
                              <span className="text-[11px] font-bold text-indigo-600 uppercase block">{ex?.subject}</span>
                              <span className="text-slate-700 text-xs">{ex?.title}</span>
                            </td>
                            <td className="px-4 py-3.5 text-xs">
                              Auto: <b>{sub.pg_score}</b> | Esai: <b>{sub.essay_score}</b>
                            </td>
                            <td className="px-4 py-3.5 font-extrabold text-indigo-700 text-base">{sub.total_score}</td>
                            <td className="px-4 py-3.5">
                              {isPassed ? (
                                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[11px] font-bold">
                                  Tuntas
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[11px] font-bold">
                                  Remidi
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              {sub.is_essay_graded ? (
                                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full text-[11px] font-bold">
                                  Final
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[11px] font-bold">
                                  Sementara
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredGradeSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="7" className="text-center py-8 text-slate-400">
                            Tidak ada data nilai ujian pada kelas <b>{gradeClassFilter}</b> dengan filter yang dipilih.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: BERITA ACARA & ABSENSI PESERTA */}
      {tab === 'berita_acara' && (
        <BeritaAcaraAttendancePanel
          exams={exams}
          users={users}
          submissions={submissions}
          schedules={schedules}
          defaultProctorName={currentUser?.name || 'Kepala Madrasah'}
          showToast={showToast}
        />
      )}
    </div>
  );
}
