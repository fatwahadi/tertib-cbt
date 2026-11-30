import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { FileText, RefreshCw, FileSpreadsheet, Printer, Filter, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export default function BeritaAcaraAttendancePanel({
  exams = [],
  users = [],
  submissions = [],
  schedules = [],
  defaultProctorName = '',
  showToast,
}) {
  const [selectedClass, setSelectedClass] = useState(''); // Wajib pilih kelas dulu!
  const [selectedExamId, setSelectedExamId] = useState('');
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Daftar kelas unik dari semua paket ujian yang tersedia
  const availableClasses = useMemo(() => {
    const set = new Set();
    (exams || []).forEach((ex) => {
      const raw = String(ex.target_class || '').trim().toUpperCase();
      if (!raw) return;
      raw.split(/[,;/]+/).forEach((part) => {
        const clean = part.trim();
        if (clean) set.add(clean);
      });
    });
    return Array.from(set).sort();
  }, [exams]);

  // Paket ujian yang sesuai dengan kelas yang dipilih
  const classExams = useMemo(() => {
    if (!selectedClass) return [];
    return (exams || []).filter((ex) => {
      const target = String(ex.target_class || '').toUpperCase();
      const tokens = target.split(/[,;/\s]+/).filter(Boolean);
      return target === selectedClass || tokens.includes(selectedClass);
    });
  }, [exams, selectedClass]);

  // Sinkronkan selectedExamId saat kelas berubah
  useEffect(() => {
    if (!selectedClass || classExams.length === 0) {
      setSelectedExamId('');
      return;
    }
    const stillValid = classExams.some((ex) => String(ex.id) === String(selectedExamId));
    if (!stillValid) {
      setSelectedExamId(classExams[0].id);
    }
  }, [selectedClass, classExams, selectedExamId]);

  const activeExam =
    selectedClass && selectedExamId
      ? classExams.find((e) => String(e.id) === String(selectedExamId))
      : null;

  const fetchSessions = useCallback(async () => {
    if (!selectedClass || !selectedExamId) {
      setSessions([]);
      return;
    }
    setLoadingSessions(true);
    try {
      const { data, error } = await supabase
        .from('exam_sessions')
        .select(
          'id, exam_id, student_id, student_name, class_name, answered_count, total_questions, remaining_seconds, extra_minutes, status, last_active, started_at'
        )
        .eq('exam_id', selectedExamId);

      if (!error && data) {
        const latestByStudent = {};
        data.forEach((row) => {
          const key = String(row.student_id);
          const prev = latestByStudent[key];
          if (!prev || new Date(row.last_active || 0) >= new Date(prev.last_active || 0)) {
            latestByStudent[key] = row;
          }
        });
        setSessions(Object.values(latestByStudent));
      }
    } catch (err) {
      console.error('Gagal mengambil sesi live:', err);
    } finally {
      setLoadingSessions(false);
    }
  }, [selectedClass, selectedExamId]);

  useEffect(() => {
    if (!selectedClass || !selectedExamId) {
      setSessions([]);
      return;
    }
    fetchSessions();
    const interval = setInterval(() => {
      fetchSessions();
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchSessions, selectedClass, selectedExamId]);

  const matchedScheduleSlot = (() => {
    if (!selectedExamId) return null;
    for (const sched of schedules) {
      const found = (sched.slots || []).find((sl) => String(sl.exam_id) === String(selectedExamId));
      if (found) {
        return { exam_date: sched.exam_date, ...found };
      }
    }
    return null;
  })();

  const [meta, setMeta] = useState({
    schoolName: 'MTs SUBANUL YAUM',
    examEvent: 'UJIAN BERBASIS KOMPUTER / SMARTPHONE',
    roomName: 'Ruang Ujian 01',
    examDate: new Date().toISOString().split('T')[0],
    startTime: '07:30',
    endTime: '09:00',
    proctorName: defaultProctorName || '',
    proctorNip: '',
    notes: 'Pelaksanaan ujian berjalan dengan tertib, aman, dan lancar.',
  });

  useEffect(() => {
    if (matchedScheduleSlot) {
      setMeta((prev) => ({
        ...prev,
        examDate: matchedScheduleSlot.exam_date || prev.examDate,
        startTime: matchedScheduleSlot.start_time || prev.startTime,
        endTime: matchedScheduleSlot.end_time || prev.endTime,
        proctorName: matchedScheduleSlot.proctor_name || prev.proctorName,
      }));
    } else if (defaultProctorName) {
      setMeta((prev) => ({
        ...prev,
        proctorName: prev.proctorName || defaultProctorName,
      }));
    }
  }, [selectedExamId, matchedScheduleSlot, defaultProctorName]);

  if (exams.length === 0) {
    return (
      <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
        Belum ada paket ujian yang tersedia untuk dibuatkan Berita Acara & Absensi.
      </div>
    );
  }

  const teacherObj = users.find((u) => String(u.id) === String(activeExam?.teacher_id));
  const targetStudents = activeExam
    ? users
        .filter(
          (u) =>
            u.role === 'siswa' &&
            String(u.class_name || '').trim().toUpperCase() ===
              String(selectedClass || activeExam.target_class || '').trim().toUpperCase()
        )
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    : [];

  const examSubmissions = activeExam
    ? submissions.filter((s) => String(s.exam_id) === String(selectedExamId))
    : [];

  const attendanceRows = targetStudents.map((stu, idx) => {
    const sub = examSubmissions.find((s) => String(s.student_id) === String(stu.id));
    const sess = sessions.find((s) => String(s.student_id) === String(stu.id));

    let statusCode = 'ALPA';
    let statusLabel = 'Tidak Hadir / Belum Login';
    let timeInfo = '-';
    let note = '-';

    if (sub && sub.status === 'terminated' && !sub.allow_retake) {
      statusCode = 'DIHENTIKAN';
      statusLabel = 'Hadir (Dihentikan Paksa)';
      timeInfo = sub.submitted_at
        ? new Date(sub.submitted_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : '-';
      note = `Pelanggaran ${sub.violations?.length || 3}x (${sub.termination_reason || 'Ketertiban'})`;
    } else if (sub && sub.status !== 'terminated') {
      statusCode = 'HADIR_SELESAI';
      statusLabel = 'Hadir (Selesai)';
      timeInfo = sub.submitted_at
        ? new Date(sub.submitted_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : '-';
      note =
        (sub.violations?.length || 0) > 0
          ? `Tercatat ${sub.violations.length}x peringatan`
          : 'Tertib / Normal';
    } else if (sub && sub.status === 'terminated' && sub.allow_retake) {
      statusCode = 'HADIR_PROSES';
      if (sess) {
        statusLabel = 'Hadir (Mengulang — Sedang Mengerjakan)';
        timeInfo = sess.started_at
          ? new Date(sess.started_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
          : 'Aktif';
        note = `Ujian Ulang • Terjawab ${sess.answered_count || 0}/${activeExam?.questions?.length || 0} soal`;
      } else {
        statusLabel = 'Hadir (Sedang Proses Ujian Ulang)';
        timeInfo = sub.submitted_at
          ? new Date(sub.submitted_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
          : 'Aktif';
        note = 'Diberi izin mengulang ujian oleh pengawas/admin';
      }
    } else if (sess) {
      statusCode = 'HADIR_PROSES';
      statusLabel = 'Hadir (Sedang Mengerjakan)';
      timeInfo = sess.started_at
        ? new Date(sess.started_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : 'Aktif';
      note = `Terjawab ${sess.answered_count || 0}/${activeExam?.questions?.length || 0} soal`;
    }

    return {
      no: idx + 1,
      student: stu,
      statusCode,
      statusLabel,
      timeInfo,
      note,
      score: sub && !(sub.status === 'terminated' && sub.allow_retake) ? sub.total_score : '-',
    };
  });

  const totalRegistered = attendanceRows.length;
  const totalPresent = attendanceRows.filter((r) => r.statusCode !== 'ALPA').length;
  const totalAbsent = totalRegistered - totalPresent;
  const totalCompleted = attendanceRows.filter((r) => r.statusCode === 'HADIR_SELESAI').length;
  const totalInProgress = attendanceRows.filter((r) => r.statusCode === 'HADIR_PROSES').length;
  const totalTerminated = attendanceRows.filter((r) => r.statusCode === 'DIHENTIKAN').length;

  const handlePrintBeritaAcaraPDF = () => {
    if (!activeExam) return;
    const printWindow = window.open('', '_blank', 'width=950,height=780');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak Berita Acara.', 'error');
      return;
    }

    const logoUrl = `${window.location.origin}/logo.png`;
    const dateObj = new Date(`${meta.examDate}T00:00:00`);
    const dayName = dateObj.toLocaleDateString('id-ID', { weekday: 'long' });
    const fullDateIndo = dateObj.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    const absentNames = attendanceRows
      .filter((r) => r.statusCode === 'ALPA')
      .map((r) => `${r.student.name} (${r.student.username})`)
      .join(', ');

    const rowsHtml = attendanceRows
      .map(
        (r) => `
        <tr>
          <td style="text-align:center;">${r.no}</td>
          <td style="text-align:center; font-family:monospace;">${r.student.username}</td>
          <td>${r.student.name}</td>
          <td style="text-align:center;">${r.student.class_name || '-'}</td>
          <td style="text-align:center; font-weight:bold; color:${
            r.statusCode === 'ALPA'
              ? '#b91c1c'
              : r.statusCode === 'DIHENTIKAN'
              ? '#c2410c'
              : r.statusCode === 'HADIR_PROSES'
              ? '#0369a1'
              : '#15803d'
          };">${r.statusLabel}</td>
          <td style="text-align:center;">${r.timeInfo}</td>
          <td>${r.note}</td>
        </tr>
      `
      )
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Berita Acara & Absensi - ${activeExam.title}</title>
        <style>
          body { font-family: "Times New Roman", Times, serif; padding: 26px 32px; color: #0f172a; font-size: 13px; line-height: 1.5; }
          .kop {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 14px;
            border-bottom: 3px double #0f172a;
            padding-bottom: 10px;
            margin-bottom: 16px;
          }
          .kop-logo { width: 58px; height: 58px; object-fit: contain; flex-shrink: 0; }
          .kop-text { text-align: center; }
          .kop-text h1 { margin: 0; font-size: 17px; text-transform: uppercase; letter-spacing: 0.5px; }
          .kop-text h2 { margin: 3px 0 0 0; font-size: 15px; text-transform: uppercase; }
          .kop-text p { margin: 3px 0 0 0; font-size: 12px; }
          .meta-table { width: 100%; border-collapse: collapse; margin: 10px 0 14px 0; }
          .meta-table td { padding: 3px 6px; vertical-align: top; }
          .summary-box { border: 1px solid #334155; padding: 10px 14px; margin: 12px 0; background: #f8fafc; }
          .summary-table { width: 100%; border-collapse: collapse; }
          .summary-table td { padding: 3px 6px; }
          .notes-box { border: 1px solid #334155; padding: 8px 12px; min-height: 44px; margin-top: 6px; }
          .ttd-grid { display: flex; justify-content: space-between; margin-top: 26px; page-break-inside: avoid; }
          .ttd-col { width: 45%; text-align: center; }
          .page-break { page-break-before: always; break-before: page; }
          .absen-table { width: 100%; border-collapse: collapse; font-family: Arial, Helvetica, sans-serif; font-size: 11px; margin-top: 10px; }
          .absen-table th, .absen-table td { border: 1px solid #334155; padding: 5px 7px; }
          .absen-table th { background: #f1f5f9; text-align: center; font-weight: bold; }
          @media print {
            @page { size: A4 portrait; margin: 14mm; }
            body { padding: 0; }
          }
        </style>
      </head>
      <body>
        <div class="kop">
          <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
          <div class="kop-text">
            <h1>${meta.schoolName}</h1>
            <h2>Berita Acara Pelaksanaan ${meta.examEvent}</h2>
            <p>Tahun Pelajaran 2026/2027</p>
          </div>
        </div>

        <p style="text-align:justify;">
          Pada hari ini <strong>${dayName}</strong> tanggal <strong>${fullDateIndo}</strong>, telah diselenggarakan
          <strong>${meta.examEvent}</strong> mulai pukul <strong>${meta.startTime}</strong> sampai dengan pukul
          <strong>${meta.endTime} WIB</strong> dengan rincian pelaksanaan sebagai berikut:
        </p>

        <table class="meta-table">
          <tr><td style="width:190px;">1. Mata Pelajaran</td><td style="width:12px;">:</td><td><strong>${activeExam.subject}</strong></td></tr>
          <tr><td>2. Judul Paket Ujian</td><td>:</td><td>${activeExam.title} (Token: <strong>${activeExam.token}</strong>)</td></tr>
          <tr><td>3. Kelas / Rombel</td><td>:</td><td><strong>${selectedClass}</strong></td></tr>
          <tr><td>4. Ruang Pelaksanaan</td><td>:</td><td>${meta.roomName}</td></tr>
          <tr><td>5. Guru Pengampu Mapel</td><td>:</td><td>${teacherObj?.name || '-'}</td></tr>
          <tr><td>6. Pengawas Ruang Ujian</td><td>:</td><td><strong>${meta.proctorName || '-'}</strong></td></tr>
        </table>

        <div class="summary-box">
          <strong>Rekapitulasi Kehadiran Peserta Ujian (Otomatis Sistem):</strong>
          <table class="summary-table">
            <tr><td style="width:240px;">a. Jumlah Peserta Terdaftar</td><td style="width:12px;">:</td><td><strong>${totalRegistered}</strong> Orang</td></tr>
            <tr><td>b. Jumlah Peserta Hadir</td><td style="width:12px;">:</td><td><strong>${totalPresent}</strong> Orang (Selesai: ${totalCompleted}${totalInProgress > 0 ? `, Sedang Mengerjakan: ${totalInProgress}` : ''}, Dihentikan Paksa: ${totalTerminated})</td></tr>
            <tr><td>c. Jumlah Peserta Tidak Hadir</td><td style="width:12px;">:</td><td><strong>${totalAbsent}</strong> Orang</td></tr>
            <tr><td>d. Daftar Peserta Tidak Hadir</td><td>:</td><td>${absentNames || '<em>Nihil (Semua peserta hadir)</em>'}</td></tr>
          </table>
        </div>

        <div>
          <strong>Catatan / Kejadian Penting Selama Ujian Berlangsung:</strong>
          <div class="notes-box">${meta.notes || '-'}</div>
        </div>

        <p style="margin-top:14px;">
          Demikian Berita Acara ini dibuat dengan sesungguhnya untuk dapat dipergunakan sebagaimana mestinya.
        </p>

        <div class="ttd-grid">
          <div class="ttd-col">
            <p>Mengetahui,<br/>Guru Mata Pelajaran</p>
            <br/><br/><br/>
            <p><strong><u>${teacherObj?.name || '....................................'}</u></strong></p>
          </div>
          <div class="ttd-col">
            <p>Bandung, ${fullDateIndo}<br/>Pengawas Ruang Ujian</p>
            <br/><br/><br/>
            <p><strong><u>${meta.proctorName || '....................................'}</u></strong>${
              meta.proctorNip ? `<br/><span style="font-size:11px;">NIP/NUPTK. ${meta.proctorNip}</span>` : ''
            }</p>
          </div>
        </div>

        <div class="page-break"></div>
        <div class="kop">
          <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
          <div class="kop-text">
            <h1>${meta.schoolName}</h1>
            <h2>Daftar Hadir (Absensi) Peserta Ujian Online</h2>
            <p>Mapel: <strong>${activeExam.subject}</strong> • Kelas: <strong>${selectedClass}</strong> • Tanggal: ${fullDateIndo}</p>
          </div>
        </div>

        <table class="absen-table">
          <thead>
            <tr>
              <th style="width:32px;">No</th>
              <th style="width:95px;">NISN / User</th>
              <th>Nama Lengkap Peserta</th>
              <th style="width:65px;">Kelas</th>
              <th style="width:135px;">Status Kehadiran</th>
              <th style="width:65px;">Waktu</th>
              <th>Keterangan Sistem</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="7" style="text-align:center;">Tidak ada siswa terdaftar di kelas ini.</td></tr>'}
          </tbody>
        </table>

        <div class="ttd-grid">
          <div class="ttd-col">
            <p>Rekap Kehadiran:<br/>Hadir: <strong>${totalPresent}</strong> • Tidak Hadir: <strong>${totalAbsent}</strong></p>
          </div>
          <div class="ttd-col">
            <p>Pengawas Ruang Ujian,</p>
            <br/><br/><br/>
            <p><strong><u>${meta.proctorName || '....................................'}</u></strong></p>
          </div>
        </div>

        <script>
          window.onload = function() {
            var imgs = document.images;
            var loaded = 0;
            if (!imgs || imgs.length === 0) {
              setTimeout(function() { window.print(); }, 300);
              return;
            }
            function checkDone() {
              loaded++;
              if (loaded >= imgs.length) {
                setTimeout(function() { window.print(); }, 300);
              }
            }
            for (var i = 0; i < imgs.length; i++) {
              if (imgs[i].complete) {
                checkDone();
              } else {
                imgs[i].onload = checkDone;
                imgs[i].onerror = checkDone;
              }
            }
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleExportAbsensiExcel = () => {
    if (!activeExam) return;
    const rows = attendanceRows.map((r) => ({
      No: r.no,
      NISN_Username: r.student.username,
      Nama_Siswa: r.student.name,
      Kelas: r.student.class_name || '-',
      Status_Kehadiran: r.statusLabel,
      Waktu_Tercatat: r.timeInfo,
      Nilai_Sementara_Akhir: r.score,
      Keterangan_Sistem: r.note,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Absensi_Ujian');
    XLSX.writeFile(wb, `BeritaAcara_Absensi_${selectedClass}_${activeExam.subject.replace(/\s+/g, '_')}.xlsx`);
    showToast('File Excel Absensi Ujian berhasil diunduh!');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800 text-base">Rekap Berita Acara & Absensi Ujian Otomatis</h2>
              <p className="text-xs text-slate-500">
                Pilih kelas terlebih dahulu untuk menampilkan daftar hadir dan dokumen Berita Acara.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Step 1: Pilih Kelas (Wajib) */}
            <div
              className={`flex items-center gap-1.5 border rounded-xl px-3 py-2.5 transition ${
                !selectedClass
                  ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-200'
                  : 'bg-slate-50 border-slate-300'
              }`}
            >
              <Filter className={`w-4 h-4 shrink-0 ${!selectedClass ? 'text-amber-600' : 'text-slate-500'}`} />
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="text-xs sm:text-sm font-bold text-slate-800 bg-transparent outline-none"
              >
                <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
            </div>

            {/* Step 2: Pilih Paket Ujian di Kelas Terpilih */}
            <select
              disabled={!selectedClass}
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold max-w-xs sm:max-w-md ${
                !selectedClass
                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  : 'border-slate-300 text-slate-700 bg-white'
              }`}
            >
              {!selectedClass ? (
                <option value="">Pilih kelas dulu...</option>
              ) : classExams.length === 0 ? (
                <option value="">Tidak ada ujian di kelas ini</option>
              ) : (
                classExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    [{ex.target_class}] {ex.subject} — {ex.title}
                  </option>
                ))
              )}
            </select>

            {activeExam && (
              <button
                type="button"
                onClick={fetchSessions}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                title="Segarkan Data Kehadiran"
              >
                <RefreshCw className={`w-4 h-4 ${loadingSessions ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {activeExam && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <span className="text-[11px] font-bold text-slate-600 block">Total Terdaftar ({selectedClass})</span>
                <span className="text-xl font-extrabold text-slate-900">{totalRegistered} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[11px] font-bold text-emerald-700 block">✅ Hadir Ujian</span>
                <span className="text-xl font-extrabold text-emerald-900">{totalPresent} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                <span className="text-[11px] font-bold text-rose-700 block">❌ Tidak Hadir / Alpa</span>
                <span className="text-xl font-extrabold text-rose-900">{totalAbsent} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[11px] font-bold text-amber-700 block">⛔ Dihentikan Pelanggaran</span>
                <span className="text-xl font-extrabold text-amber-900">{totalTerminated} Siswa</span>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Data Dokumen Berita Acara (Dapat Disesuaikan Sebelum Cetak)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Sekolah / Madrasah</label>
                  <input
                    type="text"
                    value={meta.schoolName}
                    onChange={(e) => setMeta({ ...meta, schoolName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Kegiatan Ujian</label>
                  <input
                    type="text"
                    value={meta.examEvent}
                    onChange={(e) => setMeta({ ...meta, examEvent: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ruang Pelaksanaan</label>
                  <input
                    type="text"
                    value={meta.roomName}
                    onChange={(e) => setMeta({ ...meta, roomName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Ujian</label>
                  <input
                    type="date"
                    value={meta.examDate}
                    onChange={(e) => setMeta({ ...meta, examDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jam Mulai - Selesai</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={meta.startTime}
                      onChange={(e) => setMeta({ ...meta, startTime: e.target.value })}
                      className="w-full px-2 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    />
                    <span className="text-xs font-bold">-</span>
                    <input
                      type="time"
                      value={meta.endTime}
                      onChange={(e) => setMeta({ ...meta, endTime: e.target.value })}
                      className="w-full px-2 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Pengawas Ruang</label>
                  <input
                    type="text"
                    value={meta.proctorName}
                    onChange={(e) => setMeta({ ...meta, proctorName: e.target.value })}
                    placeholder="Nama Pengawas"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIP / NUPTK Pengawas (Opsional)</label>
                  <input
                    type="text"
                    value={meta.proctorNip}
                    onChange={(e) => setMeta({ ...meta, proctorNip: e.target.value })}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Catatan Kejadian Ujian</label>
                  <input
                    type="text"
                    value={meta.notes}
                    onChange={(e) => setMeta({ ...meta, notes: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={handleExportAbsensiExcel}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 transition"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Absensi Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintBeritaAcaraPDF}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak PDF Berita Acara & Daftar Hadir</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {!activeExam ? (
        <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-slate-800 text-sm sm:text-base">
            Silakan Pilih Kelas Terlebih Dahulu
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> di kanan atas untuk memuat daftar hadir dan dokumen Berita Acara kelas tujuan.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-800 text-sm">
              Daftar Hadir Peserta Otomatis — Kelas {selectedClass}
            </h3>
            <span className="text-xs text-slate-500">
              Hadir: <b className="text-emerald-700">{totalPresent}</b> / {totalRegistered} Siswa
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-12 text-center">No</th>
                  <th className="px-4 py-3">NISN / Username</th>
                  <th className="px-4 py-3">Nama Siswa</th>
                  <th className="px-4 py-3">Status Kehadiran</th>
                  <th className="px-4 py-3">Waktu Tercatat</th>
                  <th className="px-4 py-3">Keterangan Sistem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendanceRows.map((row) => (
                  <tr key={row.student.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-center font-bold text-slate-500">{row.no}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{row.student.username}</td>
                    <td className="px-4 py-3 font-bold text-slate-800">{row.student.name}</td>
                    <td className="px-4 py-3">
                      {row.statusCode === 'HADIR_SELESAI' && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                          ✅ {row.statusLabel}
                        </span>
                      )}
                      {row.statusCode === 'HADIR_PROSES' && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-100 text-sky-700">
                          🟢 {row.statusLabel}
                        </span>
                      )}
                      {row.statusCode === 'DIHENTIKAN' && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                          ⛔ {row.statusLabel}
                        </span>
                      )}
                      {row.statusCode === 'ALPA' && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                          ❌ {row.statusLabel}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{row.timeInfo}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{row.note}</td>
                  </tr>
                ))}
                {attendanceRows.length === 0 && (
                  <tr>
                    <td colSpan="6" className="text-center py-8 text-slate-400 text-sm">
                      Tidak ada data siswa pada kelas <b>{selectedClass}</b>.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
