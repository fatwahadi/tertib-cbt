import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet, CheckSquare, Trash2, RefreshCw,
  Eye, CheckCircle2, XCircle, AlertTriangle, BarChart3,
  Users, Filter, MessageSquare, Save, HelpCircle, UserX, Edit3
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { calculateAutoQuestionScore, getPGCorrectAnswers } from '../../utils/examHelpers';
import MathText from '../common/MathText';

export default function GradesAndCorrectionPanel({
  exams,
  myExams,
  mySubmissions,
  users,
  openEssayGradingModal,
  refreshData,
  showToast,
}) {
  // Sub-tab utama: 'list' (Daftar Nilai Siswa) | 'analysis' (Analisis Butir Soal)
  const [subTab, setSubTab] = useState('list');

  // Filter utama (Kelas & Mata Pelajaran)
  const [gradeClassFilter, setGradeClassFilter] = useState('ALL');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');

  // Filter status cepat & KKM
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | PENDING_ESSAY | PASSED | FAILED | NOT_SUBMITTED
  const [kkmValue, setKkmValue] = useState(75);

  // State Hapus Submission
  const [deletingSubId, setDeletingSubId] = useState(null);

  // Cache paket soal lengkap (dengan array questions) agar tidak fetch berulang ke Supabase
  const [fullExamsCache, setFullExamsCache] = useState({});
  const [loadingExamDetail, setLoadingExamDetail] = useState(false);

  // State Modal Detail Jawaban Per Siswa
  const [detailModalData, setDetailModalData] = useState(null); // { sub, exam, student }
  const [onlyWrongToggle, setOnlyWrongToggle] = useState(false);
  const [teacherNoteInput, setTeacherNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // State Ralat Kunci Jawaban & Hitung Ulang Massal (mendukung 1 maupun >1 kunci PG)
  const [editingKeyQId, setEditingKeyQId] = useState(null);
  const [draftAnswerKeys, setDraftAnswerKeys] = useState([]);
  const [recalculatingKey, setRecalculatingKey] = useState(false);

  // Helper mengambil objek exam beserta array questions secara on-demand
  const getFullExam = async (examId) => {
    if (!examId) return null;
    if (fullExamsCache[examId]) return fullExamsCache[examId];

    const localExam = exams.find((e) => e.id === examId);
    if (localExam && Array.isArray(localExam.questions)) {
      setFullExamsCache((prev) => ({ ...prev, [examId]: localExam }));
      return localExam;
    }

    setLoadingExamDetail(true);
    try {
      const { data, error } = await supabase
        .from('exams')
        .select('*')
        .eq('id', examId)
        .single();
      if (!error && data) {
        setFullExamsCache((prev) => ({ ...prev, [examId]: data }));
        return data;
      }
    } finally {
      setLoadingExamDetail(false);
    }
    return localExam || null;
  };

  // Daftar kelas & mapel yang tersedia
  const availableGradeClasses = useMemo(() => {
    const fromSubs = mySubmissions.map((s) => users.find((u) => u.id === s.student_id)?.class_name);
    const fromExams = myExams.map((e) => e.target_class);
    return [...new Set([...fromSubs, ...fromExams].filter(Boolean))].sort();
  }, [mySubmissions, myExams, users]);

  const availableGradeSubjects = useMemo(
    () => [...new Set(myExams.map((e) => e.subject).filter(Boolean))].sort(),
    [myExams]
  );

  // Paket ujian yang cocok dengan filter Kelas & Mapel saat ini
  const matchingExams = useMemo(() => {
    return myExams.filter((ex) => {
      if (gradeClassFilter !== 'ALL' && ex.target_class !== gradeClassFilter) return false;
      if (gradeSubjectFilter !== 'ALL' && ex.subject !== gradeSubjectFilter) return false;
      return true;
    });
  }, [myExams, gradeClassFilter, gradeSubjectFilter]);

  // Filter dasar submission berdasarkan Kelas dan Mata Pelajaran
  const baseFilteredSubmissions = useMemo(() => {
    return mySubmissions.filter((sub) => {
      const stu = users.find((u) => u.id === sub.student_id);
      const ex = exams.find((e) => e.id === sub.exam_id);
      if (gradeClassFilter !== 'ALL' && stu?.class_name !== gradeClassFilter) return false;
      if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
      return true;
    });
  }, [mySubmissions, users, exams, gradeClassFilter, gradeSubjectFilter]);

  // Daftar siswa yang BELUM mengerjakan (aktif jika filter Kelas dipilih)
  const notSubmittedStudents = useMemo(() => {
    if (gradeClassFilter === 'ALL') return [];
    const classStudents = users.filter((u) => u.role === 'siswa' && u.class_name === gradeClassFilter);
    const submittedIds = new Set(baseFilteredSubmissions.map((s) => s.student_id));
    return classStudents
      .filter((stu) => !submittedIds.has(stu.id))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [gradeClassFilter, users, baseFilteredSubmissions]);

  // Statistik ringkas untuk badge filter status cepat
  const statusCounts = useMemo(() => {
    let pendingEssay = 0;
    let passed = 0;
    let failed = 0;
    baseFilteredSubmissions.forEach((sub) => {
      if (!sub.is_essay_graded) pendingEssay += 1;
      if ((Number(sub.total_score) || 0) >= Number(kkmValue)) passed += 1;
      else failed += 1;
    });
    return {
      all: baseFilteredSubmissions.length,
      pendingEssay,
      passed,
      failed,
      notSubmitted: notSubmittedStudents.length,
    };
  }, [baseFilteredSubmissions, kkmValue, notSubmittedStudents]);

  // Daftar submission akhir setelah filter status cepat
  const finalFilteredSubmissions = useMemo(() => {
    if (statusFilter === 'NOT_SUBMITTED') return [];
    return baseFilteredSubmissions
      .filter((sub) => {
        const score = Number(sub.total_score) || 0;

        if (statusFilter === 'PENDING_ESSAY') return !sub.is_essay_graded;
        if (statusFilter === 'PASSED') return score >= Number(kkmValue);
        if (statusFilter === 'FAILED') return score < Number(kkmValue);
        return true;
      })
      .sort((a, b) => {
        const stuA = users.find((u) => u.id === a.student_id);
        const stuB = users.find((u) => u.id === b.student_id);
        const clsCmp = (stuA?.class_name || '').localeCompare(stuB?.class_name || '');
        if (clsCmp !== 0) return clsCmp;
        return (stuA?.name || '').localeCompare(stuB?.name || '');
      });
  }, [baseFilteredSubmissions, statusFilter, kkmValue, users]);

  // Buka Modal Detail Per Orangan
  const handleOpenStudentDetail = async (sub) => {
    const fullExam = await getFullExam(sub.exam_id);
    if (!fullExam || !Array.isArray(fullExam.questions)) {
      showToast('Gagal memuat daftar butir soal ujian.', 'error');
      return;
    }
    const student = users.find((u) => u.id === sub.student_id);
    setOnlyWrongToggle(false);
    setEditingKeyQId(null);
    setDraftAnswerKeys([]);
    setTeacherNoteInput(sub.teacher_note || '');
    setDetailModalData({ sub, exam: fullExam, student });
  };

  // Simpan Ralat Kunci Jawaban & Hitung Ulang Nilai Massal Satu Paket Ujian
  const handleSaveCorrectedAnswerKey = async (questionId) => {
    if (!detailModalData || recalculatingKey || draftAnswerKeys.length === 0) return;
    const targetExam = detailModalData.exam;
    const currentQuestions = targetExam.questions || [];

    const targetQuestion = currentQuestions.find((q) => q.id === questionId);
    if (!targetQuestion) {
      setEditingKeyQId(null);
      return;
    }

    const normalizedNewKey =
      targetQuestion.type === 'PG'
        ? draftAnswerKeys.length === 1
          ? draftAnswerKeys[0]
          : [...draftAnswerKeys].sort()
        : draftAnswerKeys[0];

    const oldKeys =
      targetQuestion.type === 'PG'
        ? getPGCorrectAnswers(targetQuestion)
        : targetQuestion.correctAnswer
        ? [targetQuestion.correctAnswer]
        : [];
    const newKeysArr = Array.isArray(normalizedNewKey) ? normalizedNewKey : [normalizedNewKey];

    if (JSON.stringify(oldKeys) === JSON.stringify(newKeysArr)) {
      setEditingKeyQId(null);
      return;
    }

    setRecalculatingKey(true);
    try {
      // 1. Buat array questions baru dengan kunci jawaban yang telah diralat
      const updatedQuestions = currentQuestions.map((q) =>
        q.id === questionId ? { ...q, correctAnswer: normalizedNewKey } : q
      );

      // 2. Simpan perubahan kunci jawaban ke tabel exams
      const { error: examUpdateErr } = await supabase
        .from('exams')
        .update({ questions: updatedQuestions })
        .eq('id', targetExam.id);

      if (examUpdateErr) {
        showToast(`Gagal memperbarui kunci soal: ${examUpdateErr.message}`, 'error');
        return;
      }

      // 3. Ambil seluruh submissions milik paket ujian ini saja (hemat egress)
      const { data: examSubs, error: subsFetchErr } = await supabase
        .from('submissions')
        .select('id, answers, pg_score, essay_score, total_score')
        .eq('exam_id', targetExam.id);

      if (subsFetchErr) {
        showToast(`Kunci soal tersimpan, namun gagal menarik data nilai siswa: ${subsFetchErr.message}`, 'error');
        return;
      }

      // 4. Hitung ulang skor otomatis (non-esai) di memori browser dengan normalisasi skala 100
      const essayQuestions = updatedQuestions.filter((q) => q.type === 'ESAI');
      const autoQuestions = updatedQuestions.filter((q) => q.type !== 'ESAI');
      const totalEssayPoints = essayQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
      const remainingForAuto = Math.max(0, 100 - totalEssayPoints);

      const totalAutoCents = Math.round(remainingForAuto * 100);
      const baseCents = autoQuestions.length > 0 ? Math.floor(totalAutoCents / autoQuestions.length) : 0;
      const remainderCents = autoQuestions.length > 0 ? totalAutoCents % autoQuestions.length : 0;

      const normalizedAutoQs = autoQuestions.map((q, idx) => {
        const ptsCents = baseCents + (idx < remainderCents ? 1 : 0);
        return { ...q, points: Number((ptsCents / 100).toFixed(2)) };
      });

      let changedCount = 0;
      let updatedActiveSub = detailModalData.sub;
      const updatePromises = [];

      (examSubs || []).forEach((s) => {
        let earnedAutoPoints = 0;
        normalizedAutoQs.forEach((q) => {
          earnedAutoPoints += calculateAutoQuestionScore(q, s.answers?.[q.id]);
        });

        const newPgScore = Number(Math.min(100, earnedAutoPoints).toFixed(2));
        const existingEssayScore = Number(s.essay_score) || 0;
        const newTotalScore = Math.min(100, Math.round(newPgScore + existingEssayScore));

        if (s.id === detailModalData.sub.id) {
          updatedActiveSub = {
            ...detailModalData.sub,
            pg_score: newPgScore,
            total_score: newTotalScore,
          };
        }

        // Hanya kirim update ke Supabase jika angka pg_score atau total_score benar-benar berubah
        if (Number(s.pg_score) !== newPgScore || Number(s.total_score) !== newTotalScore) {
          changedCount += 1;
          updatePromises.push(
            supabase
              .from('submissions')
              .update({ pg_score: newPgScore, total_score: newTotalScore })
              .eq('id', s.id)
          );
        }
      });

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      // 5. Perbarui cache lokal & state modal agar UI langsung berubah seketika
      const updatedExamObj = { ...targetExam, questions: updatedQuestions };
      setFullExamsCache((prev) => ({ ...prev, [targetExam.id]: updatedExamObj }));
      setDetailModalData((prev) =>
        prev
          ? {
              ...prev,
              exam: updatedExamObj,
              sub: updatedActiveSub,
            }
          : null
      );

      setEditingKeyQId(null);
      setDraftAnswerKeys([]);
      showToast(
        `Kunci berhasil diralat ke "${newKeysArr.join(', ')}"! Nilai ${changedCount} dari ${(examSubs || []).length} siswa otomatis diperbarui.`
      );

      if (refreshData) await refreshData();
    } finally {
      setRecalculatingKey(false);
    }
  };

  // Simpan Catatan Guru
  const handleSaveTeacherNote = async () => {
    if (!detailModalData || savingNote) return;
    setSavingNote(true);
    try {
      const { error } = await supabase
        .from('submissions')
        .update({ teacher_note: teacherNoteInput.trim() })
        .eq('id', detailModalData.sub.id);

      if (error) {
        showToast(`Gagal menyimpan catatan: ${error.message}`, 'error');
        return;
      }

      setDetailModalData((prev) =>
        prev ? { ...prev, sub: { ...prev.sub, teacher_note: teacherNoteInput.trim() } } : null
      );
      showToast('Catatan/feedback guru berhasil disimpan!');
      if (refreshData) await refreshData();
    } finally {
      setSavingNote(false);
    }
  };

  // Evaluasi status benar/salah per 1 butir soal untuk tampilan detail siswa
  const evaluateQuestionItem = (q, sub) => {
    const ans = sub.answers?.[q.id];
    const maxPts = Number(q.points) || 0;

    if (q.type === 'ESAI') {
      const essayGiven = sub.essay_detail?.[q.id];
      const hasGraded = sub.is_essay_graded || essayGiven !== undefined;
      return {
        status: hasGraded ? 'ESSAY_GRADED' : 'ESSAY_PENDING',
        earned: Number(essayGiven) || 0,
        maxPts,
        studentAnswer: ans,
      };
    }

    const earned = calculateAutoQuestionScore(q, ans);
    let status = 'WRONG';
    if (earned >= maxPts && maxPts > 0) status = 'CORRECT';
    else if (earned > 0) status = 'PARTIAL';

    return {
      status,
      earned,
      maxPts,
      studentAnswer: ans,
    };
  };

  // Target ujian untuk tab Analisis Butir Soal (ambil dari filter Kelas + Mapel)
  const activeAnalysisExam = useMemo(() => {
    if (matchingExams.length === 1) return matchingExams[0];
    if (gradeClassFilter !== 'ALL' && gradeSubjectFilter !== 'ALL' && matchingExams.length > 0) {
      return matchingExams[0];
    }
    return null;
  }, [matchingExams, gradeClassFilter, gradeSubjectFilter]);

  // Muat soal ketika guru berpindah ke tab Analisis Butir Soal
  const handleSwitchToAnalysis = async () => {
    setSubTab('analysis');
    if (activeAnalysisExam?.id) {
      await getFullExam(activeAnalysisExam.id);
    }
  };

  // Hitung Analisis Butir Soal
  const itemAnalysisRows = useMemo(() => {
    if (subTab !== 'analysis' || !activeAnalysisExam?.id) return [];
    const examObj = fullExamsCache[activeAnalysisExam.id] || exams.find((e) => e.id === activeAnalysisExam.id);
    if (!examObj || !Array.isArray(examObj.questions)) return [];

    const relevantSubs = baseFilteredSubmissions.filter((s) => s.exam_id === examObj.id);
    if (relevantSubs.length === 0) return [];

    return examObj.questions.map((q, idx) => {
      const maxPts = Number(q.points) || 0;
      let fullCorrectCount = 0;
      let partialCount = 0;
      let wrongCount = 0;
      let totalEarnedRatio = 0;

      relevantSubs.forEach((sub) => {
        const ans = sub.answers?.[q.id];
        if (q.type === 'ESAI') {
          const earned = Number(sub.essay_detail?.[q.id]) || 0;
          if (maxPts > 0) totalEarnedRatio += earned / maxPts;
          if (earned >= maxPts * 0.75) fullCorrectCount += 1;
          else if (earned > 0) partialCount += 1;
          else wrongCount += 1;
        } else {
          const earned = calculateAutoQuestionScore(q, ans);
          if (maxPts > 0) totalEarnedRatio += earned / maxPts;
          if (earned >= maxPts && maxPts > 0) fullCorrectCount += 1;
          else if (earned > 0) partialCount += 1;
          else wrongCount += 1;
        }
      });

      const pctCorrect = Math.round((totalEarnedRatio / relevantSubs.length) * 100);
      let difficultyLabel = 'Sedang';
      let difficultyColor = 'bg-amber-100 text-amber-800';
      if (pctCorrect >= 75) {
        difficultyLabel = 'Mudah';
        difficultyColor = 'bg-emerald-100 text-emerald-700';
      } else if (pctCorrect <= 35) {
        difficultyLabel = 'Sukar (Perlu Evaluasi)';
        difficultyColor = 'bg-rose-100 text-rose-700';
      }

      return {
        number: idx + 1,
        id: q.id,
        type: q.type,
        question: q.question,
        totalParticipants: relevantSubs.length,
        fullCorrectCount,
        partialCount,
        wrongCount,
        pctCorrect,
        difficultyLabel,
        difficultyColor,
      };
    });
  }, [subTab, activeAnalysisExam, fullExamsCache, exams, baseFilteredSubmissions]);

  const handleDeleteSubmission = async (subId, studentName) => {
    if (!window.confirm(`Hapus hasil nilai ujian milik "${studentName}"? Siswa dapat mengerjakan ulang setelah dihapus.`)) {
      return;
    }
    setDeletingSubId(subId);
    try {
      const { error } = await supabase.from('submissions').delete().eq('id', subId);
      if (error) {
        showToast(`Gagal menghapus nilai: ${error.message}`, 'error');
      } else {
        showToast('Data nilai siswa berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingSubId(null);
    }
  };

  const exportGradesToExcel = () => {
    const targetList = finalFilteredSubmissions;
    if (targetList.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih untuk diunduh.', 'error');
      return;
    }

    const rows = targetList.map((sub, idx) => {
      const stu = users.find((u) => u.id === sub.student_id);
      const ex = exams.find((e) => e.id === sub.exam_id);
      const score = Number(sub.total_score) || 0;
      return {
        No: idx + 1,
        No_Peserta: stu?.exam_number || '-',
        NISN_Username: stu?.username || '-',
        Nama_Siswa: stu?.name || '-',
        Kelas: stu?.class_name || '-',
        Mata_Pelajaran: ex?.subject || '-',
        Judul_Ujian: ex?.title || '-',
        Skor_Otomatis: sub.pg_score,
        Skor_Esai: sub.essay_score,
        Nilai_Akhir: score,
        Keterangan_KKM: score >= Number(kkmValue) ? `Tuntas (>= ${kkmValue})` : `Belum Tuntas (< ${kkmValue})`,
        Status_Koreksi: sub.is_essay_graded ? 'Final' : 'Menunggu Koreksi Esai',
        Catatan_Guru: sub.teacher_note || '-',
        Status_Ujian: sub.status === 'terminated' ? 'Dihentikan (Pelanggaran 3x)' : 'Selesai Normal',
      };
    });

    let filterTag = 'Semua_Data';
    if (gradeClassFilter !== 'ALL' && gradeSubjectFilter !== 'ALL') {
      filterTag = `Kelas_${gradeClassFilter}_${gradeSubjectFilter.replace(/\s+/g, '_')}`;
    } else if (gradeClassFilter !== 'ALL') {
      filterTag = `Kelas_${gradeClassFilter}`;
    } else if (gradeSubjectFilter !== 'ALL') {
      filterTag = `Mapel_${gradeSubjectFilter.replace(/\s+/g, '_')}`;
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai');
    XLSX.writeFile(wb, `Rekap_Nilai_${filterTag}.xlsx`);
    showToast(`Berhasil mengunduh ${rows.length} baris rekap nilai!`);
  };

  return (
    <div className="space-y-4">
      {/* PANEL FILTER UTAMA */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h2 className="font-bold text-slate-800 text-sm">Rekap Nilai, Evaluasi Jawaban & Koreksi</h2>
            <p className="text-xs text-slate-500">
              Filter per kelas & mata pelajaran, arahkan kursor pada ikon aksi untuk melihat fungsi masing-masing tombol.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
              <span className="text-xs font-bold text-slate-600">KKM:</span>
              <input
                type="number"
                min="0"
                max="100"
                value={kkmValue}
                onChange={(e) => setKkmValue(Number(e.target.value) || 0)}
                className="w-12 bg-white border border-slate-300 rounded-lg text-center text-xs font-extrabold text-indigo-700 py-0.5"
              />
            </div>
            <button
              onClick={exportGradesToExcel}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Download Excel ({finalFilteredSubmissions.length})</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">1. Filter Kelas</label>
            <select
              value={gradeClassFilter}
              onChange={async (e) => {
                const val = e.target.value;
                setGradeClassFilter(val);
                setStatusFilter('ALL');
                if (subTab === 'analysis' && val !== 'ALL') {
                  const target = myExams.find(
                    (ex) =>
                      ex.target_class === val &&
                      (gradeSubjectFilter === 'ALL' || ex.subject === gradeSubjectFilter)
                  );
                  if (target) await getFullExam(target.id);
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
            >
              <option value="ALL">Semua Kelas ({mySubmissions.length} Data)</option>
              {availableGradeClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">2. Filter Mata Pelajaran</label>
            <select
              value={gradeSubjectFilter}
              onChange={async (e) => {
                const val = e.target.value;
                setGradeSubjectFilter(val);
                if (subTab === 'analysis' && val !== 'ALL') {
                  const target = myExams.find(
                    (ex) =>
                      ex.subject === val &&
                      (gradeClassFilter === 'ALL' || ex.target_class === gradeClassFilter)
                  );
                  if (target) await getFullExam(target.id);
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
            >
              <option value="ALL">Semua Mata Pelajaran</option>
              {availableGradeSubjects.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* NAVIGASI SUB-TAB: DAFTAR NILAI SISWA vs ANALISIS BUTIR SOAL */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              subTab === 'list' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Daftar Nilai Siswa ({baseFilteredSubmissions.length})</span>
          </button>
          <button
            type="button"
            onClick={handleSwitchToAnalysis}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              subTab === 'analysis' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Analisis Butir Soal</span>
          </button>
        </div>

        {/* FILTER STATUS CEPAT (Hanya di sub-tab Daftar Nilai Siswa) */}
        {subTab === 'list' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 mr-1 inline-flex items-center gap-1">
              <Filter className="w-3 h-3" /> Status:
            </span>
            {[
              { id: 'ALL', label: `Semua (${statusCounts.all})`, activeCls: 'bg-slate-800 text-white' },
              {
                id: 'PENDING_ESSAY',
                label: `Perlu Koreksi Esai (${statusCounts.pendingEssay})`,
                activeCls: 'bg-amber-600 text-white',
              },
              {
                id: 'PASSED',
                label: `Tuntas ≥ ${kkmValue} (${statusCounts.passed})`,
                activeCls: 'bg-emerald-600 text-white',
              },
              {
                id: 'FAILED',
                label: `Belum Tuntas < ${kkmValue} (${statusCounts.failed})`,
                activeCls: 'bg-rose-600 text-white',
              },
              ...(gradeClassFilter !== 'ALL'
                ? [
                    {
                      id: 'NOT_SUBMITTED',
                      label: `Belum Mengerjakan (${statusCounts.notSubmitted})`,
                      activeCls: 'bg-slate-600 text-white',
                    },
                  ]
                : []),
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                  statusFilter === pill.id
                    ? `${pill.activeCls} border-transparent shadow-xs`
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* KONTEN SUB-TAB 1: DAFTAR NILAI SISWA */}
      {subTab === 'list' && (
        <>
          {statusFilter === 'NOT_SUBMITTED' ? (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2 text-xs font-bold text-slate-700">
                <UserX className="w-4 h-4 text-rose-500" />
                <span>Daftar Siswa Belum Mengerjakan ({notSubmittedStudents.length} Siswa)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 w-12">No</th>
                      <th className="px-4 py-3">No. Peserta / NISN</th>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {notSubmittedStudents.map((stu, idx) => (
                      <tr key={stu.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600">
                          {stu.exam_number || stu.username}
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-800">{stu.name}</td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-600">{stu.class_name}</td>
                        <td className="px-4 py-3">
                          <span className="px-2.5 py-0.5 bg-slate-100 text-slate-600 rounded-full text-[11px] font-bold">
                            Belum Mengumpulkan
                          </span>
                        </td>
                      </tr>
                    ))}
                    {notSubmittedStudents.length === 0 && (
                      <tr>
                        <td colSpan="5" className="text-center py-8 text-slate-400 text-sm">
                          Seluruh siswa pada kelas ini sudah mengumpulkan jawaban.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-visible">
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Siswa & Kelas</th>
                      <th className="px-4 py-3">Mata Pelajaran & Ujian</th>
                      <th className="px-4 py-3">Skor Auto / Esai</th>
                      <th className="px-4 py-3">Nilai Akhir (KKM {kkmValue})</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Aksi & Koreksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {finalFilteredSubmissions.map((sub) => {
                      const stu = users.find((u) => u.id === sub.student_id);
                      const ex = exams.find((e) => e.id === sub.exam_id);
                      const score = Number(sub.total_score) || 0;
                      const isPassed = score >= Number(kkmValue);

                      return (
                        <tr key={sub.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3.5">
                            <p className="font-bold text-slate-800">{stu?.name || 'Siswa'}</p>
                            <p className="text-xs text-slate-500">
                              Kelas {stu?.class_name || '-'} • {stu?.exam_number || stu?.username}
                            </p>
                            {sub.teacher_note && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                                <MessageSquare className="w-3 h-3" /> Ada catatan guru
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="text-[11px] font-bold text-indigo-600 uppercase block">{ex?.subject}</span>
                            <span className="text-slate-700 text-xs font-medium">{ex?.title}</span>
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            Auto: <b>{sub.pg_score}</b> | Esai: <b>{sub.essay_score}</b>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-extrabold text-base ${
                                  isPassed ? 'text-emerald-700' : 'text-rose-600'
                                }`}
                              >
                                {score}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  isPassed
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {isPassed ? 'Tuntas' : 'Remedial'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            {sub.status === 'terminated' ? (
                              <span className="px-2 py-0.5 bg-rose-100 text-rose-700 rounded-full text-[11px] font-bold">
                                Dihentikan ({sub.violations?.length || 3}x)
                              </span>
                            ) : sub.is_essay_graded ? (
                              <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full text-[11px] font-bold">
                                Final
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[11px] font-bold">
                                Sementara (Esai Belum)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {/* 1. Tombol Koreksi Esai */}
                              <div className="relative group">
                                <button
                                  type="button"
                                  onClick={() => openEssayGradingModal(sub)}
                                  className="p-2 bg-indigo-50 hover:bg-indigo-600 text-indigo-600 hover:text-white rounded-lg transition"
                                >
                                  <CheckSquare className="w-4 h-4" />
                                </button>
                                <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 bg-slate-800 text-white text-[11px] font-semibold rounded-md shadow-lg whitespace-nowrap z-30">
                                  Koreksi Esai
                                  <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
                                </span>
                              </div>

                              {/* 2. Tombol Lihat Detail Jawaban */}
                              <div className="relative group">
                                <button
                                  type="button"
                                  disabled={loadingExamDetail}
                                  onClick={() => handleOpenStudentDetail(sub)}
                                  className="p-2 bg-sky-50 hover:bg-sky-600 text-sky-600 hover:text-white rounded-lg transition disabled:opacity-50"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 bg-slate-800 text-white text-[11px] font-semibold rounded-md shadow-lg whitespace-nowrap z-30">
                                  Detail Jawaban & Ralat Kunci
                                  <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
                                </span>
                              </div>

                              {/* 3. Tombol Hapus Data Nilai */}
                              <div className="relative group">
                                <button
                                  type="button"
                                  disabled={deletingSubId === sub.id}
                                  onClick={() => handleDeleteSubmission(sub.id, stu?.name || 'Siswa')}
                                  className="p-2 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white rounded-lg transition disabled:opacity-50"
                                >
                                  {deletingSubId === sub.id ? (
                                    <RefreshCw className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                                <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full right-0 mb-2 px-2.5 py-1 bg-slate-800 text-white text-[11px] font-semibold rounded-md shadow-lg whitespace-nowrap z-30">
                                  Hapus Nilai
                                  <span className="absolute top-full right-3 border-4 border-transparent border-t-slate-800" />
                                </span>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {finalFilteredSubmissions.length === 0 && (
                      <tr>
                        <td colSpan="6" className="text-center py-8 text-slate-400">
                          Tidak ada data nilai ujian pada filter yang dipilih.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* KONTEN SUB-TAB 2: ANALISIS BUTIR SOAL */}
      {subTab === 'analysis' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {!activeAnalysisExam ? (
            <div className="p-10 text-center space-y-2">
              <BarChart3 className="w-10 h-10 text-indigo-300 mx-auto" />
              <p className="font-bold text-slate-700 text-sm">Pilih Kelas & Mata Pelajaran Terlebih Dahulu</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Silakan pilih <b>Filter Kelas</b> dan <b>Filter Mata Pelajaran</b> di atas untuk melihat analisis tingkat kesulitan setiap nomor soal.
              </p>
            </div>
          ) : loadingExamDetail ? (
            <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Memuat analisis butir soal...</span>
            </div>
          ) : itemAnalysisRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              Belum ada peserta yang mengumpulkan jawaban pada kelas dan mata pelajaran ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="px-4 py-2.5 bg-indigo-50/70 border-b border-indigo-100 text-xs font-bold text-indigo-950">
                Paket Ujian: {activeAnalysisExam.title} ({activeAnalysisExam.subject} • Kelas {activeAnalysisExam.target_class})
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 w-14 text-center">No</th>
                    <th className="px-4 py-3 w-28">Tipe</th>
                    <th className="px-4 py-3">Cuplikan Pertanyaan</th>
                    <th className="px-4 py-3 text-center">Benar</th>
                    <th className="px-4 py-3 text-center">Salah</th>
                    <th className="px-4 py-3 w-44">Ketercapaian</th>
                    <th className="px-4 py-3">Kategori Soal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {itemAnalysisRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-center font-extrabold text-slate-700">{row.number}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-bold rounded text-[10px]">
                          {row.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 max-w-md">
                        <div className="line-clamp-2">
                          <MathText text={row.question} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-emerald-700">
                        {row.fullCorrectCount}
                        {row.partialCount > 0 && (
                          <span className="text-[10px] text-amber-600 block">(+{row.partialCount} parsial)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center font-bold text-rose-600">{row.wrongCount}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.pctCorrect >= 75
                                  ? 'bg-emerald-500'
                                  : row.pctCorrect <= 35
                                  ? 'bg-rose-500'
                                  : 'bg-amber-500'
                              }`}
                              style={{ width: `${row.pctCorrect}%` }}
                            />
                          </div>
                          <span className="font-extrabold text-slate-800 w-9 text-right">{row.pctCorrect}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${row.difficultyColor}`}>
                          {row.difficultyLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL DETAIL JAWABAN PER ORANGAN & RALAT KUNCI MASSAL */}
      {detailModalData && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Header Modal */}
            <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-wrap justify-between items-center gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 rounded-lg text-xs font-bold">
                    Kelas {detailModalData.student?.class_name || '-'}
                  </span>
                  <h3 className="font-extrabold text-base sm:text-lg">
                    {detailModalData.student?.name || 'Siswa'}
                  </h3>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  {detailModalData.exam?.subject} • {detailModalData.exam?.title}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right bg-white/10 px-3.5 py-1.5 rounded-xl">
                  <span className="text-[10px] uppercase text-slate-300 block">Nilai Akhir</span>
                  <span className="text-lg font-extrabold text-emerald-400">
                    {detailModalData.sub.total_score}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModalData(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Toolbar Ringkasan & Toggle Hanya yang Salah */}
            {(() => {
              const allQuestions = detailModalData.exam?.questions || [];
              const evaluatedList = allQuestions.map((q, idx) => ({
                q,
                idx,
                evalInfo: evaluateQuestionItem(q, detailModalData.sub),
              }));

              const correctCount = evaluatedList.filter((i) => i.evalInfo.status === 'CORRECT').length;
              const wrongOrPartialCount = evaluatedList.filter(
                (i) => i.evalInfo.status === 'WRONG' || i.evalInfo.status === 'PARTIAL'
              ).length;
              const essayCount = evaluatedList.filter((i) => i.q.type === 'ESAI').length;

              const displayedList = onlyWrongToggle
                ? evaluatedList.filter((i) => i.evalInfo.status !== 'CORRECT')
                : evaluatedList;

              return (
                <>
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Benar: {correctCount}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 inline-flex items-center gap-1">
                        <XCircle className="w-3.5 h-3.5" /> Salah / Kurang Tepat: {wrongOrPartialCount}
                      </span>
                      {essayCount > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">
                          Esai: {essayCount} Soal
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {essayCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetSub = detailModalData.sub;
                            setDetailModalData(null);
                            openEssayGradingModal(targetSub);
                          }}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1"
                        >
                          <CheckSquare className="w-3.5 h-3.5" />
                          <span>Buka Koreksi Esai</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setOnlyWrongToggle((prev) => !prev)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          onlyWrongToggle
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {onlyWrongToggle ? 'Tampilkan Semua Soal' : 'Hanya Jawaban Salah'}
                      </button>
                    </div>
                  </div>

                  {/* Daftar Butir Soal */}
                  <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
                    {displayedList.map(({ q, idx, evalInfo }) => {
                      const isCorrect = evalInfo.status === 'CORRECT';
                      const isPartial = evalInfo.status === 'PARTIAL';
                      const isWrong = evalInfo.status === 'WRONG';
                      const isEssay = q.type === 'ESAI';
                      const canQuickEditKey = q.type === 'PG' || (q.type === 'BS' && !Array.isArray(q.statements));
                      const isEditingThisKey = editingKeyQId === q.id;
                      const pgKeysList = q.type === 'PG' ? getPGCorrectAnswers(q) : [];
                      const studentChosenArr = Array.isArray(evalInfo.studentAnswer)
                        ? evalInfo.studentAnswer
                        : evalInfo.studentAnswer
                        ? [evalInfo.studentAnswer]
                        : [];

                      const cardBorder = isCorrect
                        ? 'border-emerald-300 bg-emerald-50/30'
                        : isWrong
                        ? 'border-rose-300 bg-rose-50/30'
                        : isPartial
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-indigo-200 bg-indigo-50/20';

                      return (
                        <div key={q.id} className={`p-4 rounded-2xl border-2 space-y-3 ${cardBorder}`}>
                          {/* Header Nomor, Status Soal & Tombol Ralat Kunci di Pojok Kanan Atas */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="w-7 h-7 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                                {q.type === 'PG' && pgKeysList.length > 1
                                  ? `PG (Multi-Kunci: ${pgKeysList.join(', ')})`
                                  : q.type}
                              </span>
                              {isCorrect && (
                                <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> BENAR (+{evalInfo.earned} Poin)
                                </span>
                              )}
                              {isPartial && (
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5" /> SEBAGIAN BENAR (+{evalInfo.earned} / {evalInfo.maxPts} Poin)
                                </span>
                              )}
                              {isWrong && (
                                <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold inline-flex items-center gap-1">
                                  <XCircle className="w-3.5 h-3.5" /> SALAH (0 / {evalInfo.maxPts} Poin)
                                </span>
                              )}
                              {isEssay && (
                                <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold inline-flex items-center gap-1">
                                  <HelpCircle className="w-3.5 h-3.5" />
                                  {evalInfo.status === 'ESSAY_GRADED'
                                    ? `Skor Esai: ${evalInfo.earned} / ${evalInfo.maxPts} Poin`
                                    : `Belum Dikoreksi (Maks ${evalInfo.maxPts} Poin)`}
                                </span>
                              )}
                            </div>

                            {/* TOMBOL RALAT KUNCI JAWABAN DI POJOK KANAN ATAS KARTU SOAL */}
                            {canQuickEditKey && (
                              <button
                                type="button"
                                disabled={recalculatingKey}
                                onClick={() => {
                                  if (isEditingThisKey) {
                                    setEditingKeyQId(null);
                                    setDraftAnswerKeys([]);
                                  } else {
                                    setEditingKeyQId(q.id);
                                    setDraftAnswerKeys(
                                      q.type === 'PG'
                                        ? getPGCorrectAnswers(q)
                                        : q.correctAnswer
                                        ? [q.correctAnswer]
                                        : []
                                    );
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition ${
                                  isEditingThisKey
                                    ? 'bg-slate-200 text-slate-700 border-slate-300'
                                    : 'bg-white hover:bg-amber-50 text-amber-700 border-amber-300 shadow-2xs'
                                }`}
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isEditingThisKey ? 'Batal Ralat' : 'Ralat Kunci'}</span>
                              </button>
                            )}
                          </div>

                          {/* PANEL PILIH KUNCI BARU (BISA >1 UNTUK PG) & HITUNG ULANG MASSAL */}
                          {isEditingThisKey && (
                            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex flex-wrap items-center justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-extrabold text-amber-950">
                                  {q.type === 'PG'
                                    ? `Pilih Kunci Baru (bisa >1, saat ini: ${pgKeysList.join(', ') || '-'}):`
                                    : `Pilih Kunci Baru (Saat ini: ${q.correctAnswer || '-'}):`}
                                </span>
                                <div className="inline-flex items-center gap-1">
                                  {(q.type === 'PG' ? ['A', 'B', 'C', 'D'] : ['BENAR', 'SALAH']).map((optKey) => {
                                    const activeDraft = draftAnswerKeys.includes(optKey);
                                    return (
                                      <button
                                        key={optKey}
                                        type="button"
                                        onClick={() => {
                                          if (q.type === 'PG') {
                                            setDraftAnswerKeys((prev) => {
                                              if (prev.includes(optKey)) {
                                                return prev.length > 1
                                                  ? prev.filter((k) => k !== optKey)
                                                  : prev;
                                              }
                                              return [...prev, optKey].sort();
                                            });
                                          } else {
                                            setDraftAnswerKeys([optKey]);
                                          }
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs font-extrabold border transition ${
                                          activeDraft
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                        }`}
                                      >
                                        {optKey}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={
                                  recalculatingKey ||
                                  draftAnswerKeys.length === 0 ||
                                  JSON.stringify(draftAnswerKeys) ===
                                    JSON.stringify(
                                      q.type === 'PG'
                                        ? pgKeysList
                                        : q.correctAnswer
                                        ? [q.correctAnswer]
                                        : []
                                    )
                                }
                                onClick={() => handleSaveCorrectedAnswerKey(q.id)}
                                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 shadow-xs transition"
                              >
                                {recalculatingKey ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Save className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {recalculatingKey
                                    ? 'Menghitung Ulang...'
                                    : 'Simpan & Hitung Ulang Semua Siswa'}
                                </span>
                              </button>
                            </div>
                          )}

                          {/* Teks Pertanyaan */}
                          <div className="text-sm text-slate-800 font-medium leading-relaxed">
                            <MathText text={q.question} />
                          </div>

                          {q.image && (
                            <img
                              src={q.image}
                              alt="Lampiran Soal"
                              className="max-h-40 rounded-xl border border-slate-200 object-contain bg-white p-1"
                            />
                          )}

                          {/* TAMPILAN JAWABAN PG (MENDUKUNG 1 MAUPUN >1 KUNCI & JAWABAN SISWA) */}
                          {q.type === 'PG' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {['A', 'B', 'C', 'D'].map((opt) => {
                                const isKey = pgKeysList.includes(opt);
                                const isChosen = studentChosenArr.includes(opt);
                                let optStyle = 'bg-white border-slate-200 text-slate-700';
                                if (isKey) optStyle = 'bg-emerald-100/80 border-emerald-500 text-emerald-950 font-bold';
                                else if (isChosen && !isKey)
                                  optStyle = 'bg-rose-100/80 border-rose-500 text-rose-950 font-bold';

                                return (
                                  <div
                                    key={opt}
                                    className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${optStyle}`}
                                  >
                                    <div className="flex items-start gap-2">
                                      <span className="font-extrabold">{opt}.</span>
                                      <div>
                                        <MathText text={q.options?.[opt] || ''} />
                                        {q.optionImages?.[opt] && (
                                          <img
                                            src={q.optionImages[opt]}
                                            alt={`Opsi ${opt}`}
                                            className="max-h-20 mt-1 rounded border border-slate-200"
                                          />
                                        )}
                                      </div>
                                    </div>
                                    <div className="shrink-0 flex flex-col items-end gap-0.5 text-[10px] font-extrabold">
                                      {isKey && <span className="text-emerald-700">✓ Kunci</span>}
                                      {isChosen && (
                                        <span className={isKey ? 'text-emerald-700' : 'text-rose-700'}>
                                          ● Jawaban Siswa
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              {studentChosenArr.length === 0 && (
                                <p className="col-span-full text-xs italic text-rose-600">
                                  *Siswa tidak memilih jawaban pada nomor ini.
                                </p>
                              )}
                            </div>
                          )}

                          {/* TAMPILAN JAWABAN BENAR/SALAH TUNGGAL */}
                          {q.type === 'BS' && !Array.isArray(q.statements) && (
                            <div className="flex flex-wrap gap-3 text-xs bg-white p-3 rounded-xl border border-slate-200">
                              <div>
                                Jawaban Siswa:{' '}
                                <b className={isCorrect ? 'text-emerald-700' : 'text-rose-600'}>
                                  {evalInfo.studentAnswer || '(Kosong)'}
                                </b>
                              </div>
                              <div>•</div>
                              <div>
                                Kunci Jawaban: <b className="text-emerald-700">{q.correctAnswer}</b>
                              </div>
                            </div>
                          )}

                          {/* TAMPILAN JAWABAN BENAR/SALAH TABEL */}
                          {q.type === 'BS' && Array.isArray(q.statements) && (
                            <div className="overflow-x-auto bg-white rounded-xl border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">Pernyataan</th>
                                    <th className="px-3 py-2 text-center">Jawaban Siswa</th>
                                    <th className="px-3 py-2 text-center">Kunci</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {q.statements.map((st, sIdx) => {
                                    const sAns = evalInfo.studentAnswer?.[sIdx];
                                    const rowOk = sAns === st.answer;
                                    return (
                                      <tr key={sIdx}>
                                        <td className="px-3 py-2">
                                          <MathText text={st.text} />
                                        </td>
                                        <td
                                          className={`px-3 py-2 text-center font-bold ${
                                            rowOk ? 'text-emerald-700' : 'text-rose-600'
                                          }`}
                                        >
                                          {sAns || '-'} {rowOk ? '✓' : '✕'}
                                        </td>
                                        <td className="px-3 py-2 text-center font-bold text-emerald-700">
                                          {st.answer}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* TAMPILAN JAWABAN MENJODOHKAN */}
                          {q.type === 'MENJODOHKAN' && (
                            <div className="overflow-x-auto bg-white rounded-xl border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">Premis (Kiri)</th>
                                    <th className="px-3 py-2">Pasangan Jawaban Siswa</th>
                                    <th className="px-3 py-2">Kunci Pasangan</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(q.pairs || []).map((pair, pIdx) => {
                                    const sPair = evalInfo.studentAnswer?.[pIdx];
                                    const pairOk = sPair === pair.right;
                                    return (
                                      <tr key={pIdx}>
                                        <td className="px-3 py-2 font-medium">
                                          <MathText text={pair.left} />
                                        </td>
                                        <td
                                          className={`px-3 py-2 font-bold ${
                                            pairOk ? 'text-emerald-700' : 'text-rose-600'
                                          }`}
                                        >
                                          {sPair ? <MathText text={sPair} /> : '(Kosong)'} {pairOk ? '✓' : '✕'}
                                        </td>
                                        <td className="px-3 py-2 font-bold text-emerald-700">
                                          <MathText text={pair.right} />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* TAMPILAN JAWABAN ESAI */}
                          {q.type === 'ESAI' && (
                            <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                              <span className="font-bold text-slate-500 block">Jawaban Esai Siswa:</span>
                              <p className="text-slate-800 text-sm whitespace-pre-wrap">
                                {evalInfo.studentAnswer || (
                                  <em className="text-slate-400">Tidak dijawab oleh siswa</em>
                                )}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {displayedList.length === 0 && (
                      <div className="text-center py-8 text-sm text-emerald-700 font-bold bg-emerald-50 rounded-2xl border border-emerald-200">
                        Luar biasa! Tidak ada jawaban salah pada ujian ini.
                      </div>
                    )}

                    {/* KOTAK CATATAN / FEEDBACK GURU */}
                    <div className="bg-indigo-50/70 border border-indigo-200 p-4 rounded-2xl space-y-2">
                      <label className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                        <MessageSquare className="w-4 h-4 text-indigo-600" />
                        <span>Catatan / Feedback Guru untuk Siswa Ini (Opsional)</span>
                      </label>
                      <textarea
                        rows="2"
                        value={teacherNoteInput}
                        onChange={(e) => setTeacherNoteInput(e.target.value)}
                        placeholder="Contoh: Pemahaman materi skala peta sudah baik, tingkatkan ketelitian pada soal nomor 14 dan 22..."
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs text-slate-800"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={handleSaveTeacherNote}
                          className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 transition"
                        >
                          {savingNote ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>{savingNote ? 'Menyimpan...' : 'Simpan Catatan'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
