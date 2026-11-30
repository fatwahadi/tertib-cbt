import React, { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import {
  Calendar, Activity, KeyRound, Award, Eye, RefreshCw,
  FileSpreadsheet, Printer
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import TabButton from '../common/TabButton';

export default function PrincipalDashboard({ currentUser, users, exams, submissions, schedules = [], showToast }) {
  const [tab, setTab] = useState('schedules'); // schedules | live | tokens | grades

  // Filter Jadwal (WAJIB pilih Tanggal terlebih dahulu: '')
  const [scheduleDateFilter, setScheduleDateFilter] = useState('');
  const [scheduleDayFilter, setScheduleDayFilter] = useState('ALL');

  // Filter Token Paket Soal (WAJIB pilih Kelas atau Mapel terlebih dahulu: '')
  const [tokenClassFilter, setTokenClassFilter] = useState('');
  const [tokenSubjectFilter, setTokenSubjectFilter] = useState('');

  // Filter Nilai (WAJIB pilih Kelas terlebih dahulu: '')
  const [gradeClassFilter, setGradeClassFilter] = useState('');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');
  const [gradeExamFilter, setGradeExamFilter] = useState('ALL');
  const [reportClassFilter, setReportClassFilter] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  // Live Monitoring (Mode Lihat Saja)
  const [liveExamFilter, setLiveExamFilter] = useState('ALL');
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

  // ==================== LIHAT NILAI (WAJIB PILIH KELAS) ====================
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

  const availableGradeClassExams = isGradeClassSelected
    ? exams.filter((ex) => {
        const target = String(ex.target_class || '').toUpperCase();
        const tokens = target.split(/[,;/\s]+/).filter(Boolean);
        const matchesClass = target === gradeClassFilter || tokens.includes(gradeClassFilter);
        if (!matchesClass) return false;
        if (gradeSubjectFilter !== 'ALL' && ex.subject !== gradeSubjectFilter) return false;
        return true;
      })
    : [];

  const filteredGradeSubmissions = isGradeClassSelected
    ? submissions.filter((sub) => {
        const stu = users.find((u) => String(u.id) === String(sub.student_id));
        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
        const stuCls = String(stu?.class_name || '').trim().toUpperCase();
        if (stuCls !== gradeClassFilter) return false;
        if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
        if (gradeExamFilter !== 'ALL' && String(sub.exam_id) !== String(gradeExamFilter)) return false;
        return true;
      })
    : [];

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
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${stu?.exam_number || stu?.username || '-'}</td>
            <td>${stu?.name || '-'}</td>
            <td style="text-align:center;">${stu?.class_name || '-'}</td>
            <td>${ex?.subject || '-'}</td>
            <td>${ex?.title || '-'}</td>
            <td style="text-align:center; font-weight:bold;">${sub.total_score}</td>
            <td style="text-align:center;">${sub.is_essay_graded ? 'Final' : 'Sementara'}</td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Rekap Nilai Ujian - Kepala Sekolah</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          .header { text-align: center; border-bottom: 3px double #1e293b; padding-bottom: 10px; margin-bottom: 18px; }
          .header h1 { margin: 0; font-size: 18px; text-transform: uppercase; }
          .header p { margin: 4px 0 0 0; font-size: 12px; color: #475569; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>MTs Subanul Yaum</h1>
          <p>Laporan Rekapitulasi Nilai Ujian Online (Kelas: ${gradeClassFilter} | Mapel: ${gradeSubjectFilter})</p>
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

  const handlePrintStudentReportPDF = (studentId) => {
    const stu = users.find((u) => u.id === studentId);
    if (!stu) return;
    const studentSubs = submissions.filter((s) => s.student_id === stu.id);
    if (studentSubs.length === 0) {
      showToast('Siswa ini belum memiliki riwayat ujian yang dikumpulkan.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser.', 'error');
      return;
    }

    const avgScore = Math.round(
      studentSubs.reduce((acc, cur) => acc + (Number(cur.total_score) || 0), 0) / studentSubs.length
    );

    const rowsHtml = studentSubs
      .map((sub, idx) => {
        const ex = exams.find((e) => e.id === sub.exam_id);
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${ex?.subject || '-'}</td>
            <td>${ex?.title || '-'}</td>
            <td style="text-align:center;">${sub.pg_score}</td>
            <td style="text-align:center;">${sub.essay_score}</td>
            <td style="text-align:center; font-weight:bold;">${sub.total_score}</td>
            <td style="text-align:center;">${sub.is_essay_graded ? 'Final' : 'Sementara'}</td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Rapor Nilai Ujian - ${stu.name}</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 28px; color: #1e293b; }
          .header { text-align: center; border-bottom: 3px double #1e293b; padding-bottom: 12px; margin-bottom: 20px; }
          .header h1 { margin: 0; font-size: 18px; text-transform: uppercase; }
          .meta { width: 100%; margin-bottom: 18px; font-size: 13px; }
          table.grades { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px; }
          table.grades th, table.grades td { border: 1px solid #94a3b8; padding: 8px; }
          table.grades th { background: #f1f5f9; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 30px; }
          .sign { text-align: center; width: 220px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>MTs Subanul Yaum</h1>
          <p>Laporan Hasil Evaluasi / Ujian Online Siswa</p>
        </div>
        <table class="meta">
          <tr>
            <td><strong>Nama Siswa</strong>: ${stu.name}</td>
            <td><strong>Kelas</strong>: ${stu.class_name || '-'}</td>
          </tr>
          <tr>
            <td><strong>No. Peserta / NISN</strong>: ${stu.exam_number || stu.username}</td>
            <td><strong>Tanggal Cetak</strong>: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'long' })}</td>
          </tr>
        </table>
        <table class="grades">
          <thead>
            <tr>
              <th>No</th>
              <th>Mata Pelajaran</th>
              <th>Judul Ujian</th>
              <th>Skor Auto</th>
              <th>Skor Esai</th>
              <th>Nilai Akhir</th>
              <th>Keterangan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="text-align:right; font-size:14px;">Rata-Rata Nilai: <strong>${avgScore}</strong></p>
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

  const filteredLiveSessions = liveSessions.filter((s) =>
    liveExamFilter === 'ALL' ? true : s.exam_id === liveExamFilter
  );

  return (
    <div className="space-y-6">
      <div className="bg-indigo-900 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5">
          <Eye className="w-5 h-5 text-amber-300 shrink-0" />
          <div>
            <p className="font-bold text-sm">Mode Monitoring Kepala Sekolah (Hanya Lihat & Cetak Laporan)</p>
            <p className="text-xs text-indigo-200">
              Pantau jadwal ujian, aktivitas peserta secara langsung, token soal, dan rekapitulasi nilai.
            </p>
          </div>
        </div>
      </div>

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
          label={`Lihat Nilai (${submissions.length})`}
        />
      </div>

      {/* TAB 1: JADWAL UJIAN (WAJIB PILIH TANGGAL TERLEBIH DAHULU) */}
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

      {/* TAB 2: LIVE MONITORING (READ ONLY) */}
      {tab === 'live' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <select
                value={liveExamFilter}
                onChange={(e) => setLiveExamFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
              >
                <option value="ALL">Semua Paket Ujian Aktif</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.target_class})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={loadingLive}
              onClick={fetchLiveSessions}
              className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold inline-flex items-center gap-1.5"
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
                    <th className="px-4 py-3">Ujian</th>
                    <th className="px-4 py-3">Progres Jawaban</th>
                    <th className="px-4 py-3">Sisa Waktu</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLiveSessions.map((sess) => {
                    const ex = exams.find((e) => e.id === sess.exam_id);
                    const mins = Math.floor((sess.remaining_seconds || 0) / 60);
                    return (
                      <tr key={sess.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-800">{sess.student_name}</p>
                          <p className="text-slate-500">{sess.class_name}</p>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">{ex?.title || '-'}</td>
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
                        Belum ada aktivitas sesi ujian yang tercatat.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TOKEN PAKET SOAL (WAJIB PILIH KELAS ATAU MAPEL TERLEBIH DAHULU) */}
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

      {/* TAB 4: LIHAT NILAI & CETAK PDF (WAJIB PILIH KELAS TERLEBIH DAHULU) */}
      {tab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Rekap Nilai Seluruh Mata Pelajaran</h2>
                <p className="text-xs text-slate-500">Pilih kelas terlebih dahulu untuk menampilkan rekap nilai siswa.</p>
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
                    setGradeExamFilter('ALL');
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
                  onChange={(e) => {
                    setGradeSubjectFilter(e.target.value);
                    setGradeExamFilter('ALL');
                  }}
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
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">3. Filter Paket Ujian</label>
                <select
                  disabled={!isGradeClassSelected}
                  value={gradeExamFilter}
                  onChange={(e) => setGradeExamFilter(e.target.value)}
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
                      <option value="ALL">Semua Paket Ujian</option>
                      {availableGradeClassExams.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {ex.title} ({ex.target_class})
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>
            </div>
          </div>

          <div className="bg-indigo-50/70 border border-indigo-200 p-4 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-indigo-950 text-sm flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-indigo-600" />
                <span>Cetak Rapor Nilai Per Siswa (PDF)</span>
              </h3>
              <p className="text-xs text-indigo-700 mt-0.5">Cetak lembar hasil ujian individu siswa untuk seluruh mata pelajaran.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reportClassFilter}
                onChange={(e) => {
                  setReportClassFilter(e.target.value);
                  setReportStudentId('');
                }}
                className="px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-bold text-slate-700"
              >
                <option value="">-- Pilih Kelas --</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>

              <select
                value={reportStudentId}
                onChange={(e) => setReportStudentId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-bold text-slate-700 min-w-[180px]"
              >
                <option value="">-- Pilih Nama Siswa --</option>
                {users
                  .filter((u) => u.role === 'siswa' && (!reportClassFilter || u.class_name === reportClassFilter))
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.name} ({stu.class_name})
                    </option>
                  ))}
              </select>

              <button
                type="button"
                disabled={!reportStudentId}
                onClick={() => handlePrintStudentReportPDF(reportStudentId)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak PDF Siswa</span>
              </button>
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
                Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> di atas untuk memuat daftar nilai siswa kelas tersebut.
              </p>
            </div>
          ) : (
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
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredGradeSubmissions.map((sub) => {
                      const stu = users.find((u) => u.id === sub.student_id);
                      const ex = exams.find((e) => e.id === sub.exam_id);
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
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => handlePrintStudentReportPDF(sub.student_id)}
                              className="p-1.5 bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 rounded-lg"
                              title="Cetak PDF Rapor Siswa"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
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
          )}
        </div>
      )}
    </div>
  );
}
