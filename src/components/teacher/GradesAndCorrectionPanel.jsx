import React, { useState, useEffect, useMemo, useCallback } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet, CheckSquare, Trash2, RefreshCw,
  Eye, CheckCircle2, XCircle, AlertTriangle, BarChart3,
  Users, Filter, MessageSquare, Save, HelpCircle, UserX, Edit3, Calculator
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  calculateAutoQuestionScore,
  getPGCorrectAnswers,
  normalizeQuestionsScale100,
  calculateExamScores,
} from '../../utils/examHelpers';
import MathText from '../common/MathText';

export default function GradesAndCorrectionPanel({
  exams = [],
  myExams = [],
  mySubmissions = [],
  users = [],
  openEssayGradingModal,
  refreshData,
  showToast,
  onSubmissionsLoaded,
}) {
  // Sub-tab utama: 'list' (Daftar Nilai Siswa) | 'analysis' (Analisis Butir Soal)
  const [subTab, setSubTab] = useState('list');

  // Filter utama: Wajib pilih kelas terlebih dahulu ('') sebelum menarik & menampilkan data!
  const [gradeClassFilter, setGradeClassFilter] = useState('');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');

  // State penampung submissions hasil query on-demand sesuai kelas yang dipilih
  const [fetchedSubmissions, setFetchedSubmissions] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);

  // Filter status cepat & KKM
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | PENDING_ESSAY | PASSED | FAILED | NOT_SUBMITTED
  const [kkmValue, setKkmValue] = useState(75);

  // State Hapus Submission & Hitung Ulang Massal
  const [deletingSubId, setDeletingSubId] = useState(null);
  const [recalculatingAll, setRecalculatingAll] = useState(false);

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

  const isClassSelected = Boolean(gradeClassFilter);

  // Tarik submissions langsung dari Supabase khusus untuk kelas & paket soal yang dipilih
  const fetchClassSubmissionsFromDB = useCallback(async () => {
    if (!gradeClassFilter) {
      setFetchedSubmissions([]);
      if (typeof onSubmissionsLoaded === 'function') onSubmissionsLoaded([]);
      return;
    }

    setLoadingSubmissions(true);
    try {
      const classStudentIds = users
        .filter(
          (u) =>
            u.role === 'siswa' &&
            String(u.class_name || '').trim().toUpperCase() === gradeClassFilter
        )
        .map((u) => u.id);

      const relevantExamIds = myExams
        .filter((e) => {
          if (gradeSubjectFilter !== 'ALL' && e.subject !== gradeSubjectFilter) return false;
          const target = String(e.target_class || '').toUpperCase();
          const tokens = target.split(/[,;/\s]+/).filter(Boolean);
          return target === gradeClassFilter || tokens.includes(gradeClassFilter);
        })
        .map((e) => e.id);

      if (classStudentIds.length === 0 || relevantExamIds.length === 0) {
        setFetchedSubmissions([]);
        if (typeof onSubmissionsLoaded === 'function') onSubmissionsLoaded([]);
        return;
      }

      const { data, error } = await supabase
        .from('submissions')
        .select(
          'id, exam_id, student_id, answers, pg_score, essay_score, essay_detail, total_score, is_essay_graded, status, termination_reason, violations, allow_retake, teacher_note, submitted_at'
        )
        .in('student_id', classStudentIds)
        .in('exam_id', relevantExamIds)
        .order('submitted_at', { ascending: false });

      if (error) {
        showToast(`Gagal menarik data nilai: ${error.message}`, 'error');
        setFetchedSubmissions([]);
        if (typeof onSubmissionsLoaded === 'function') onSubmissionsLoaded([]);
      } else {
        const rows = data || [];
        setFetchedSubmissions(rows);
        if (typeof onSubmissionsLoaded === 'function') onSubmissionsLoaded(rows);
      }
    } finally {
      setLoadingSubmissions(false);
    }
  }, [gradeClassFilter, gradeSubjectFilter, users, myExams, showToast, onSubmissionsLoaded]);

  useEffect(() => {
    fetchClassSubmissionsFromDB();
  }, [fetchClassSubmissionsFromDB]);

  // Sumber data aktif: hasil query on-demand (atau fallback ke prop jika masih ada)
  const activeTeacherSubmissions = isClassSelected
    ? fetchedSubmissions
    : mySubmissions;

  // Helper mengambil objek exam beserta array questions secara on-demand & ternormalisasi skala 100
  const getFullExam = async (examId) => {
    if (!examId) return null;
    if (fullExamsCache[examId]) return fullExamsCache[examId];

    const localExam = exams.find((e) => String(e.id) === String(examId));
    if (localExam && Array.isArray(localExam.questions) && localExam.questions.length > 0) {
      const normalized = {
        ...localExam,
        questions: normalizeQuestionsScale100(localExam.questions),
      };
      setFullExamsCache((prev) => ({ ...prev, [examId]: normalized }));
      return normalized;
    }

    setLoadingExamDetail(true);
    try {
      const { data, error } = await supabase
        .from('exams')
        .select('*')
        .eq('id', examId)
        .single();
      if (!error && data) {
        const normalized = {
          ...data,
          questions: normalizeQuestionsScale100(data.questions || []),
        };
        setFullExamsCache((prev) => ({ ...prev, [examId]: normalized }));
        return normalized;
      }
    } finally {
      setLoadingExamDetail(false);
    }
    return localExam || null;
  };

  // Hitung ulang seluruh nilai pada kelas/mapel aktif menggunakan rumus resmi terbaru
  const handleRecalculateClassGrades = async () => {
    if (!isClassSelected || recalculatingAll) return;
    if (baseFilteredSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada kelas ini untuk dihitung ulang.', 'error');
      return;
    }

    setRecalculatingAll(true);
    try {
      const uniqueExamIds = [...new Set(baseFilteredSubmissions.map((s) => s.exam_id).filter(Boolean))];
      const examMap = {};
      for (const exId of uniqueExamIds) {
        const fullEx = await getFullExam(exId);
        if (fullEx) examMap[exId] = fullEx;
      }

      let fixedCount = 0;
      const updatePromises = [];

      for (const sub of baseFilteredSubmissions) {
        const fullEx = examMap[sub.exam_id];
        if (!fullEx || !Array.isArray(fullEx.questions)) continue;

        const calc = calculateExamScores(
          fullEx.questions,
          sub.answers || {},
          sub.essay_detail || {},
          Boolean(sub.is_essay_graded)
        );

        if (
          Number(sub.pg_score) !== calc.pgScore ||
          Number(sub.essay_score) !== calc.essayScore ||
          Number(sub.total_score) !== calc.totalScore
        ) {
          fixedCount += 1;
          updatePromises.push(
            supabase
              .from('submissions')
              .update({
                pg_score: calc.pgScore,
                essay_score: calc.essayScore,
                total_score: calc.totalScore,
              })
              .eq('id', sub.id)
          );
        }
      }

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      showToast(
        fixedCount > 0
          ? `Berhasil menyinkronkan ulang ${fixedCount} nilai siswa agar 100% akurat!`
          : 'Seluruh nilai siswa pada kelas ini sudah sesuai perhitungan terbaru.'
      );
      await fetchClassSubmissionsFromDB();
      if (refreshData) await refreshData();
    } catch (err) {
      showToast(`Gagal menghitung ulang nilai: ${err.message}`, 'error');
    } finally {
      setRecalculatingAll(false);
    }
  };

  // Daftar kelas yang tersedia (dinormalisasi uppercase)
  const availableGradeClasses = useMemo(() => {
    const set = new Set();
    myExams.forEach((e) => {
      const raw = String(e.target_class || '').trim().toUpperCase();
      if (!raw) return;
      raw.split(/[,;/]+/).forEach((part) => {
        const clean = part.trim();
        if (clean) set.add(clean);
      });
    });
    if (set.size === 0) {
      users
        .filter((u) => u.role === 'siswa' && u.class_name)
        .forEach((u) => set.add(String(u.class_name).trim().toUpperCase()));
    }
    return Array.from(set).sort();
  }, [myExams, users]);

  // Daftar mapel khusus kelas yang sedang dipilih
  const availableGradeSubjects = useMemo(() => {
    if (!isClassSelected) return [];
    const set = new Set();
    myExams.forEach((e) => {
      const target = String(e.target_class || '').toUpperCase();
      const tokens = target.split(/[,;/\s]+/).filter(Boolean);
      if (target === gradeClassFilter || tokens.includes(gradeClassFilter)) {
        if (e.subject) set.add(e.subject);
      }
    });
    return Array.from(set).sort();
  }, [isClassSelected, gradeClassFilter, myExams]);

  // Paket ujian yang cocok dengan filter Kelas & Mapel saat ini
  const matchingExams = useMemo(() => {
    if (!isClassSelected) return [];
    return myExams.filter((ex) => {
      const target = String(ex.target_class || '').toUpperCase();
      const tokens = target.split(/[,;/\s]+/).filter(Boolean);
      if (target !== gradeClassFilter && !tokens.includes(gradeClassFilter)) return false;
      if (gradeSubjectFilter !== 'ALL' && ex.subject !== gradeSubjectFilter) return false;
      return true;
    });
  }, [isClassSelected, myExams, gradeClassFilter, gradeSubjectFilter]);

  // Filter dasar submission berdasarkan Kelas (wajib dipilih) dan Mata Pelajaran
  const baseFilteredSubmissions = useMemo(() => {
    if (!isClassSelected) return [];
    return activeTeacherSubmissions.filter((sub) => {
      const stu = users.find((u) => String(u.id) === String(sub.student_id));
      const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
      const stuCls = String(stu?.class_name || '').trim().toUpperCase();
      if (stuCls !== gradeClassFilter) return false;
      if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
      return true;
    });
  }, [isClassSelected, activeTeacherSubmissions, users, exams, gradeClassFilter, gradeSubjectFilter]);

  // Daftar siswa yang BELUM mengerjakan pada kelas yang dipilih
  const notSubmittedStudents = useMemo(() => {
    if (!isClassSelected) return [];
    const classStudents = users.filter(
      (u) =>
        u.role === 'siswa' &&
        String(u.class_name || '').trim().toUpperCase() === gradeClassFilter
    );
    const submittedIds = new Set(baseFilteredSubmissions.map((s) => String(s.student_id)));
    return classStudents
      .filter((stu) => !submittedIds.has(String(stu.id)))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [isClassSelected, gradeClassFilter, users, baseFilteredSubmissions]);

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
    if (!isClassSelected || statusFilter === 'NOT_SUBMITTED') return [];
    return baseFilteredSubmissions
      .filter((sub) => {
        const score = Number(sub.total_score) || 0;

        if (statusFilter === 'PENDING_ESSAY') return !sub.is_essay_graded;
        if (statusFilter === 'PASSED') return score >= Number(kkmValue);
        if (statusFilter === 'FAILED') return score < Number(kkmValue);
        return true;
      })
      .sort((a, b) => {
        const stuA = users.find((u) => String(u.id) === String(a.student_id));
        const stuB = users.find((u) => String(u.id) === String(b.student_id));
        const clsCmp = (stuA?.class_name || '').localeCompare(stuB?.class_name || '');
        if (clsCmp !== 0) return clsCmp;
        return (stuA?.name || '').localeCompare(stuB?.name || '');
      });
  }, [isClassSelected, baseFilteredSubmissions, statusFilter, kkmValue, users]);

  // Pastikan soal lengkap (questions) sudah dimuat sebelum membuka modal koreksi esai
  const handleTriggerEssayGrading = async (sub) => {
    const fullExam = await getFullExam(sub.exam_id);
    if (!fullExam || !Array.isArray(fullExam.questions)) {
      showToast('Gagal memuat daftar soal ujian untuk koreksi esai.', 'error');
      return;
    }
    const essayQuestions = fullExam.questions.filter((q) => q.type === 'ESAI');
    if (essayQuestions.length === 0) {
      showToast('Paket ujian ini tidak memiliki soal Esai.', 'error');
      return;
    }
    if (typeof openEssayGradingModal === 'function') {
      openEssayGradingModal(sub, fullExam);
    } else {
      showToast('Fungsi modal koreksi esai belum terhubung di Dashboard.', 'error');
    }
  };

  // Buka Modal Detail Per Orangan + Otomatis Sinkronkan Nilai jika di DB masih nilai lama yang meleset
  const handleOpenStudentDetail = async (sub) => {
    const fullExam = await getFullExam(sub.exam_id);
    if (!fullExam || !Array.isArray(fullExam.questions)) {
      showToast('Gagal memuat daftar butir soal ujian.', 'error');
      return;
    }

    const recalc = calculateExamScores(
      fullExam.questions,
      sub.answers || {},
      sub.essay_detail || {},
      Boolean(sub.is_essay_graded)
    );

    let syncedSub = sub;
    if (
      Number(sub.pg_score) !== recalc.pgScore ||
      Number(sub.essay_score) !== recalc.essayScore ||
      Number(sub.total_score) !== recalc.totalScore
    ) {
      syncedSub = {
        ...sub,
        pg_score: recalc.pgScore,
        essay_score: recalc.essayScore,
        total_score: recalc.totalScore,
      };
      await supabase
        .from('submissions')
        .update({
          pg_score: recalc.pgScore,
          essay_score: recalc.essayScore,
          total_score: recalc.totalScore,
        })
        .eq('id', sub.id);
      await fetchClassSubmissionsFromDB();
    }

    const student = users.find((u) => String(u.id) === String(sub.student_id));
    setOnlyWrongToggle(false);
    setEditingKeyQId(null);
    setDraftAnswerKeys([]);
    setTeacherNoteInput(syncedSub.teacher_note || '');
    setDetailModalData({ sub: syncedSub, exam: fullExam, student });
  };

  // Simpan Ralat Kunci Jawaban & Hitung Ulang Nilai Massal Satu Paket Ujian
  const handleSaveCorrectedAnswerKey = async (questionId) => {
    if (!detailModalData || recalculatingKey || draftAnswerKeys.length === 0) return;
    const targetExam = detailModalData.exam;
    const currentQuestions = normalizeQuestionsScale100(targetExam.questions || []);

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
      const updatedQuestions = currentQuestions.map((q) =>
        q.id === questionId ? { ...q, correctAnswer: normalizedNewKey } : q
      );

      const { error: examUpdateErr } = await supabase
        .from('exams')
        .update({ questions: updatedQuestions })
        .eq('id', targetExam.id);

      if (examUpdateErr) {
        showToast(`Gagal memperbarui kunci soal: ${examUpdateErr.message}`, 'error');
        return;
      }

      const { data: examSubs, error: subsFetchErr } = await supabase
        .from('submissions')
        .select('id, answers, pg_score, essay_score, essay_detail, is_essay_graded, total_score')
        .eq('exam_id', targetExam.id);

      if (subsFetchErr) {
        showToast(`Kunci soal tersimpan, namun gagal menarik data nilai siswa: ${subsFetchErr.message}`, 'error');
        return;
      }

      let changedCount = 0;
      let updatedActiveSub = detailModalData.sub;
      const updatePromises = [];

      (examSubs || []).forEach((s) => {
        const resScore = calculateExamScores(
          updatedQuestions,
          s.answers,
          s.essay_detail || {},
          Boolean(s.is_essay_graded)
        );

        if (s.id === detailModalData.sub.id) {
          updatedActiveSub = {
            ...detailModalData.sub,
            pg_score: resScore.pgScore,
            total_score: resScore.totalScore,
          };
        }

        if (Number(s.pg_score) !== resScore.pgScore || Number(s.total_score) !== resScore.totalScore) {
          changedCount += 1;
          updatePromises.push(
            supabase
              .from('submissions')
              .update({ pg_score: resScore.pgScore, total_score: resScore.totalScore })
              .eq('id', s.id)
          );
        }
      });

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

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

      await fetchClassSubmissionsFromDB();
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
      await fetchClassSubmissionsFromDB();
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

  // Target ujian untuk tab Analisis Butir Soal
  const activeAnalysisExam = useMemo(() => {
    if (!isClassSelected) return null;
    if (matchingExams.length === 1) return matchingExams[0];
    if (gradeSubjectFilter !== 'ALL' && matchingExams.length > 0) {
      return matchingExams[0];
    }
    return null;
  }, [isClassSelected, matchingExams, gradeSubjectFilter]);

  const handleSwitchToAnalysis = async () => {
    setSubTab('analysis');
    if (activeAnalysisExam?.id) {
      await getFullExam(activeAnalysisExam.id);
    }
  };

  // Hitung Analisis Butir Soal
  const itemAnalysisRows = useMemo(() => {
    if (!isClassSelected || subTab !== 'analysis' || !activeAnalysisExam?.id) return [];
    const rawExamObj =
      fullExamsCache[activeAnalysisExam.id] ||
      exams.find((e) => String(e.id) === String(activeAnalysisExam.id));
    if (!rawExamObj || !Array.isArray(rawExamObj.questions)) return [];

    const normalizedQuestions = normalizeQuestionsScale100(rawExamObj.questions);
    const relevantSubs = baseFilteredSubmissions.filter(
      (s) => String(s.exam_id) === String(rawExamObj.id)
    );
    if (relevantSubs.length === 0) return [];

    return normalizedQuestions.map((q, idx) => {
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
  }, [isClassSelected, subTab, activeAnalysisExam, fullExamsCache, exams, baseFilteredSubmissions]);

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
        await fetchClassSubmissionsFromDB();
      }
    } finally {
      setDeletingSubId(null);
    }
  };

  const exportGradesToExcel = () => {
    if (!isClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mengunduh rekap nilai.', 'error');
      return;
    }
    const targetList = finalFilteredSubmissions;
    if (targetList.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih untuk diunduh.', 'error');
      return;
    }

    const rows = targetList.map((sub, idx) => {
      const stu = users.find((u) => String(u.id) === String(sub.student_id));
      const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
      const score = Number(sub.total_score) || 0;
      return {
        No: idx + 1,
        No_Peserta: stu?.exam_number || '-',
        NISN_Username: stu?.username || '-',
        Nama_Siswa: stu?.name || '-',
        Kelas: stu?.class_name || '-',
        Mata_Pelajaran: ex?.subject || '-',
        Judul_Ujian: ex?.title || '-',
        Skor_Objektif_100: sub.pg_score,
        Skor_Esai_100: sub.essay_score,
        Nilai_Akhir: score,
        Keterangan_KKM: score >= Number(kkmValue) ? `Tuntas (>= ${kkmValue})` : `Belum Tuntas (< ${kkmValue})`,
        Status_Koreksi: sub.is_essay_graded ? 'Final' : 'Menunggu Koreksi Esai',
        Catatan_Guru: sub.teacher_note || '-',
        Status_Ujian: sub.status === 'terminated' ? 'Dihentikan (Pelanggaran 3x)' : 'Selesai Normal',
      };
    });

    const filterTag =
      gradeSubjectFilter !== 'ALL'
        ? `Kelas_${gradeClassFilter}_${gradeSubjectFilter.replace(/\s+/g, '_')}`
        : `Kelas_${gradeClassFilter}`;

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
              Pilih kelas terlebih dahulu untuk menarik dan menampilkan rekap nilai (Proporsi Campuran: <b>60% Objektif + 40% Esai</b>).
            </p>
          </div>
          {isClassSelected && (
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
                type="button"
                disabled={recalculatingAll}
                onClick={handleRecalculateClassGrades}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition"
                title="Sinkronkan ulang seluruh skor objektif, esai, dan nilai akhir kelas ini"
              >
                {recalculatingAll ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Calculator className="w-4 h-4" />
                )}
                <span>{recalculatingAll ? 'Menghitung Ulang...' : 'Hitung Ulang Nilai'}</span>
              </button>
              <button
                onClick={exportGradesToExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Download Excel ({finalFilteredSubmissions.length})</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              1. Pilih Kelas Tujuan (Wajib)
            </label>
            <select
              value={gradeClassFilter}
              onChange={async (e) => {
                const val = e.target.value;
                setGradeClassFilter(val);
                setGradeSubjectFilter('ALL');
                setStatusFilter('ALL');
                if (subTab === 'analysis' && val) {
                  const target = myExams.find((ex) => {
                    const targetCls = String(ex.target_class || '').toUpperCase();
                    const tokens = targetCls.split(/[,;/\s]+/).filter(Boolean);
                    return targetCls === val || tokens.includes(val);
                  });
                  if (target) await getFullExam(target.id);
                }
              }}
              className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                !isClassSelected
                  ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                  : 'border-slate-300 text-slate-700 bg-white'
              }`}
            >
              <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
              {availableGradeClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              2. Filter Mata Pelajaran
            </label>
            <select
              disabled={!isClassSelected}
              value={gradeSubjectFilter}
              onChange={async (e) => {
                const val = e.target.value;
                setGradeSubjectFilter(val);
                if (subTab === 'analysis' && val !== 'ALL') {
                  const target = myExams.find((ex) => {
                    const targetCls = String(ex.target_class || '').toUpperCase();
                    const tokens = targetCls.split(/[,;/\s]+/).filter(Boolean);
                    return ex.subject === val && (targetCls === gradeClassFilter || tokens.includes(gradeClassFilter));
                  });
                  if (target) await getFullExam(target.id);
                }
              }}
              className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold ${
                !isClassSelected
                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  : 'border-slate-300 text-slate-700 bg-white'
              }`}
            >
              {!isClassSelected ? (
                <option value="ALL">Pilih kelas terlebih dahulu...</option>
              ) : (
                <>
                  <option value="ALL">Semua Mata Pelajaran (Kelas {gradeClassFilter})</option>
                  {availableGradeSubjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>
        </div>
      </div>

      {/* JIKA KELAS BELUM DIPILIH, TAMPILKAN PANDUAN & JANGAN MUAT TABEL DATA */}
      {!isClassSelected ? (
        <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-slate-800 text-sm sm:text-base">
            Silakan Pilih Kelas Terlebih Dahulu
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> di atas untuk menarik dan menampilkan daftar nilai siswa kelas tujuan.
          </p>
        </div>
      ) : loadingSubmissions ? (
        <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
          <RefreshCw className="w-7 h-7 animate-spin text-indigo-600 mx-auto" />
          <p className="text-xs font-bold text-slate-600">
            Menarik data nilai Kelas {gradeClassFilter} dari database...
          </p>
        </div>
      ) : (
        <>
          {/* NAVIGASI SUB-TAB: DAFTAR NILAI SISWA vs ANALISIS BUTIR SOAL */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex bg-slate-200/80 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setSubTab('list')}
                className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  subTab === 'list' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Daftar Nilai Siswa ({baseFilteredSubmissions.length})</span>
              </button>
              <button
                type="button"
                onClick={handleSwitchToAnalysis}
                className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  subTab === 'analysis' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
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
                  {
                    id: 'NOT_SUBMITTED',
                    label: `Belum Mengerjakan (${statusCounts.notSubmitted})`,
                    activeCls: 'bg-slate-600 text-white',
                  },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                      statusFilter === pill.id
                        ? `${pill.activeCls} border-transparent shadow-2xs`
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
                    <span>Daftar Siswa Belum Mengerjakan — Kelas {gradeClassFilter} ({notSubmittedStudents.length} Siswa)</span>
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
                          <th className="px-4 py-3">Objektif / Esai (Skala 100)</th>
                          <th className="px-4 py-3">Nilai Akhir (KKM {kkmValue})</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Aksi & Koreksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {finalFilteredSubmissions.map((sub) => {
                          const stu = users.find((u) => String(u.id) === String(sub.student_id));
                          const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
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
                                Obj: <b>{sub.pg_score}</b> | Esai: <b>{sub.essay_score}</b>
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
                                  <div className="relative group">
                                    <button
                                      type="button"
                                      disabled={loadingExamDetail}
                                      onClick={() => handleTriggerEssayGrading(sub)}
                                      className="p-2 bg-indigo-50 hover:bg-indigo-600 text-indigo-600 hover:text-white rounded-lg transition disabled:opacity-50"
                                    >
                                      {loadingExamDetail ? (
                                        <RefreshCw className="w-4 h-4 animate-spin" />
                                      ) : (
                                        <CheckSquare className="w-4 h-4" />
                                      )}
                                    </button>
                                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 bg-slate-800 text-white text-[11px] font-semibold rounded-md shadow-lg whitespace-nowrap z-30">
                                      Koreksi Esai
                                      <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
                                    </span>
                                  </div>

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
                              Tidak ada data nilai ujian pada kelas <b>{gradeClassFilter}</b> dengan filter status ini.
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
                  <p className="font-bold text-slate-700 text-sm">Pilih Mata Pelajaran Terlebih Dahulu</p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Silakan pilih <b>Filter Mata Pelajaran</b> di atas untuk melihat analisis tingkat kesulitan setiap nomor soal pada kelas <b>{gradeClassFilter}</b>.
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
                    Paket Ujian: {activeAnalysisExam.title} ({activeAnalysisExam.subject} • Kelas {gradeClassFilter})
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
        </>
      )}

      {/* MODAL DETAIL JAWABAN PER ORANGAN & RALAT KUNCI MASSAL */}
      {detailModalData && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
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

            {(() => {
              const allQuestions = normalizeQuestionsScale100(detailModalData.exam?.questions || []);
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
                            handleTriggerEssayGrading(targetSub);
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
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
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
                                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 shadow-2xs transition"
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
