import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  PlusCircle, BookOpen, Activity, Award, FileText, Edit3, RefreshCw,
  FileSpreadsheet, Download, Upload, Volume2, Image as ImageIcon,
  Plus, Trash2, Copy, CheckSquare, CheckCircle2, XCircle, Printer, Calendar, ShieldCheck,
  Calculator, AlertCircle
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { generateToken, calculateAutoQuestionScore } from '../../utils/examHelpers';
import { compressQuestionImage, readQuestionAudioFile } from '../../utils/mediaUpload';
import TabButton from '../common/TabButton';
import MathText from '../common/MathText';
import CloneExamModal from '../shared/CloneExamModal';
import LiveMonitoringPanel from '../shared/LiveMonitoringPanel';
import BeritaAcaraAttendancePanel from '../shared/BeritaAcaraAttendancePanel';

/**
 * Menghitung distribusi bobot tiap soal agar total seluruh paket soal SELALU pas = 100.
 * - Soal ESAI menggunakan poin yang ditentukan guru.
 * - Soal non-ESAI (PG, BS, MENJODOHKAN) otomatis membagi rata sisa kuota (100 - totalEsai).
 */
function normalizeQuestionsTo100(questionList) {
  if (!Array.isArray(questionList) || questionList.length === 0) return [];

  const essayQuestions = questionList.filter((q) => q.type === 'ESAI');
  const autoQuestions = questionList.filter((q) => q.type !== 'ESAI');

  const totalEssayPoints = essayQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
  const remainingForAuto = Math.max(0, 100 - totalEssayPoints);

  if (autoQuestions.length === 0) {
    return questionList.map((q) => ({
      ...q,
      points: Number(q.points) || 0,
    }));
  }

  // Bagi rata sisa poin ke soal non-esai dengan presisi 2 desimal agar jumlahnya tepat remainingForAuto
  const totalAutoCents = Math.round(remainingForAuto * 100);
  const baseCents = Math.floor(totalAutoCents / autoQuestions.length);
  const remainderCents = totalAutoCents % autoQuestions.length;

  let autoIdx = 0;
  return questionList.map((q) => {
    if (q.type === 'ESAI') {
      return { ...q, points: Number(q.points) || 0 };
    }
    const ptsCents = baseCents + (autoIdx < remainderCents ? 1 : 0);
    autoIdx += 1;
    return {
      ...q,
      points: Number((ptsCents / 100).toFixed(2)),
    };
  });
}

export default function TeacherDashboard({ currentUser, exams, submissions, users, schedules = [], refreshData, showToast }) {
  const [tab, setTab] = useState('create'); // create | my_exams | all_schedules | proctor_schedules | live | grades | berita_acara
  const [editingExamId, setEditingExamId] = useState(null);
  const [cloningExam, setCloningExam] = useState(null);
  const [examMeta, setExamMeta] = useState({
    title: '',
    subject: '',
    target_class: '',
    duration_minutes: 60,
    token: generateToken(),
  });
  const [questions, setQuestions] = useState([]);
  const [savingExam, setSavingExam] = useState(false);

  // Loading states untuk aksi upload & hapus
  const [uploadingExcelQ, setUploadingExcelQ] = useState(false);
  const [uploadingMediaQId, setUploadingMediaQId] = useState(null);
  const [deletingExamId, setDeletingExamId] = useState(null);
  const [deletingSubId, setDeletingSubId] = useState(null);

  // State Filter Jadwal Seluruh Ujian & Jadwal Mengawas Saya
  const [allSchedDateFilter, setAllSchedDateFilter] = useState('ALL');
  const [allSchedDayFilter, setAllSchedDayFilter] = useState('ALL');
  const [proctorDateFilter, setProctorDateFilter] = useState('ALL');
  const [proctorDayFilter, setProctorDayFilter] = useState('ALL');

  const [gradingSubmission, setGradingSubmission] = useState(null);
  const [essayScoresInput, setEssayScoresInput] = useState({});
  const [savingEssay, setSavingEssay] = useState(false);

  const [gradeClassFilter, setGradeClassFilter] = useState('ALL');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');
  const [gradeExamFilter, setGradeExamFilter] = useState('ALL');

  const [reportClassFilter, setReportClassFilter] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  // Ringkasan Real-Time Batas Nilai 100
  const scoreSummary = useMemo(() => {
    const essayQs = questions.filter((q) => q.type === 'ESAI');
    const autoQs = questions.filter((q) => q.type !== 'ESAI');
    const totalEssayPoints = Number(
      essayQs.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
    );
    const remainingForAuto = Number(Math.max(0, 100 - totalEssayPoints).toFixed(2));
    const avgAutoPoint =
      autoQs.length > 0 ? Number((remainingForAuto / autoQs.length).toFixed(2)) : 0;

    // Validasi batas
    const isEssayOver100 = totalEssayPoints > 100;
    const isNoRoomForAuto = autoQs.length > 0 && totalEssayPoints >= 100;
    const isEssayOnlyNot100 = autoQs.length === 0 && essayQs.length > 0 && totalEssayPoints !== 100;

    return {
      hasEssay: essayQs.length > 0,
      essayCount: essayQs.length,
      autoCount: autoQs.length,
      totalEssayPoints,
      remainingForAuto,
      avgAutoPoint,
      isEssayOver100,
      isNoRoomForAuto,
      isEssayOnlyNot100,
      isValid: !isEssayOver100 && !isNoRoomForAuto,
    };
  }, [questions]);

  const addQuestion = (type) => {
    const currentEssayTotal = questions
      .filter((q) => q.type === 'ESAI')
      .reduce((sum, q) => sum + (Number(q.points) || 0), 0);

    // Jika guru menambah soal Esai baru, otomatis sarankan poin sesuai sisa kuota (maks 20) agar tidak tembus 100
    const suggestedEssayPoints =
      type === 'ESAI' ? Math.max(5, Math.min(20, Math.max(0, 100 - currentEssayTotal))) : 0;

    const newQ = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      question: '',
      image: null,
      audio: null,
      audioMaxPlays: 0,
      points: suggestedEssayPoints,
      options: type === 'PG' ? { A: '', B: '', C: '', D: '' } : null,
      optionImages: type === 'PG' ? { A: null, B: null, C: null, D: null } : null,
      correctAnswer: type === 'PG' ? 'A' : type === 'BS' ? 'BENAR' : null,
      statements: null,
      pairs:
        type === 'MENJODOHKAN'
          ? [
              { left: '', right: '' },
              { left: '', right: '' },
              { left: '', right: '' },
            ]
          : null,
    };
    setQuestions((prev) => normalizeQuestionsTo100([...prev, newQ]));
  };

  const handleImageUpload = async (qId, file) => {
    if (!file) return;
    setUploadingMediaQId({ id: qId, type: 'image' });
    try {
      const compressedBase64 = await compressQuestionImage(file, 750);
      updateQuestion(qId, 'image', compressedBase64);
      showToast('Gambar berhasil dilampirkan ke soal.');
    } catch (err) {
      showToast('Gagal memproses file gambar.', 'error');
    } finally {
      setUploadingMediaQId(null);
    }
  };

  const handleQuestionPaste = async (e, qId) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) {
          await handleImageUpload(qId, file);
        }
        return;
      }
    }
  };

  const insertMathSnippet = (qId, snippet) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const spacer = q.question && !q.question.endsWith(' ') && !q.question.endsWith('\n') ? ' ' : '';
        return { ...q, question: `${q.question || ''}${spacer}${snippet}` };
      })
    );
  };

  const handleAudioUpload = async (qId, file) => {
    if (!file) return;
    setUploadingMediaQId({ id: qId, type: 'audio' });
    try {
      const audioDataUrl = await readQuestionAudioFile(file);
      updateQuestion(qId, 'audio', audioDataUrl);
      showToast('File audio listening berhasil dilampirkan ke soal!');
    } catch (err) {
      showToast(err.message || 'Gagal membaca file audio.', 'error');
    } finally {
      setUploadingMediaQId(null);
    }
  };

  const updateQuestion = (id, field, value) => {
    setQuestions((prev) => {
      const updated = prev.map((q) => (q.id === id ? { ...q, [field]: value } : q));
      // Jika guru mengubah poin pada soal ESAI, otomatis hitung ulang jatah poin soal non-Esai agar total tetap 100
      if (field === 'points') {
        return normalizeQuestionsTo100(updated);
      }
      return updated;
    });
  };

  const updateOption = (id, optKey, value) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, options: { ...q.options, [optKey]: value } } : q))
    );
  };

  const updateOptionImage = (id, optKey, imageData) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === id
          ? {
              ...q,
              optionImages: {
                ...(q.optionImages || { A: null, B: null, C: null, D: null }),
                [optKey]: imageData,
              },
            }
          : q
      )
    );
  };

  const handleOptionImageUpload = async (qId, optKey, file) => {
    if (!file) return;
    setUploadingMediaQId({ id: qId, type: `opt_${optKey}` });
    try {
      const compressedBase64 = await compressQuestionImage(file, 450);
      updateOptionImage(qId, optKey, compressedBase64);
      showToast(`Gambar berhasil ditambahkan ke Opsi ${optKey}.`);
    } catch (err) {
      showToast(`Gagal memproses gambar untuk Opsi ${optKey}.`, 'error');
    } finally {
      setUploadingMediaQId(null);
    }
  };

  const handleOptionPaste = async (e, qId, optKey) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) {
          await handleOptionImageUpload(qId, optKey, file);
        }
        return;
      }
    }
  };

  const addStatementRow = (qId) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const current = Array.isArray(q.statements) ? q.statements : [];
        return { ...q, statements: [...current, { text: '', answer: 'BENAR' }] };
      })
    );
  };

  const updateStatementRow = (qId, idx, field, value) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const updated = (q.statements || []).map((st, i) => (i === idx ? { ...st, [field]: value } : st));
        return { ...q, statements: updated };
      })
    );
  };

  const removeStatementRow = (qId, idx) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const filtered = (q.statements || []).filter((_, i) => i !== idx);
        return { ...q, statements: filtered };
      })
    );
  };

  const addPairRow = (qId) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const current = q.pairs || [];
        return { ...q, pairs: [...current, { left: '', right: '' }] };
      })
    );
  };

  const updatePairRow = (qId, idx, side, value) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const updated = (q.pairs || []).map((p, i) => (i === idx ? { ...p, [side]: value } : p));
        return { ...q, pairs: updated };
      })
    );
  };

  const removePairRow = (qId, idx) => {
    setQuestions(
      questions.map((q) => {
        if (q.id !== qId) return q;
        const filtered = (q.pairs || []).filter((_, i) => i !== idx);
        return { ...q, pairs: filtered };
      })
    );
  };

  const removeQuestion = (id) => {
    setQuestions((prev) => normalizeQuestionsTo100(prev.filter((q) => q.id !== id)));
  };

  const downloadQuestionTemplate = () => {
    const sampleRows = [
      {
        tipe_soal: 'PG',
        pertanyaan: 'Hasil dari $\\frac{1}{2} + \\frac{1}{4}$ adalah...',
        opsi_a: '$\\frac{2}{6}$',
        opsi_b: '$\\frac{3}{4}$',
        opsi_c: '$\\frac{1}{3}$',
        opsi_d: '$1$',
        kunci_jawaban: 'B',
        bobot_poin: '',
      },
      {
        tipe_soal: 'BS',
        pertanyaan: 'Nilai dari $\\sqrt{16} + 2^3$ adalah $12$.',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: 'BENAR',
        bobot_poin: '',
      },
      {
        tipe_soal: 'MENJODOHKAN',
        pertanyaan: 'Pasangkan negara berikut dengan ibukotanya yang tepat!',
        opsi_a: 'Indonesia = Jakarta | Jepang = Tokyo | Prancis = Paris',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: '',
        bobot_poin: '',
      },
      {
        tipe_soal: 'ESAI',
        pertanyaan: 'Jelaskan secara singkat proses terjadinya fotosintesis pada tumbuhan!',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: '',
        bobot_poin: 25,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Soal');
    XLSX.writeFile(wb, 'Template_Import_Soal_Ujian.xlsx');
  };

  const handleExcelQuestionUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingExcelQ(true);
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const data = XLSX.utils.sheet_to_json(wb.Sheets[wsname]);

        const imported = data
          .filter((row) => row.pertanyaan)
          .map((row, idx) => {
            const rawType = String(row.tipe_soal || 'PG').trim().toUpperCase();
            const type = ['PG', 'BS', 'MENJODOHKAN', 'ESAI'].includes(rawType) ? rawType : 'PG';
            const rawKey = String(row.kunci_jawaban || '').trim().toUpperCase();

            let parsedStatements = null;
            let singleBsAnswer = 'BENAR';
            if (type === 'BS') {
              const rawSt = String(row.opsi_a || '').trim();
              if (rawSt.includes('=')) {
                parsedStatements = rawSt
                  .split('|')
                  .map((chunk) => {
                    const [t, a] = chunk.split('=');
                    const ans = String(a || '').trim().toUpperCase().startsWith('S') ? 'SALAH' : 'BENAR';
                    return { text: (t || '').trim(), answer: ans };
                  })
                  .filter((item) => item.text);
              } else {
                singleBsAnswer = rawKey.startsWith('S') ? 'SALAH' : 'BENAR';
              }
            }

            let parsedPairs = null;
            if (type === 'MENJODOHKAN') {
              const rawPairs = String(row.opsi_a || '').trim();
              parsedPairs = rawPairs
                .split('|')
                .map((chunk) => {
                  const [l, r] = chunk.split('=');
                  return { left: (l || '').trim(), right: (r || '').trim() };
                })
                .filter((p) => p.left && p.right);
            }

            return {
              id: `q_imp_${Date.now()}_${idx}`,
              type,
              question: String(row.pertanyaan).trim(),
              image: null,
              audio: null,
              audioMaxPlays: 0,
              points: type === 'ESAI' ? Number(row.bobot_poin) || 20 : 0,
              options:
                type === 'PG'
                  ? {
                      A: String(row.opsi_a || ''),
                      B: String(row.opsi_b || ''),
                      C: String(row.opsi_c || ''),
                      D: String(row.opsi_d || ''),
                    }
                  : null,
              optionImages: type === 'PG' ? { A: null, B: null, C: null, D: null } : null,
              correctAnswer:
                type === 'PG'
                  ? ['A', 'B', 'C', 'D'].includes(rawKey)
                    ? rawKey
                    : 'A'
                  : type === 'BS' && !parsedStatements
                  ? singleBsAnswer
                  : null,
              statements: parsedStatements,
              pairs: parsedPairs,
            };
          });

        if (imported.length === 0) {
          showToast('Tidak ada soal valid ditemukan di file Excel.', 'error');
          return;
        }

        setQuestions((prev) => normalizeQuestionsTo100([...prev, ...imported]));
        showToast(`Berhasil menambahkan ${imported.length} soal dari Excel (bobot otomatis disesuaikan ke 100)!`);
      } catch (err) {
        showToast('Gagal membaca file Excel soal.', 'error');
      } finally {
        setUploadingExcelQ(false);
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setUploadingExcelQ(false);
      showToast('Gagal membaca file dari perangkat.', 'error');
    };
    reader.readAsBinaryString(file);
  };

  const resetExamForm = () => {
    setEditingExamId(null);
    setExamMeta({
      title: '',
      subject: '',
      target_class: '',
      duration_minutes: 60,
      token: generateToken(),
    });
    setQuestions([]);
  };

  const handleStartEditExam = async (ex) => {
    let fullExam = ex;
    if (!Array.isArray(ex.questions)) {
      const { data, error } = await supabase
        .from('exams')
        .select('*')
        .eq('id', ex.id)
        .single();
      if (error || !data) {
        showToast('Gagal memuat butir soal ujian untuk diedit.', 'error');
        return;
      }
      fullExam = data;
    }

    setEditingExamId(fullExam.id);
    setExamMeta({
      title: fullExam.title || '',
      subject: fullExam.subject || '',
      target_class: fullExam.target_class || '',
      duration_minutes: fullExam.duration_minutes || 60,
      token: fullExam.token || generateToken(),
    });
    const cloned = Array.isArray(fullExam.questions) ? JSON.parse(JSON.stringify(fullExam.questions)) : [];
    setQuestions(normalizeQuestionsTo100(cloned));
    setTab('create');
    showToast(`Mode Edit aktif untuk ujian "${fullExam.title}".`);
  };

  const handleSaveExam = async (e) => {
    e.preventDefault();
    if (questions.length === 0) {
      showToast('Tambahkan minimal 1 butir soal sebelum menyimpan!', 'error');
      return;
    }

    if (scoreSummary.isEssayOver100) {
      showToast(
        `Total poin Esai (${scoreSummary.totalEssayPoints}) melebihi batas maksimal 100! Kurangi bobot esai terlebih dahulu.`,
        'error'
      );
      return;
    }

    if (scoreSummary.isNoRoomForAuto) {
      showToast(
        `Total poin Esai sudah mencapai ${scoreSummary.totalEssayPoints}, sehingga sisa nilai untuk ${scoreSummary.autoCount} soal objektif menjadi 0! Kurangi bobot Esai agar total seluruhnya tetap 100.`,
        'error'
      );
      return;
    }

    if (scoreSummary.isEssayOnlyNot100) {
      showToast(
        `Karena seluruh soal adalah Esai, pastikan total poin seluruh soal Esai tepat 100 (saat ini: ${scoreSummary.totalEssayPoints}).`,
        'error'
      );
      return;
    }

    const finalNormalizedQuestions = normalizeQuestionsTo100(questions);

    setSavingExam(true);
    try {
      const payload = {
        title: examMeta.title.trim(),
        subject: examMeta.subject.trim(),
        target_class: examMeta.target_class.trim().toUpperCase(),
        duration_minutes: Number(examMeta.duration_minutes) || 60,
        token: examMeta.token.trim().toUpperCase(),
        teacher_id: currentUser.id,
        questions: finalNormalizedQuestions,
      };

      let error = null;
      if (editingExamId) {
        const res = await supabase
          .from('exams')
          .update({
            title: payload.title,
            subject: payload.subject,
            target_class: payload.target_class,
            duration_minutes: payload.duration_minutes,
            token: payload.token,
            questions: payload.questions,
          })
          .eq('id', editingExamId);
        error = res.error;
      } else {
        const res = await supabase.from('exams').insert([payload]);
        error = res.error;
      }

      if (error) {
        showToast(`Gagal menyimpan ujian: ${error.message}`, 'error');
      } else {
        showToast(
          editingExamId
            ? `Perubahan ujian "${payload.title}" berhasil disimpan!`
            : `Paket ujian tersimpan! Token Ujian: ${payload.token}`
        );
        resetExamForm();
        await refreshData();
        setTab('my_exams');
      }
    } finally {
      setSavingExam(false);
    }
  };

  const myExams = exams.filter((e) => e.teacher_id === currentUser.id || currentUser.role === 'admin');
  const mySubmissions = submissions.filter((s) => myExams.some((e) => e.id === s.exam_id));

  // Helpers Jadwal Seluruh Ujian & Jadwal Mengawas Saya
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

  const availableScheduleDates = [...new Set(schedules.map((s) => s.exam_date).filter(Boolean))].sort();
  const availableScheduleDays = [...new Set(schedules.map((s) => getDayName(s.exam_date)).filter(Boolean))];

  const isMyProctorSlot = (slot) => {
    const proctor = String(slot.proctor_name || slot.teacher_name || '').trim().toLowerCase();
    const myName = String(currentUser.name || '').trim().toLowerCase();
    return Boolean(proctor && myName && (proctor === myName || proctor.includes(myName) || myName.includes(proctor)));
  };

  const filteredAllSchedules = schedules.filter((sch) => {
    if (allSchedDateFilter !== 'ALL' && sch.exam_date !== allSchedDateFilter) return false;
    if (allSchedDayFilter !== 'ALL' && getDayName(sch.exam_date) !== allSchedDayFilter) return false;
    return true;
  });

  const myProctorSchedules = schedules
    .map((sch) => ({
      ...sch,
      mySlots: (sch.slots || []).filter((sl) => isMyProctorSlot(sl)),
    }))
    .filter((sch) => sch.mySlots.length > 0)
    .filter((sch) => {
      if (proctorDateFilter !== 'ALL' && sch.exam_date !== proctorDateFilter) return false;
      if (proctorDayFilter !== 'ALL' && getDayName(sch.exam_date) !== proctorDayFilter) return false;
      return true;
    });

  const myProctorTotalSessions = schedules.reduce(
    (sum, sch) => sum + (sch.slots || []).filter((sl) => isMyProctorSlot(sl)).length,
    0
  );

  const availableGradeClasses = [
    ...new Set(
      mySubmissions
        .map((s) => users.find((u) => u.id === s.student_id)?.class_name)
        .filter(Boolean)
    ),
  ].sort();

  const availableGradeSubjects = [...new Set(myExams.map((e) => e.subject).filter(Boolean))].sort();

  const filteredGradeSubmissions = mySubmissions.filter((sub) => {
    const stu = users.find((u) => u.id === sub.student_id);
    const ex = exams.find((e) => e.id === sub.exam_id);
    if (gradeClassFilter !== 'ALL' && stu?.class_name !== gradeClassFilter) return false;
    if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
    if (gradeExamFilter !== 'ALL' && sub.exam_id !== gradeExamFilter) return false;
    return true;
  });

  const openEssayGradingModal = async (sub) => {
    let examObj = exams.find((e) => e.id === sub.exam_id);
    if (examObj && !Array.isArray(examObj.questions)) {
      const { data, error } = await supabase.from('exams').select('*').eq('id', examObj.id).single();
      if (error || !data) {
        showToast('Gagal memuat butir soal ujian dari server.', 'error');
        return;
      }
      examObj = data;
    }
    const initialScores = {
      _manual_essay: sub.essay_detail?._manual_essay ?? sub.essay_score ?? 0,
    };
    examObj?.questions?.forEach((q) => {
      if (q.type === 'ESAI') {
        initialScores[q.id] = sub.essay_detail?.[q.id] ?? 0;
      }
    });
    setEssayScoresInput(initialScores);
    setGradingSubmission({ sub, exam: examObj });
  };

  const handleSaveEssayGrades = async () => {
    if (!gradingSubmission || savingEssay) return;
    const { sub, exam } = gradingSubmission;

    if (!exam || !Array.isArray(exam.questions)) {
      showToast('Data paket soal ujian tidak ditemukan.', 'error');
      return;
    }

    setSavingEssay(true);
    try {
      const normalizedQs = normalizeQuestionsTo100(exam.questions);
      const essayQs = normalizedQs.filter((q) => q.type === 'ESAI');
      let totalEssayEarned = 0;
      let totalAutoEarned = 0;
      const normalizedDetail = {};

      normalizedQs.forEach((q) => {
        const pts = Number(q.points) || 0;

        if (q.type === 'ESAI') {
          const rawVal = Number(essayScoresInput[q.id]);
          const given = Number.isFinite(rawVal) ? Math.min(pts, Math.max(0, rawVal)) : 0;
          totalEssayEarned += given;
          normalizedDetail[q.id] = given;
        } else {
          totalAutoEarned += calculateAutoQuestionScore(q, sub.answers?.[q.id]);
        }
      });

      if (essayQs.length === 0) {
        const manualVal = Number(essayScoresInput._manual_essay);
        const safeManual = Number.isFinite(manualVal) ? Math.min(100, Math.max(0, manualVal)) : 0;
        totalEssayEarned = safeManual;
        normalizedDetail._manual_essay = safeManual;
      }

      // Mentok maksimal di angka 100
      const finalScore = Math.min(100, Math.round(totalAutoEarned + totalEssayEarned));

      const { error } = await supabase
        .from('submissions')
        .update({
          pg_score: Number(Math.min(100, totalAutoEarned).toFixed(2)),
          essay_score: Number(Math.min(100, totalEssayEarned).toFixed(2)),
          essay_detail: normalizedDetail,
          total_score: finalScore,
          is_essay_graded: true,
        })
        .eq('id', sub.id);

      if (error) {
        showToast(`Gagal menyimpan nilai esai: ${error.message}`, 'error');
        return;
      }

      showToast(`Nilai akhir berhasil diperbarui menjadi ${finalScore} (Skala Maksimal 100)!`);
      setGradingSubmission(null);
      if (refreshData) await refreshData();
    } catch (err) {
      showToast(`Terjadi kesalahan sistem: ${err.message}`, 'error');
    } finally {
      setSavingEssay(false);
    }
  };

  const handleDeleteExam = async (examObj) => {
    const relatedCount = submissions.filter((s) => s.exam_id === examObj.id).length;
    const warningMsg =
      relatedCount > 0
        ? `PERINGATAN: Paket ujian "${examObj.title}" memiliki ${relatedCount} data nilai siswa!\nMenghapus paket soal ini akan ikut menghapus seluruh nilai siswa pada ujian tersebut.\n\nLanjutkan hapus permanen?`
        : `Hapus paket ujian "${examObj.title}" secara permanen?`;

    if (!window.confirm(warningMsg)) return;

    setDeletingExamId(examObj.id);
    try {
      await supabase.from('submissions').delete().eq('exam_id', examObj.id);
      const { error } = await supabase.from('exams').delete().eq('id', examObj.id);

      if (error) {
        showToast(`Gagal menghapus ujian: ${error.message}`, 'error');
      } else {
        showToast('Paket ujian berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingExamId(null);
    }
  };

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
    const targetList = filteredGradeSubmissions;
    if (targetList.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih untuk diunduh.', 'error');
      return;
    }

    const sortedList = [...targetList].sort((a, b) => {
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
        Skor_Otomatis: sub.pg_score,
        Skor_Esai: sub.essay_score,
        Nilai_Akhir: sub.total_score,
        Status_Koreksi: sub.is_essay_graded ? 'Final' : 'Menunggu Koreksi Esai',
        Status_Ujian: sub.status === 'terminated' ? 'Dihentikan (Pelanggaran 3x)' : 'Selesai Normal',
        Jumlah_Pelanggaran: sub.violations?.length || 0,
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
      showToast('Pop-up diblokir oleh browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const logoUrl = `${window.location.origin}/logo.png`;
    const avgScore = Math.round(
      studentSubs.reduce((acc, cur) => acc + (Number(cur.total_score) || 0), 0) / studentSubs.length
    );

    const rowsHtml = studentSubs
      .map((sub, idx) => {
        const ex = exams.find((e) => e.id === sub.exam_id);
        const statusText =
          sub.status === 'terminated'
            ? `Dihentikan (${sub.violations?.length || 3}x Pelanggaran)`
            : sub.is_essay_graded
            ? 'Final'
            : 'Sementara (Esai Belum Dikoreksi)';

        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${ex?.subject || '-'}</td>
            <td>${ex?.title || '-'}</td>
            <td style="text-align:center;">${sub.pg_score}</td>
            <td style="text-align:center;">${sub.essay_score}</td>
            <td style="text-align:center; font-weight:bold; font-size:14px;">${sub.total_score}</td>
            <td style="text-align:center;">${statusText}</td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Laporan Nilai Ujian - ${stu.name}</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 28px; color: #1e293b; }
          .header-kop {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 14px;
            border-bottom: 3px double #1e293b;
            padding-bottom: 12px;
            margin-bottom: 20px;
          }
          .kop-logo { width: 56px; height: 56px; object-fit: contain; flex-shrink: 0; }
          .kop-text { text-align: center; }
          .kop-text h1 { margin: 0; font-size: 18px; text-transform: uppercase; letter-spacing: 0.5px; }
          .kop-text p { margin: 4px 0 0 0; font-size: 12px; color: #475569; }
          .meta { width: 100%; margin-bottom: 18px; font-size: 13px; }
          .meta td { padding: 3px 6px; }
          table.grades { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 24px; }
          table.grades th, table.grades td { border: 1px solid #94a3b8; padding: 8px 10px; }
          table.grades th { background-color: #f1f5f9; text-align: center; font-weight: bold; }
          .summary { text-align: right; font-size: 14px; margin-bottom: 36px; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; }
          .sign-box { text-align: center; width: 220px; }
          @media print { body { padding: 0; } @page { margin: 15mm; } }
        </style>
      </head>
      <body>
        <div class="header-kop">
          <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
          <div class="kop-text">
            <h1>MTs Subanul Yaum</h1>
            <p>Laporan Hasil Evaluasi / Ujian Online Siswa</p>
          </div>
        </div>
        <table class="meta">
          <tr>
            <td style="width:140px;"><strong>Nama Siswa</strong></td>
            <td style="width:10px;">:</td>
            <td>${stu.name}</td>
            <td style="width:140px;"><strong>Kelas</strong></td>
            <td style="width:10px;">:</td>
            <td>${stu.class_name || '-'}</td>
          </tr>
          <tr>
            <td><strong>No. Peserta / NISN</strong></td>
            <td>:</td>
            <td>${stu.exam_number || stu.username}</td>
            <td><strong>Tanggal Cetak</strong></td>
            <td>:</td>
            <td>${new Date().toLocaleDateString('id-ID', { dateStyle: 'long' })}</td>
          </tr>
        </table>
        <table class="grades">
          <thead>
            <tr>
              <th style="width:36px;">No</th>
              <th>Mata Pelajaran</th>
              <th>Paket / Judul Ujian</th>
              <th style="width:75px;">Skor Auto</th>
              <th style="width:75px;">Skor Esai</th>
              <th style="width:85px;">Nilai Akhir</th>
              <th style="width:130px;">Keterangan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="summary">Rata-Rata Nilai Ujian: <strong>${avgScore}</strong></div>
        <div class="footer">
          <div class="sign-box">
            <p>Mengetahui,<br/>Guru / Wali Kelas</p>
            <br/><br/><br/>
            <p><strong><u>${currentUser.name}</u></strong></p>
          </div>
        </div>
        <script>
          window.onload = function() {
            var imgs = document.images;
            var loaded = 0;
            if (!imgs || imgs.length === 0) { setTimeout(function() { window.print(); }, 250); return; }
            function checkDone() {
              loaded++;
              if (loaded >= imgs.length) setTimeout(function() { window.print(); }, 250);
            }
            for (var i = 0; i < imgs.length; i++) {
              if (imgs[i].complete) checkDone();
              else { imgs[i].onload = checkDone; imgs[i].onerror = checkDone; }
            }
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handlePrintProctorSchedulePDF = () => {
    if (!myProctorSchedules || myProctorSchedules.length === 0) {
      showToast('Tidak ada jadwal mengawas pada filter saat ini untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=720');
    if (!printWindow) {
      showToast('Pop-up diblokir oleh browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const logoUrl = `${window.location.origin}/logo.png`;

    const daysHtml = myProctorSchedules
      .map((sch) => {
        const rowsHtml = (sch.mySlots || [])
          .map(
            (sl, idx) => `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td style="text-align:center;">
                <span class="session-pill">Sesi ${sl.session || idx + 1}</span>
              </td>
              <td style="text-align:center; font-weight:bold; color:#0c4a6e;">
                ${sl.start_time || '-'} – ${sl.end_time || '-'} WIB
              </td>
              <td><strong>${sl.subject || '-'}</strong></td>
              <td style="text-align:center;">
                <span class="class-badge">${sl.class_name || sl.target_class || '-'}</span>
              </td>
              <td style="text-align:center; font-weight:bold; color:#0369a1;">
                ${sl.room || '-'}
              </td>
            </tr>
          `
          )
          .join('');

        return `
          <div class="day-card">
            <div class="day-header">
              <span>📅 ${formatIndoDate(sch.exam_date)}</span>
              <span class="day-count">${sch.mySlots?.length || 0} Sesi Mengawas</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width:40px;">No</th>
                  <th style="width:85px;">Sesi</th>
                  <th style="width:135px;">Waktu Ujian</th>
                  <th>Mata Pelajaran</th>
                  <th style="width:105px;">Kelas</th>
                  <th style="width:115px;">Ruang Tugas</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Jadwal Mengawas Ujian - ${currentUser.name}</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: Arial, Helvetica, sans-serif;
            padding: 24px;
            color: #1e293b;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .header-kop {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 14px;
            border-bottom: 3px double #0f172a;
            padding-bottom: 10px;
            margin-bottom: 16px;
          }
          .kop-logo { width: 56px; height: 56px; object-fit: contain; flex-shrink: 0; }
          .kop-text { text-align: center; }
          .kop-text h1 { margin: 0; font-size: 18px; text-transform: uppercase; letter-spacing: 0.5px; }
          .kop-text p { margin: 4px 0 0 0; font-size: 12px; color: #475569; }
          .proctor-info {
            background: #f0f9ff;
            border: 1px solid #bae6fd;
            border-left: 4px solid #0284c7;
            border-radius: 8px;
            padding: 10px 14px;
            margin-bottom: 18px;
            font-size: 13px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .day-card {
            border: 1.5px solid #cbd5e1;
            border-radius: 10px;
            overflow: hidden;
            margin-bottom: 16px;
            page-break-inside: avoid;
          }
          .day-header {
            background: #0f172a;
            color: #ffffff;
            padding: 9px 14px;
            font-weight: bold;
            font-size: 12.5px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 3px solid #0ea5e9;
          }
          .day-count {
            font-size: 11px;
            font-weight: normal;
            background: rgba(255, 255, 255, 0.15);
            padding: 2px 10px;
            border-radius: 999px;
          }
          table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
          th, td { border-bottom: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0; padding: 7px 9px; }
          th:last-child, td:last-child { border-right: none; }
          tr:last-child td { border-bottom: none; }
          th { background: #f8fafc; color: #475569; font-size: 10.5px; text-transform: uppercase; text-align: center; }
          .session-pill {
            display: inline-block;
            background: #0284c7;
            color: #ffffff;
            font-weight: bold;
            font-size: 10.5px;
            padding: 2px 8px;
            border-radius: 5px;
          }
          .class-badge {
            display: inline-block;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            font-weight: bold;
            padding: 2px 8px;
            border-radius: 4px;
          }
          .footer {
            display: flex;
            justify-content: flex-end;
            font-size: 12px;
            margin-top: 24px;
            page-break-inside: avoid;
          }
          .sign { text-align: center; width: 220px; }
          @media print { body { padding: 0; } @page { margin: 12mm; } }
        </style>
      </head>
      <body>
        <div class="header-kop">
          <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
          <div class="kop-text">
            <h1>MTs Subanul Yaum</h1>
            <p>Jadwal Tugas Pengawas Ruang Ujian Online</p>
          </div>
        </div>

        <div class="proctor-info">
          <div>Nama Pengawas Ruang: <strong>${currentUser.name}</strong></div>
          <div>Tanggal Cetak: <strong>${new Date().toLocaleDateString('id-ID', { dateStyle: 'long' })}</strong></div>
        </div>

        ${daysHtml}

        <div class="footer">
          <div class="sign">
            <p>Pengawas Ruang Ujian,</p>
            <br/><br/><br/>
            <p><strong><u>${currentUser.name}</u></strong></p>
          </div>
        </div>

        <script>
          window.onload = function() {
            var imgs = document.images;
            var loaded = 0;
            if (!imgs || imgs.length === 0) { setTimeout(function() { window.print(); }, 250); return; }
            function checkDone() {
              loaded++;
              if (loaded >= imgs.length) setTimeout(function() { window.print(); }, 250);
            }
            for (var i = 0; i < imgs.length; i++) {
              if (imgs[i].complete) checkDone();
              else { imgs[i].onload = checkDone; imgs[i].onerror = checkDone; }
            }
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      <div className="flex overflow-x-auto gap-2 pb-1">
        <TabButton
          active={tab === 'create'}
          onClick={() => setTab('create')}
          icon={<PlusCircle className="w-4 h-4" />}
          label={editingExamId ? 'Edit Paket Ujian' : 'Buat Paket Ujian'}
        />
        <TabButton active={tab === 'my_exams'} onClick={() => setTab('my_exams')} icon={<BookOpen className="w-4 h-4" />} label={`Bank Soal Saya (${myExams.length})`} />
        <TabButton
          active={tab === 'all_schedules'}
          onClick={() => setTab('all_schedules')}
          icon={<Calendar className="w-4 h-4" />}
          label={`Jadwal Seluruh Ujian (${schedules.length})`}
        />
        <TabButton
          active={tab === 'proctor_schedules'}
          onClick={() => setTab('proctor_schedules')}
          icon={<ShieldCheck className="w-4 h-4" />}
          label={`Jadwal Mengawas Saya (${myProctorTotalSessions})`}
        />
        <TabButton active={tab === 'live'} onClick={() => setTab('live')} icon={<Activity className="w-4 h-4" />} label="Live Monitoring" />
        <TabButton
          active={tab === 'grades'}
          onClick={() => setTab('grades')}
          icon={<Award className="w-4 h-4" />}
          label={`Nilai & Koreksi Esai (${mySubmissions.length})`}
        />
        <TabButton active={tab === 'berita_acara'} onClick={() => setTab('berita_acara')} icon={<FileText className="w-4 h-4" />} label="Berita Acara & Absensi" />
      </div>

      {/* TAB 1: BUAT / EDIT PAKET UJIAN */}
      {tab === 'create' && (
        <form onSubmit={handleSaveExam} className="space-y-6">
          {editingExamId && (
            <div className="bg-amber-50 border-2 border-amber-300 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-amber-950">
                <Edit3 className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <p className="font-extrabold text-sm">Mode Edit Paket Soal: {examMeta.title}</p>
                  <p className="text-xs text-amber-800">
                    Anda sedang mengubah soal, gambar, audio, atau pengaturan ujian yang sudah ada.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetExamForm}
                className="px-3.5 py-2 bg-white border border-amber-400 hover:bg-amber-100 text-amber-900 text-xs font-bold rounded-xl transition"
              >
                Batal Edit (Buat Baru)
              </button>
            </div>
          )}

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="font-bold text-slate-800 text-base">
              {editingExamId ? '1. Edit Informasi Ujian & Token' : '1. Informasi Ujian & Token'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Judul Ujian</label>
                <input
                  type="text"
                  required
                  value={examMeta.title}
                  onChange={(e) => setExamMeta({ ...examMeta, title: e.target.value })}
                  placeholder="Contoh: UTS Ganjil Matematika"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Mata Pelajaran</label>
                <input
                  type="text"
                  required
                  value={examMeta.subject}
                  onChange={(e) => setExamMeta({ ...examMeta, subject: e.target.value })}
                  placeholder="Matematika"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Target Kelas</label>
                <input
                  type="text"
                  required
                  value={examMeta.target_class}
                  onChange={(e) => setExamMeta({ ...examMeta, target_class: e.target.value })}
                  placeholder="VII-A"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Durasi (Menit)</label>
                <input
                  type="number"
                  required
                  min="5"
                  value={examMeta.duration_minutes}
                  onChange={(e) => setExamMeta({ ...examMeta, duration_minutes: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-amber-900 block">Token Masuk Ujian (Otomatis & Terlihat Admin):</span>
                <span className="text-[11px] text-amber-700">Siswa wajib memasukkan kode ini untuk memulai ujian.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-4 py-1.5 bg-white border border-amber-400 rounded-lg font-mono font-extrabold text-amber-900 tracking-widest text-base">
                  {examMeta.token}
                </span>
                <button
                  type="button"
                  onClick={() => setExamMeta({ ...examMeta, token: generateToken() })}
                  className="p-2 bg-amber-200 hover:bg-amber-300 text-amber-900 rounded-lg"
                  title="Acak Ulang Token"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Import Soal Cepat via Excel (.xlsx)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung tipe soal <b>PG</b>, <b>BS</b>, <b>MENJODOHKAN</b>, <b>ESAI</b>, serta rumus matematika format LaTeX <code>$...$</code>.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={downloadQuestionTemplate}
                className="px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Template Excel</span>
              </button>
              <label
                className={`px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 transition ${
                  uploadingExcelQ
                    ? 'bg-emerald-400 cursor-wait'
                    : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                }`}
              >
                {uploadingExcelQ ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploadingExcelQ ? 'Memproses Excel...' : 'Upload Soal Excel'}</span>
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  disabled={uploadingExcelQ}
                  onChange={handleExcelQuestionUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-800 text-base">2. Daftar Butir Soal ({questions.length} Soal)</h2>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => addQuestion('PG')}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl"
                >
                  + Pilihan Ganda
                </button>
                <button
                  type="button"
                  onClick={() => addQuestion('BS')}
                  className="px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl"
                >
                  + Benar / Salah
                </button>
                <button
                  type="button"
                  onClick={() => addQuestion('MENJODOHKAN')}
                  className="px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl"
                >
                  + Menjodohkan
                </button>
                <button
                  type="button"
                  onClick={() => addQuestion('ESAI')}
                  className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl"
                >
                  + Esai / Uraian
                </button>
              </div>
            </div>

            {/* INDIKATOR KALKULATOR BATAS NILAI MAKSIMAL 100 */}
            {questions.length > 0 && (
              <div
                className={`p-4 rounded-2xl border-2 transition ${
                  !scoreSummary.isValid || scoreSummary.isEssayOnlyNot100
                    ? 'bg-rose-50 border-rose-300 text-rose-950'
                    : scoreSummary.hasEssay
                    ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                    : 'bg-emerald-50/90 border-emerald-300 text-emerald-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-xs sm:text-sm">
                    {!scoreSummary.isValid || scoreSummary.isEssayOnlyNot100 ? (
                      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                    ) : (
                      <Calculator className="w-5 h-5 text-indigo-600 shrink-0" />
                    )}
                    <span>Sistem Pembatasan Nilai Otomatis (Skala Maksimal: 100)</span>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-white border border-slate-200 shadow-xs">
                    Total Nilai Paket: {scoreSummary.isEssayOver100 ? `${scoreSummary.totalEssayPoints} (Melebihi 100!)` : scoreSummary.autoCount === 0 ? `${scoreSummary.totalEssayPoints} / 100` : '100 / 100'}
                  </span>
                </div>

                {!scoreSummary.hasEssay ? (
                  <p className="text-xs mt-1.5 leading-relaxed">
                    Paket ini hanya berisi <b>{scoreSummary.autoCount} soal objektif</b> (PG / Benar-Salah / Menjodohkan).
                    Sistem otomatis membagi rata nilai <b>100</b> ({scoreSummary.avgAutoPoint} poin/soal). Jika siswa menjawab tepat semua, nilai otomatis langsung <b>100</b>.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div className="bg-white/90 p-2.5 rounded-xl border border-amber-200">
                        <span className="text-[11px] text-slate-500 block">Total Bobot Esai ({scoreSummary.essayCount} soal)</span>
                        <b className="text-sm text-amber-800">{scoreSummary.totalEssayPoints} Poin</b>
                      </div>
                      <div className="bg-white/90 p-2.5 rounded-xl border border-indigo-200">
                        <span className="text-[11px] text-slate-500 block">
                          {scoreSummary.autoCount > 0
                            ? `Jatah Soal Objektif (${scoreSummary.autoCount} soal)`
                            : 'Sisa Kuota Poin Esai'}
                        </span>
                        <b className="text-sm text-indigo-700">
                          {scoreSummary.autoCount > 0
                            ? `${scoreSummary.remainingForAuto} Poin (~${scoreSummary.avgAutoPoint}/soal)`
                            : `${Math.max(0, 100 - scoreSummary.totalEssayPoints)} Poin lagi`}
                        </b>
                      </div>
                      <div className="bg-white/90 p-2.5 rounded-xl border border-emerald-200">
                        <span className="text-[11px] text-slate-500 block">Batas Maksimal Total Esai</span>
                        <b className="text-sm text-emerald-700">
                          {scoreSummary.autoCount > 0 ? 'Maks. 99 Poin (Sisakan untuk Objektif)' : 'Tepat 100 Poin'}
                        </b>
                      </div>
                    </div>

                    {scoreSummary.isEssayOver100 && (
                      <p className="font-bold text-rose-700 pt-1">
                        ⚠️ Total poin Esai ({scoreSummary.totalEssayPoints}) melebihi batas maksimal 100! Kurangi sebesar{' '}
                        <b>{Number((scoreSummary.totalEssayPoints - 100).toFixed(2))} poin</b> agar total tetap mentok di 100.
                      </p>
                    )}
                    {scoreSummary.isNoRoomForAuto && !scoreSummary.isEssayOver100 && (
                      <p className="font-bold text-rose-700 pt-1">
                        ⚠️ Total poin Esai sudah 100, sehingga sisa nilai untuk soal PG/BS/Menjodohkan menjadi 0! Kurangi poin Esai agar soal objektif tetap mendapat porsi nilai.
                      </p>
                    )}
                    {scoreSummary.isEssayOnlyNot100 && !scoreSummary.isEssayOver100 && (
                      <p className="font-bold text-rose-700 pt-1">
                        ℹ️ Karena seluruh soal adalah Esai, tambahkan <b>{Number((100 - scoreSummary.totalEssayPoints).toFixed(2))} poin</b> lagi pada soal Esai agar nilai maksimal pas 100.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {questions.map((q, idx) => {
              const isUploadingImg = uploadingMediaQId?.id === q.id && uploadingMediaQId?.type === 'image';
              const isUploadingAud = uploadingMediaQId?.id === q.id && uploadingMediaQId?.type === 'audio';
              const hasMathNotation = String(q.question || '').includes('$');
              const maxAllowedForThisEssay =
                q.type === 'ESAI'
                  ? Math.max(
                      0,
                      Number((100 - (scoreSummary.totalEssayPoints - (Number(q.points) || 0))).toFixed(2))
                    )
                  : 100;

              return (
                <div key={q.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          q.type === 'PG'
                            ? 'bg-indigo-100 text-indigo-700'
                            : q.type === 'BS'
                            ? 'bg-sky-100 text-sky-700'
                            : q.type === 'MENJODOHKAN'
                            ? 'bg-teal-100 text-teal-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {q.type === 'PG'
                          ? 'Pilihan Ganda'
                          : q.type === 'BS'
                          ? 'Benar / Salah'
                          : q.type === 'MENJODOHKAN'
                          ? 'Menjodohkan'
                          : 'Esai (Koreksi Manual)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {q.type === 'ESAI' ? (
                        <>
                          <span className="text-xs text-amber-800 font-semibold">
                            Bobot Esai (Batas Maks: {maxAllowedForThisEssay}):
                          </span>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            step="any"
                            value={q.points}
                            onChange={(e) => updateQuestion(q.id, 'points', Number(e.target.value))}
                            className="w-20 px-2 py-1 rounded-lg border-2 border-amber-400 bg-amber-50 text-xs font-extrabold text-center text-amber-950"
                          />
                        </>
                      ) : (
                        <span
                          className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold text-slate-600"
                          title="Dihitung otomatis dari sisa kuota skala 100"
                        >
                          Bobot Otomatis: {q.points} Poin
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeQuestion(q.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Toolbar Sisip Rumus Cepat & Info Paste Gambar */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] font-bold text-slate-500 mr-1">Sisip Rumus:</span>
                      {[
                        { label: 'Pecahan', code: '$\\frac{a}{b}$' },
                        { label: 'Pangkat', code: '$x^{2}$' },
                        { label: 'Akar', code: '$\\sqrt{x}$' },
                        { label: 'Akar Pangkat n', code: '$\\sqrt[3]{x}$' },
                        { label: '×', code: '$\\times$' },
                        { label: '÷', code: '$\\div$' },
                        { label: '≤', code: '$\\leq$' },
                        { label: '≥', code: '$\\geq$' },
                        { label: 'π', code: '$\\pi$' },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => insertMathSnippet(q.id, btn.code)}
                          className="px-2 py-0.5 bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-300 rounded text-[11px] font-semibold transition"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10px] text-indigo-600 font-semibold">
                      Tip: Tekan Ctrl+V di kotak soal atau opsi jawaban untuk menempel screenshot gambar
                    </span>
                  </div>

                  <textarea
                    rows="2"
                    required
                    value={q.question}
                    onChange={(e) => updateQuestion(q.id, 'question', e.target.value)}
                    onPaste={(e) => handleQuestionPaste(e, q.id)}
                    placeholder="Tuliskan pertanyaan soal di sini (gunakan $...$ untuk rumus matematika, atau Ctrl+V untuk paste gambar)..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />

                  {/* Live Preview Rumus KaTeX */}
                  {hasMathNotation && (
                    <div className="bg-indigo-50/70 border border-indigo-200 px-3.5 py-2 rounded-xl text-sm text-slate-800">
                      <span className="text-[10px] font-extrabold uppercase text-indigo-700 block mb-0.5">
                        Pratinjau Tampilan Rumus:
                      </span>
                      <MathText text={q.question} />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                        isUploadingImg
                          ? 'bg-slate-200 text-slate-500 cursor-wait'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer'
                      }`}
                    >
                      {isUploadingImg ? (
                        <RefreshCw className="w-3.5 h-3.5 text-indigo-600 animate-spin" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5 text-indigo-600" />
                      )}
                      <span>
                        {isUploadingImg
                          ? 'Memproses Gambar...'
                          : q.image
                          ? 'Ganti Gambar Soal'
                          : '+ Sisipkan Gambar'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingImg}
                        onChange={(e) => handleImageUpload(q.id, e.target.files[0])}
                        className="hidden"
                      />
                    </label>
                    <label
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                        isUploadingAud
                          ? 'bg-indigo-100 text-indigo-400 cursor-wait'
                          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer'
                      }`}
                    >
                      {isUploadingAud ? (
                        <RefreshCw className="w-3.5 h-3.5 text-indigo-600 animate-spin" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                      )}
                      <span>
                        {isUploadingAud
                          ? 'Memuat Audio...'
                          : q.audio
                          ? 'Ganti Audio Listening'
                          : '+ Sisipkan Audio Listening'}
                      </span>
                      <input
                        type="file"
                        accept="audio/*"
                        disabled={isUploadingAud}
                        onChange={(e) => handleAudioUpload(q.id, e.target.files[0])}
                        className="hidden"
                      />
                    </label>
                    {q.image && (
                      <button
                        type="button"
                        onClick={() => updateQuestion(q.id, 'image', null)}
                        className="text-xs font-bold text-rose-600 hover:underline"
                      >
                        Hapus Gambar
                      </button>
                    )}
                    {q.audio && (
                      <button
                        type="button"
                        onClick={() => updateQuestion(q.id, 'audio', null)}
                        className="text-xs font-bold text-rose-600 hover:underline"
                      >
                        Hapus Audio
                      </button>
                    )}
                  </div>

                  {q.audio && (
                    <div className="bg-indigo-50/70 border border-indigo-200 p-3 rounded-xl flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Volume2 className="w-5 h-5 text-indigo-600 shrink-0" />
                        <audio controls src={q.audio} className="h-8 max-w-[230px] sm:max-w-xs" />
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-semibold text-slate-600">Batas Putar Siswa:</span>
                        <select
                          value={q.audioMaxPlays ?? 0}
                          onChange={(e) => updateQuestion(q.id, 'audioMaxPlays', Number(e.target.value))}
                          className="px-2 py-1 rounded-lg border border-indigo-300 bg-white font-bold text-indigo-900"
                        >
                          <option value={0}>Bebas (Tanpa Batas)</option>
                          <option value={1}>Maksimal 1x Putar</option>
                          <option value={2}>Maksimal 2x Putar</option>
                          <option value={3}>Maksimal 3x Putar</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {q.image && (
                    <div className="relative inline-block bg-slate-50 p-2 rounded-xl border border-slate-200">
                      <img src={q.image} alt="Lampiran Soal" className="max-h-48 rounded-lg object-contain" />
                    </div>
                  )}

                  {q.type === 'PG' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {['A', 'B', 'C', 'D'].map((opt) => {
                        const optVal = q.options?.[opt] || '';
                        const optImg = q.optionImages?.[opt] || null;
                        const isUploadingOptImg =
                          uploadingMediaQId?.id === q.id && uploadingMediaQId?.type === `opt_${opt}`;

                        return (
                          <div
                            key={opt}
                            className="p-2.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateQuestion(q.id, 'correctAnswer', opt)}
                                className={`w-8 h-8 rounded-lg font-bold text-xs shrink-0 border transition ${
                                  q.correctAnswer === opt
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-600 border-slate-300'
                                }`}
                                title="Klik untuk jadikan kunci jawaban"
                              >
                                {opt}
                              </button>
                              <input
                                type="text"
                                required={!optImg}
                                value={optVal}
                                onChange={(e) => updateOption(q.id, opt, e.target.value)}
                                onPaste={(e) => handleOptionPaste(e, q.id, opt)}
                                placeholder={
                                  optImg
                                    ? `Keterangan teks Opsi ${opt} (opsional)...`
                                    : `Pilihan ${opt} (teks, $...$, atau Ctrl+V gambar)`
                                }
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                              />
                              <label
                                title={`Upload gambar untuk Opsi ${opt}`}
                                className={`p-2 rounded-xl border shrink-0 transition ${
                                  isUploadingOptImg
                                    ? 'bg-slate-200 border-slate-300 text-slate-400 cursor-wait'
                                    : 'bg-white hover:bg-indigo-50 border-slate-300 text-indigo-600 cursor-pointer'
                                }`}
                              >
                                {isUploadingOptImg ? (
                                  <RefreshCw className="w-4 h-4 animate-spin" />
                                ) : (
                                  <ImageIcon className="w-4 h-4" />
                                )}
                                <input
                                  type="file"
                                  accept="image/*"
                                  disabled={isUploadingOptImg}
                                  onChange={(e) => {
                                    handleOptionImageUpload(q.id, opt, e.target.files[0]);
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>

                            {optVal.includes('$') && (
                              <div className="pl-10 text-xs text-indigo-900 bg-indigo-50/70 px-2.5 py-1 rounded-lg border border-indigo-100">
                                <MathText text={optVal} />
                              </div>
                            )}

                            {optImg && (
                              <div className="pl-10 flex items-start gap-2">
                                <div className="bg-white p-1.5 rounded-xl border border-slate-200">
                                  <img
                                    src={optImg}
                                    alt={`Gambar Opsi ${opt}`}
                                    className="max-h-28 w-auto rounded-lg object-contain"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => updateOptionImage(q.id, opt, null)}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-[11px] font-bold"
                                >
                                  Hapus Gambar
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'BS' && !Array.isArray(q.statements) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2.5">
                        <span className="text-xs font-semibold text-slate-600">Kunci Jawaban Pernyataan:</span>
                        {['BENAR', 'SALAH'].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => updateQuestion(q.id, 'correctAnswer', val)}
                            className={`px-4 py-1.5 rounded-xl text-xs font-bold border transition ${
                              q.correctAnswer === val
                                ? val === 'BENAR'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-rose-600 text-white border-rose-600'
                                : 'bg-slate-50 text-slate-600 border-slate-300'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] text-sky-700 font-medium">
                        *Soal BS berurutan otomatis digabung menjadi 1 tabel saat dikerjakan siswa.
                      </span>
                    </div>
                  )}

                  {q.type === 'BS' && Array.isArray(q.statements) && (
                    <div className="space-y-2 pt-1 bg-sky-50/60 p-3.5 rounded-xl border border-sky-200">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-sky-900">
                          Daftar Pernyataan Tabel Benar/Salah:
                        </span>
                        <button
                          type="button"
                          onClick={() => addStatementRow(q.id)}
                          className="px-2.5 py-1 bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold rounded-lg inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Tambah Baris
                        </button>
                      </div>

                      {q.statements.map((st, sIdx) => (
                        <div key={sIdx} className="flex flex-col sm:flex-row sm:items-center gap-2 bg-white p-2 rounded-xl border border-sky-100">
                          <span className="text-xs font-bold text-slate-400 px-1.5">{sIdx + 1}.</span>
                          <input
                            type="text"
                            required
                            value={st.text}
                            onChange={(e) => updateStatementRow(q.id, sIdx, 'text', e.target.value)}
                            placeholder="Tulis kalimat pernyataan..."
                            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            {['BENAR', 'SALAH'].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => updateStatementRow(q.id, sIdx, 'answer', val)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                                  st.answer === val
                                    ? val === 'BENAR'
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-300'
                                }`}
                              >
                                {val}
                              </button>
                            ))}
                            {q.statements.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeStatementRow(q.id, sIdx)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'MENJODOHKAN' && (
                    <div className="space-y-2 pt-1 bg-teal-50/60 p-3.5 rounded-xl border border-teal-200">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-teal-900">
                          Pasangan Soal (Kiri) & Kunci Jawaban (Kanan — otomatis diacak saat ujian):
                        </span>
                        <button
                          type="button"
                          onClick={() => addPairRow(q.id)}
                          className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold rounded-lg inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Tambah Pasangan
                        </button>
                      </div>

                      {(q.pairs || []).map((pair, pIdx) => (
                        <div key={pIdx} className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center">
                          <input
                            type="text"
                            required
                            value={pair.left}
                            onChange={(e) => updatePairRow(q.id, pIdx, 'left', e.target.value)}
                            placeholder={`Pernyataan Kiri ${pIdx + 1}`}
                            className="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                          />
                          <div className="sm:col-span-1 text-center text-xs font-bold text-teal-700">↔</div>
                          <input
                            type="text"
                            required
                            value={pair.right}
                            onChange={(e) => updatePairRow(q.id, pIdx, 'right', e.target.value)}
                            placeholder={`Pasangan Kanan ${pIdx + 1}`}
                            className="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                          />
                          <div className="sm:col-span-1 flex justify-end">
                            {(q.pairs || []).length > 2 && (
                              <button
                                type="button"
                                onClick={() => removePairRow(q.id, pIdx)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                title="Hapus baris"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={savingExam || !scoreSummary.isValid || scoreSummary.isEssayOnlyNot100}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white font-bold rounded-2xl shadow-lg shadow-indigo-200 transition inline-flex items-center justify-center gap-2"
          >
            {savingExam && <RefreshCw className="w-5 h-5 animate-spin" />}
            <span>
              {savingExam
                ? 'Menyimpan Paket Ujian...'
                : editingExamId
                ? 'Simpan Perubahan Paket Ujian (Skala 100)'
                : 'Simpan & Terbitkan Paket Ujian (Skala 100)'}
            </span>
          </button>
        </form>
      )}

      {/* TAB 2: BANK SOAL SAYA */}
      {tab === 'my_exams' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {myExams.map((ex) => (
            <div key={ex.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg">
                    Kelas {ex.target_class}
                  </span>
                  <h3 className="font-bold text-slate-800 text-base mt-1.5">{ex.title}</h3>
                  <p className="text-xs text-slate-500">
                    {ex.subject} • {ex.duration_minutes} Menit • {ex.questions?.length || 0} Soal
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Token Ujian</span>
                    <span className="px-3 py-1 bg-amber-100 text-amber-900 font-mono font-extrabold rounded-lg text-sm">
                      {ex.token}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStartEditExam(ex)}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 transition"
                      title="Edit Soal / Pengaturan Ujian"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (Array.isArray(ex.questions)) {
                          setCloningExam(ex);
                          return;
                        }
                        const { data, error } = await supabase
                          .from('exams')
                          .select('*')
                          .eq('id', ex.id)
                          .single();
                        if (error || !data) {
                          showToast('Gagal memuat butir soal untuk diduplikat.', 'error');
                          return;
                        }
                        setCloningExam(data);
                      }}
                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 transition"
                      title="Duplikat Paket Ujian"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplikat</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingExamId === ex.id}
                      onClick={() => handleDeleteExam(ex)}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 transition disabled:opacity-50"
                      title="Hapus Paket Ujian"
                    >
                      {deletingExamId === ex.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>{deletingExamId === ex.id ? 'Menghapus...' : 'Hapus'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
          {myExams.length === 0 && (
            <div className="col-span-full bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
              Anda belum membuat paket ujian. Klik tab <b>Buat Paket Ujian</b> untuk memulai.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: JADWAL SELURUH UJIAN (TANPA FILTER GURU) */}
      {tab === 'all_schedules' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Jadwal Seluruh Pelaksanaan Ujian</h2>
              <p className="text-xs text-slate-500">Menampilkan seluruh jadwal ujian semua mata pelajaran dan kelas.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Filter Hari</label>
                <select
                  value={allSchedDayFilter}
                  onChange={(e) => setAllSchedDayFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Hari</option>
                  {availableScheduleDays.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Filter Tanggal Pelaksanaan</label>
                <select
                  value={allSchedDateFilter}
                  onChange={(e) => setAllSchedDateFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Tanggal</option>
                  {availableScheduleDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatIndoDate(dt)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {filteredAllSchedules.map((sch) => (
            <div key={sch.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="bg-slate-800 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sm">{formatIndoDate(sch.exam_date)}</span>
                <span className="text-xs bg-white/15 px-2.5 py-1 rounded-lg">
                  {(sch.slots || []).length} Sesi Ujian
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
                        <td className="px-4 py-3 font-bold">{slot.class_name || slot.target_class || '-'}</td>
                        <td className="px-4 py-3">{slot.room || '-'}</td>
                        <td className="px-4 py-3 font-medium text-slate-700">{slot.proctor_name || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {filteredAllSchedules.length === 0 && (
            <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
              Belum ada jadwal ujian pada filter hari atau tanggal yang dipilih.
            </div>
          )}
        </div>
      )}

      {/* TAB 4: JADWAL MENGAWAS SAYA (KHUSUS GURU YANG LOGIN) */}
      {tab === 'proctor_schedules' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Jadwal Mengawas Khusus: {currentUser.name}</h2>
              <p className="text-xs text-slate-500">
                Menampilkan sesi ujian di mana Anda bertugas sebagai pengawas ruang ({myProctorTotalSessions} sesi).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Filter Hari Mengawas</label>
                <select
                  value={proctorDayFilter}
                  onChange={(e) => setProctorDayFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Hari</option>
                  {availableScheduleDays.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Filter Tanggal Mengawas</label>
                <select
                  value={proctorDateFilter}
                  onChange={(e) => setProctorDateFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Tanggal</option>
                  {availableScheduleDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatIndoDate(dt)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handlePrintProctorSchedulePDF}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak PDF Jadwal Mengawas</span>
            </button>
          </div>

          {myProctorSchedules.map((sch) => (
            <div key={sch.id} className="bg-white rounded-2xl border border-amber-300 shadow-sm overflow-hidden">
              <div className="bg-indigo-950 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sm">{formatIndoDate(sch.exam_date)}</span>
                <span className="text-xs bg-amber-400 text-slate-950 font-extrabold px-2.5 py-0.5 rounded-lg">
                  {sch.mySlots.length} Sesi Mengawas
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-amber-50 text-amber-950 uppercase border-b border-amber-200">
                    <tr>
                      <th className="px-4 py-2.5">Sesi & Waktu</th>
                      <th className="px-4 py-2.5">Mata Pelajaran</th>
                      <th className="px-4 py-2.5">Kelas</th>
                      <th className="px-4 py-2.5">Ruang Tugas</th>
                      <th className="px-4 py-2.5">Pengawas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sch.mySlots.map((slot, i) => (
                      <tr key={i} className="bg-amber-50/30 hover:bg-amber-50/70">
                        <td className="px-4 py-3 font-bold text-indigo-700">
                          Sesi {slot.session || i + 1} ({slot.start_time || '-'} - {slot.end_time || '-'})
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">{slot.subject || '-'}</td>
                        <td className="px-4 py-3 font-bold">{slot.class_name || slot.target_class || '-'}</td>
                        <td className="px-4 py-3 font-bold text-emerald-700">{slot.room || '-'}</td>
                        <td className="px-4 py-3 font-bold text-slate-800">{slot.proctor_name || currentUser.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {myProctorSchedules.length === 0 && (
            <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
              Tidak ada jadwal mengawas atas nama <b>{currentUser.name}</b> pada filter yang dipilih.
            </div>
          )}
        </div>
      )}

      {/* TAB 5: LIVE MONITORING (Seluruh guru dapat memantau semua ujian sebagai pengawas) */}
      {tab === 'live' && (
        <LiveMonitoringPanel
          exams={exams}
          schedules={schedules}
          users={users}
          submissions={submissions}
          currentUser={currentUser}
          refreshData={refreshData}
          showToast={showToast}
        />
      )}

      {/* TAB 6: NILAI & KOREKSI ESAI */}
      {tab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap justify-between items-center gap-3">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Filter & Download Rekap Nilai Siswa</h2>
                <p className="text-xs text-slate-500">Pilih kelas, mata pelajaran, atau paket ujian untuk mengunduh Excel spesifik.</p>
              </div>
              <button
                onClick={exportGradesToExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Download Rekap Excel ({filteredGradeSubmissions.length})</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Filter Kelas</label>
                <select
                  value={gradeClassFilter}
                  onChange={(e) => setGradeClassFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Kelas ({mySubmissions.length})</option>
                  {availableGradeClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Filter Mata Pelajaran</label>
                <select
                  value={gradeSubjectFilter}
                  onChange={(e) => setGradeSubjectFilter(e.target.value)}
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

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Filter Judul Paket Ujian</label>
                <select
                  value={gradeExamFilter}
                  onChange={(e) => setGradeExamFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">Semua Paket Ujian</option>
                  {myExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.target_class})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="bg-indigo-50/70 border border-indigo-200 p-4 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-indigo-950 text-sm flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-indigo-600" />
                <span>Cetak Laporan Nilai Ujian Per Siswa (PDF / Print)</span>
              </h3>
              <p className="text-xs text-indigo-700 mt-0.5">
                Pilih kelas dan nama siswa untuk mencetak lembar rapor nilai seluruh mata pelajaran.
              </p>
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
                {[...new Set(users.filter((u) => u.role === 'siswa').map((u) => u.class_name).filter(Boolean))]
                  .sort()
                  .map((cls) => (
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
                  .filter(
                    (u) =>
                      u.role === 'siswa' &&
                      (!reportClassFilter || u.class_name === reportClassFilter)
                  )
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
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / Simpan PDF</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Siswa & Kelas</th>
                    <th className="px-4 py-3">Mata Pelajaran & Ujian</th>
                    <th className="px-4 py-3">Skor Auto / Esai</th>
                    <th className="px-4 py-3">Nilai Akhir</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi & Laporan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGradeSubmissions.map((sub) => {
                    const stu = users.find((u) => u.id === sub.student_id);
                    const ex = exams.find((e) => e.id === sub.exam_id);

                    return (
                      <tr key={sub.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3.5">
                          <p className="font-bold text-slate-800">{stu?.name || 'Siswa'}</p>
                          <p className="text-xs text-slate-500">{stu?.class_name}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="text-[11px] font-bold text-indigo-600 uppercase block">{ex?.subject}</span>
                          <span className="text-slate-700 text-xs font-medium">{ex?.title}</span>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          Auto: <b>{sub.pg_score}</b> | Esai: <b>{sub.essay_score}</b>
                        </td>
                        <td className="px-4 py-3.5 font-extrabold text-indigo-700 text-base">{sub.total_score}</td>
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
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEssayGradingModal(sub)}
                              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1"
                            >
                              <CheckSquare className="w-3.5 h-3.5" />
                              <span>Koreksi Esai</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintStudentReportPDF(sub.student_id)}
                              title="Cetak PDF Rapor Nilai Siswa Ini"
                              className="p-1.5 bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 rounded-lg transition"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={deletingSubId === sub.id}
                              onClick={() => handleDeleteSubmission(sub.id, stu?.name || 'Siswa')}
                              title="Hapus Data Nilai Ini"
                              className="p-1.5 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white rounded-lg transition disabled:opacity-50"
                            >
                              {deletingSubId === sub.id ? (
                                <RefreshCw className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredGradeSubmissions.length === 0 && (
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
        </div>
      )}

      {/* TAB 7: BERITA ACARA */}
      {tab === 'berita_acara' && (
        <BeritaAcaraAttendancePanel
          exams={myExams}
          users={users}
          submissions={submissions}
          schedules={schedules}
          defaultProctorName={currentUser.name}
          showToast={showToast}
        />
      )}

      {/* MODAL KOREKSI ESAI */}
      {gradingSubmission && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 bg-indigo-950 text-white flex justify-between items-center">
              <div>
                <h3 className="font-bold text-base">Koreksi Jawaban Esai Siswa</h3>
                <p className="text-xs text-indigo-300">{gradingSubmission.exam?.title}</p>
              </div>
              <button onClick={() => setGradingSubmission(null)} className="p-1.5 rounded-lg bg-white/10">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {(() => {
                const essayQuestions = (gradingSubmission.exam?.questions || []).filter((q) => q.type === 'ESAI');
                if (essayQuestions.length === 0) {
                  const maxExtra = Math.max(0, Number((100 - (Number(gradingSubmission.sub?.pg_score) || 0)).toFixed(2)));
                  return (
                    <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/70 space-y-3">
                      <div className="text-xs text-amber-950 space-y-1">
                        <p className="font-bold text-sm">Paket ujian ini tidak memiliki soal bertipe Esai.</p>
                        <p>
                          Anda tetap dapat memberikan <b>Skor Esai / Nilai Tambahan Manual</b> di bawah ini (Skor Otomatis siswa saat ini: <b>{gradingSubmission.sub?.pg_score ?? 0}</b>).
                        </p>
                      </div>
                      <div className="flex items-center justify-between bg-white p-3.5 rounded-xl border border-amber-200">
                        <label className="text-xs font-bold text-slate-700">
                          Input Skor Esai / Tambahan (Maks. +{maxExtra} Poin):
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={essayScoresInput._manual_essay ?? 0}
                          onChange={(e) => setEssayScoresInput({ ...essayScoresInput, _manual_essay: e.target.value })}
                          className="w-24 px-3 py-1.5 rounded-xl border-2 border-indigo-300 font-extrabold text-center text-sm text-indigo-900"
                        />
                      </div>
                    </div>
                  );
                }

                return essayQuestions.map((q, i) => (
                  <div key={q.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2.5">
                    <div className="flex justify-between items-start gap-2">
                      <p className="text-xs font-bold text-slate-800">
                        Soal Esai #{i + 1}: <MathText text={q.question} />
                      </p>
                      <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded text-[11px] font-bold shrink-0">
                        Maks: {q.points} Poin
                      </span>
                    </div>
                    {q.image && (
                      <img src={q.image} alt="Gambar Soal Esai" className="max-h-36 rounded-lg border border-slate-200 object-contain" />
                    )}
                    <div className="bg-white p-3 rounded-xl border border-slate-200 text-sm text-slate-700 whitespace-pre-wrap">
                      {gradingSubmission.sub?.answers?.[q.id] || <em className="text-slate-400">Tidak dijawab oleh siswa</em>}
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <label className="text-xs font-bold text-slate-600">Beri Skor (0 - {q.points}):</label>
                      <input
                        type="number"
                        min="0"
                        max={q.points}
                        step="any"
                        value={essayScoresInput[q.id] ?? 0}
                        onChange={(e) => setEssayScoresInput({ ...essayScoresInput, [q.id]: e.target.value })}
                        className="w-20 px-2.5 py-1.5 rounded-xl border border-indigo-300 font-bold text-center text-sm"
                      />
                    </div>
                  </div>
                ));
              })()}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                onClick={() => setGradingSubmission(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingEssay}
                onClick={handleSaveEssayGrades}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold flex items-center gap-1.5"
              >
                {savingEssay ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>{savingEssay ? 'Menyimpan...' : 'Simpan Nilai Final'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {cloningExam && (
        <CloneExamModal
          sourceExam={cloningExam}
          onClose={() => setCloningExam(null)}
          refreshData={refreshData}
          showToast={showToast}
        />
      )}
    </div>
  );
}
