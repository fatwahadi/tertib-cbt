import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Users, Calendar, KeyRound, Award, FileText, Activity,
  UserPlus, FileSpreadsheet, Download, Upload, Camera, Trash2,
  Printer, RefreshCw, Copy, CreditCard, Edit3, Settings, Plus, UserCheck,
  BookOpen, AlertTriangle, TrendingUp, ShieldCheck, Save
} from 'lucide-react';import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Users, Calendar, KeyRound, Award, FileText, Activity,
  UserPlus, FileSpreadsheet, Download, Upload, Camera, Trash2,
  Printer, RefreshCw, Copy, CreditCard, Edit3, Settings, Plus, UserCheck,
  BookOpen, AlertTriangle, TrendingUp, ShieldCheck, Save
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { compressPhotoFile } from '../../utils/mediaUpload';
import TabButton from '../common/TabButton';
import LiveMonitoringPanel from '../shared/LiveMonitoringPanel';
import BeritaAcaraAttendancePanel from '../shared/BeritaAcaraAttendancePanel';
import CloneExamModal from '../shared/CloneExamModal';
import ExamCardModal from './ExamCardModal';
import GradeAnalyticsPanel from '../shared/GradeAnalyticsPanel';
import {
  normalizeQuestionsScale100,
  calculateExamScores,
} from '../../utils/examHelpers';

const MASTER_SCHEDULE_STORAGE_KEY = 'cbt_admin_schedule_master_v1';

export default function AdminDashboard({
  currentUser,
  users,
  exams,
  submissions,
  schedules = [],
  proctorPin = '202601',
  onUpdateProctorPin,
  onImpersonateUser,
  refreshData,
  showToast,
}) {
  const [tab, setTab] = useState('users'); // users | schedules | tokens | grades | live | berita_acara

  // State Pengaturan PIN Pengawas APK
  const [pinInput, setPinInput] = useState(proctorPin);
  const [savingPin, setSavingPin] = useState(false);

  useEffect(() => {
    if (proctorPin) setPinInput(proctorPin);
  }, [proctorPin]);

  const handleSaveProctorPin = async (e) => {
    e.preventDefault();
    const cleaned = String(pinInput || '').replace(/\D/g, '').trim();
    if (cleaned.length < 4 || cleaned.length > 8) {
      showToast('PIN Pengawas wajib berupa 4 hingga 8 digit angka.', 'error');
      return;
    }

    setSavingPin(true);
    try {
      const { error } = await supabase
        .from('app_settings')
        .upsert(
          {
            setting_key: 'proctor_pin',
            setting_value: cleaned,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'setting_key' }
        );

      if (error) {
        showToast(`Gagal menyimpan PIN Pengawas: ${error.message}`, 'error');
      } else {
        setPinInput(cleaned);
        if (onUpdateProctorPin) onUpdateProctorPin(cleaned);
        if (typeof window !== 'undefined' && window.UjianGuardBridge?.setProctorPin) {
          try {
            window.UjianGuardBridge.setProctorPin(cleaned);
          } catch (_e) {}
        }
        showToast(`PIN Pengawas APK berhasil diperbarui menjadi "${cleaned}"!`);
      }
    } finally {
      setSavingPin(false);
    }
  };

  // Ringkasan Statistik Cepat Admin (KPI Cards)
  const adminStats = useMemo(() => {
    const totalStudents = users.filter((u) => u.role === 'siswa').length;
    const totalStaff = users.filter((u) => u.role !== 'siswa').length;
    const totalExams = exams.length;
    const totalSchedules = schedules.length;
    const terminatedCount = submissions.filter((s) => s.status === 'terminated').length;
    const retakeAllowedCount = submissions.filter((s) => s.allow_retake).length;
    const validScores = submissions
      .map((s) => Number(s.total_score))
      .filter((n) => Number.isFinite(n));
    const avgScore =
      validScores.length > 0
        ? (validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(1)
        : '0.0';

    return {
      totalStudents,
      totalStaff,
      totalExams,
      totalSchedules,
      terminatedCount,
      retakeAllowedCount,
      totalSubmissions: submissions.length,
      avgScore,
    };
  }, [users, exams, schedules, submissions]);

  // State Kelola Akun (WAJIB pilih Role terlebih dahulu: '')
  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role: 'siswa',
    class_name: '',
    exam_number: '',
  });
  const [editingUserId, setEditingUserId] = useState(null);
  const [submittingUser, setSubmittingUser] = useState(false);
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState(null);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [bulkDeletingUsers, setBulkDeletingUsers] = useState(false);

  const [roleFilter, setRoleFilter] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [searchUser, setSearchUser] = useState('');
  const [examCardModal, setExamCardModal] = useState(null);

  const availableClasses = [
    ...new Set(users.filter((u) => u.role === 'siswa').map((u) => u.class_name).filter(Boolean)),
  ].sort();

  // ==================== MASTER PENGATURAN JADWAL (KELAS-RUANG & JAM DEFAULT) ====================
  const [showMasterConfig, setShowMasterConfig] = useState(false);
  const [masterClassRooms, setMasterClassRooms] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MASTER_SCHEDULE_STORAGE_KEY) || 'null');
      if (saved?.classRooms && Array.isArray(saved.classRooms) && saved.classRooms.length > 0) {
        return saved.classRooms;
      }
    } catch (e) {}
    return [];
  });

  const [masterSessionTemplates, setMasterSessionTemplates] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MASTER_SCHEDULE_STORAGE_KEY) || 'null');
      if (saved?.sessionTemplates && Array.isArray(saved.sessionTemplates) && saved.sessionTemplates.length > 0) {
        return saved.sessionTemplates;
      }
    } catch (e) {}
    return [
      { session: 1, start_time: '07:30', end_time: '09:00' },
      { session: 2, start_time: '09:30', end_time: '11:00' },
    ];
  });

  const [newMasterClass, setNewMasterClass] = useState('');
  const [newMasterRoom, setNewMasterRoom] = useState('');

  useEffect(() => {
    if (masterClassRooms.length === 0 && availableClasses.length > 0) {
      const initial = availableClasses.map((cls, idx) => ({
        class_name: cls,
        room: `Ruang ${String(idx + 1).padStart(2, '0')}`,
      }));
      setMasterClassRooms(initial);
    }
  }, [availableClasses, masterClassRooms.length]);

  const persistMasterConfig = (nextClassRooms, nextTemplates) => {
    try {
      localStorage.setItem(
        MASTER_SCHEDULE_STORAGE_KEY,
        JSON.stringify({
          classRooms: nextClassRooms,
          sessionTemplates: nextTemplates,
        })
      );
    } catch (e) {}
  };

  const buildGroupsFromMaster = (
    templates = masterSessionTemplates,
    classRooms = masterClassRooms
  ) => {
    const safeTemplates =
      templates.length > 0
        ? templates
        : [
            { session: 1, start_time: '07:30', end_time: '09:00' },
            { session: 2, start_time: '09:30', end_time: '11:00' },
          ];

    const safeClassItems =
      classRooms.length > 0
        ? classRooms.map((cr) => ({
            subject: '',
            class_name: cr.class_name,
            room: cr.room || '',
            proctor_name: '',
          }))
        : [{ subject: '', class_name: '', room: '', proctor_name: '' }];

    return safeTemplates.map((tpl, idx) => ({
      session: idx + 1,
      start_time: tpl.start_time || '07:30',
      end_time: tpl.end_time || '09:00',
      items: safeClassItems.map((it) => ({ ...it })),
    }));
  };

  // State Jadwal Ujian Berbasis Sesi & Sub-Sesi (WAJIB pilih Tanggal terlebih dahulu: '')
  const [editingScheduleId, setEditingScheduleId] = useState(null);
  const [scheduleDate, setScheduleDate] = useState('');
  const [sessionGroups, setSessionGroups] = useState(() => buildGroupsFromMaster());
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [deletingScheduleId, setDeletingScheduleId] = useState(null);
  const [scheduleViewDateFilter, setScheduleViewDateFilter] = useState('');

  useEffect(() => {
    if (!editingScheduleId) {
      setSessionGroups(buildGroupsFromMaster(masterSessionTemplates, masterClassRooms));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterClassRooms, masterSessionTemplates]);

  // State Token & Paket Soal (WAJIB pilih Tanggal Diujikan atau Kelas terlebih dahulu: '')
  const [cloningExam, setCloningExam] = useState(null);
  const [deletingExamId, setDeletingExamId] = useState(null);
  const [tokenDateFilter, setTokenDateFilter] = useState('');
  const [tokenSessionFilter, setTokenSessionFilter] = useState('ALL');
  const [tokenClassFilter, setTokenClassFilter] = useState('');

  // State Lihat Nilai Seluruh Mapel (WAJIB pilih kelas terlebih dahulu: '')
  const [gradeClassFilter, setGradeClassFilter] = useState('');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');
  const [gradeKkmThreshold, setGradeKkmThreshold] = useState(75);
  const [recalculatingGrades, setRecalculatingGrades] = useState(false);
  const [fetchedAdminSubmissions, setFetchedAdminSubmissions] = useState([]);
  const [loadingAdminGrades, setLoadingAdminGrades] = useState(false);

  const loadAdminClassSubmissions = React.useCallback(async () => {
    if (!gradeClassFilter) {
      setFetchedAdminSubmissions([]);
      return;
    }

    setLoadingAdminGrades(true);
    try {
      const classStudentIds = users
        .filter(
          (u) =>
            u.role === 'siswa' &&
            String(u.class_name || '').trim().toUpperCase() === gradeClassFilter
        )
        .map((u) => u.id);

      if (classStudentIds.length === 0) {
        setFetchedAdminSubmissions([]);
        return;
      }

      const { data, error } = await supabase
        .from('submissions')
        .select(
          'id, exam_id, student_id, answers, pg_score, essay_score, essay_detail, total_score, is_essay_graded, status, termination_reason, violations, allow_retake, submitted_at'
        )
        .in('student_id', classStudentIds)
        .order('submitted_at', { ascending: false });

      if (error) {
        showToast(`Gagal menarik nilai kelas ${gradeClassFilter}: ${error.message}`, 'error');
        setFetchedAdminSubmissions([]);
      } else {
        setFetchedAdminSubmissions(data || []);
      }
    } finally {
      setLoadingAdminGrades(false);
    }
  }, [gradeClassFilter, users, showToast]);

  useEffect(() => {
    loadAdminClassSubmissions();
  }, [loadAdminClassSubmissions]);

  const handleRecalculateClassGrades = async () => {
    if (!isGradeClassSelected || recalculatingGrades) return;
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada kelas/mapel ini untuk dihitung ulang.', 'error');
      return;
    }

    const ok = window.confirm(
      `Hitung ulang ${filteredGradeSubmissions.length} data nilai siswa di Kelas ${gradeClassFilter}` +
        `${gradeSubjectFilter !== 'ALL' ? ` (Mapel: ${gradeSubjectFilter})` : ''} agar mengikuti skema baru (Objektif 100 + Esai 100, bobot akhir 60% Objektif + 40% Esai)?\n\n` +
        `Catatan: Skor esai yang sudah dikoreksi guru tetap dipertahankan.`
    );
    if (!ok) return;

    setRecalculatingGrades(true);
    try {
      const uniqueExamIds = [...new Set(filteredGradeSubmissions.map((s) => String(s.exam_id)))];
      const examQuestionsMap = {};

      for (const exId of uniqueExamIds) {
        const localEx = exams.find((e) => String(e.id) === exId);
        if (localEx && Array.isArray(localEx.questions)) {
          examQuestionsMap[exId] = normalizeQuestionsScale100(localEx.questions);
        } else {
          const { data } = await supabase
            .from('exams')
            .select('id, questions')
            .eq('id', exId)
            .single();
          if (data && Array.isArray(data.questions)) {
            examQuestionsMap[exId] = normalizeQuestionsScale100(data.questions);
          }
        }
      }

      let updatedCount = 0;
      const updatePromises = [];

      filteredGradeSubmissions.forEach((sub) => {
        const questions = examQuestionsMap[String(sub.exam_id)];
        if (!questions) return;

        const hasEssayQuestions = questions.some((q) => q.type === 'ESAI');
        const hasGradedDetail =
          sub.essay_detail && Object.keys(sub.essay_detail).length > 0;
        const effectiveEssayGraded = !hasEssayQuestions
          ? true
          : Boolean(sub.is_essay_graded) || Boolean(hasGradedDetail);

        const resScore = calculateExamScores(
          questions,
          sub.answers || {},
          sub.essay_detail || {},
          effectiveEssayGraded
        );

        const isChanged =
          Number(sub.pg_score) !== Number(resScore.pgScore) ||
          Number(sub.essay_score) !== Number(resScore.essayScore) ||
          Number(sub.total_score) !== Number(resScore.totalScore) ||
          Boolean(sub.is_essay_graded) !== effectiveEssayGraded;

        if (isChanged) {
          updatedCount += 1;
          updatePromises.push(
            supabase
              .from('submissions')
              .update({
                pg_score: resScore.pgScore,
                essay_score: resScore.essayScore,
                total_score: resScore.totalScore,
                is_essay_graded: effectiveEssayGraded,
              })
              .eq('id', sub.id)
          );
        }
      });

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      showToast(
        updatedCount > 0
          ? `Berhasil menyelaraskan ${updatedCount} dari ${filteredGradeSubmissions.length} nilai siswa ke skema 60:40!`
          : `Seluruh ${filteredGradeSubmissions.length} nilai siswa sudah sesuai dengan skema 60:40.`
      );

      await loadAdminClassSubmissions();
      if (refreshData) await refreshData();
    } catch (err) {
      showToast(`Gagal menghitung ulang nilai: ${err.message}`, 'error');
    } finally {
      setRecalculatingGrades(false);
    }
  };

  const logoUrl = `${window.location.origin}/logo.png`;

  const buildPdfHeaderHtml = (subtitle) => `
    <div class="header-kop">
      <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
      <div class="kop-text">
        <h1>MTs Subanul Yaum</h1>
        <p>${subtitle}</p>
      </div>
    </div>
  `;

  const sharedKopStyles = `
    .header-kop {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
      border-bottom: 3px double #0f172a;
      padding-bottom: 10px;
      margin-bottom: 18px;
    }
    .kop-logo {
      width: 56px;
      height: 56px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .kop-text {
      text-align: center;
    }
    .kop-text h1 {
      margin: 0;
      font-size: 18px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #0f172a;
    }
    .kop-text p {
      margin: 4px 0 0 0;
      font-size: 12px;
      color: #475569;
    }
  `;

  const autoPrintScript = `
    <script>
      window.onload = function() {
        var imgs = document.images;
        var loaded = 0;
        if (!imgs || imgs.length === 0) {
          setTimeout(function() { window.print(); }, 250);
          return;
        }
        function checkDone() {
          loaded++;
          if (loaded >= imgs.length) {
            setTimeout(function() { window.print(); }, 250);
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
  `;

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

  // ==================== KELOLA AKUN (WAJIB PILIH ROLE / FILTER) ====================
  const isUserFilterSelected = Boolean(roleFilter);

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (submittingUser) return;
    setSubmittingUser(true);

    try {
      const payload = {
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password.trim(),
        role: form.role,
        class_name: form.role === 'siswa' ? form.class_name.trim().toUpperCase() : null,
        exam_number: form.role === 'siswa' ? form.exam_number.trim() : null,
      };

      let error = null;
      if (editingUserId) {
        const res = await supabase.from('users').update(payload).eq('id', editingUserId);
        error = res.error;
      } else {
        const res = await supabase.from('users').insert([payload]);
        error = res.error;
      }

      if (error) {
        showToast(`Gagal menyimpan akun: ${error.message}`, 'error');
      } else {
        showToast(editingUserId ? 'Data akun berhasil diperbarui!' : 'Akun baru berhasil ditambahkan!');
        setRoleFilter(payload.role);
        if (payload.role === 'siswa' && payload.class_name) {
          setClassFilter(payload.class_name);
        }
        setEditingUserId(null);
        setForm({ name: '', username: '', password: '', role: 'siswa', class_name: '', exam_number: '' });
        await refreshData();
      }
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleEditUserClick = (u) => {
    setEditingUserId(u.id);
    setForm({
      name: u.name || '',
      username: u.username || '',
      password: u.password || '',
      role: u.role || 'siswa',
      class_name: u.class_name || '',
      exam_number: u.exam_number || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteUser = async (id, name) => {
    if (!window.confirm(`Hapus akun "${name}"?`)) return;
    setDeletingUserId(id);
    try {
      const { error } = await supabase.from('users').delete().eq('id', id);
      if (error) {
        showToast(`Gagal menghapus akun: ${error.message}`, 'error');
      } else {
        setSelectedUserIds((prev) => prev.filter((item) => item !== id));
        showToast('Akun berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleBulkDeleteUsers = async () => {
    if (selectedUserIds.length === 0 || bulkDeletingUsers) return;
    if (
      !window.confirm(
        `PERINGATAN: Anda akan menghapus ${selectedUserIds.length} akun pengguna sekaligus secara permanen.\n\nLanjutkan hapus massal?`
      )
    ) {
      return;
    }

    setBulkDeletingUsers(true);
    try {
      const { error } = await supabase.from('users').delete().in('id', selectedUserIds);
      if (error) {
        showToast(`Gagal menghapus massal: ${error.message}`, 'error');
      } else {
        showToast(`Berhasil menghapus ${selectedUserIds.length} akun sekaligus!`);
        setSelectedUserIds([]);
        await refreshData();
      }
    } finally {
      setBulkDeletingUsers(false);
    }
  };

  const downloadExcelTemplate = () => {
    const sampleData = [
      {
        no_peserta_ujian: '2026-07-001',
        nama: 'Ahmad Fauzi',
        username: '0091234561',
        password: '123',
        role: 'siswa',
        kelas: 'VII-A',
      },
      {
        no_peserta_ujian: '2026-07-002',
        nama: 'Siti Aminah',
        username: '0091234562',
        password: '123',
        role: 'siswa',
        kelas: 'VII-A',
      },
      {
        no_peserta_ujian: '',
        nama: 'Budi Santoso, S.Pd',
        username: 'guru_budi',
        password: '123',
        role: 'guru',
        kelas: '',
      },
      {
        no_peserta_ujian: '',
        nama: 'H. Muhammad Ridwan, M.Pd',
        username: 'kepsek',
        password: '123',
        role: 'kepsek',
        kelas: '',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Akun');
    XLSX.writeFile(wb, 'Template_Import_Akun_Ujian.xlsx');
  };

  const handleExcelUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingExcel(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const data = XLSX.utils.sheet_to_json(wb.Sheets[wsname]);

        const validRoles = ['admin', 'guru', 'siswa', 'kepsek'];
        const formattedUsers = data
          .filter((row) => row.nama && row.username && row.password)
          .map((row) => {
            const rawRole = String(row.role || 'siswa').toLowerCase().trim();
            const role = validRoles.includes(rawRole) ? rawRole : 'siswa';
            const rawExamNum = row.no_peserta_ujian ?? row.no_peserta ?? row.exam_number ?? '';
            return {
              name: String(row.nama).trim(),
              username: String(row.username).trim(),
              password: String(row.password).trim(),
              role,
              class_name: role === 'siswa' ? String(row.kelas || '').trim().toUpperCase() : null,
              exam_number: role === 'siswa' && rawExamNum ? String(rawExamNum).trim() : null,
            };
          });

        if (formattedUsers.length === 0) {
          showToast('Format Excel tidak sesuai atau baris data kosong.', 'error');
          return;
        }

        const { error } = await supabase
          .from('users')
          .upsert(formattedUsers, { onConflict: 'username' });

        if (error) {
          showToast(`Gagal import Excel: ${error.message}`, 'error');
        } else {
          showToast(`Berhasil mengimport ${formattedUsers.length} akun!`);
          await refreshData();
        }
      } catch (err) {
        showToast('Gagal membaca file Excel.', 'error');
      } finally {
        setUploadingExcel(false);
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setUploadingExcel(false);
      showToast('Gagal membaca file dari perangkat.', 'error');
    };
    reader.readAsBinaryString(file);
  };

  const handleBulkPhotoUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setUploadingPhotos(true);
    let successCount = 0;
    let notFoundCount = 0;

    try {
      for (const file of files) {
        const baseName = file.name.replace(/\.[^/.]+$/, '').trim();
        const targetUser = users.find(
          (u) =>
            u.username.toLowerCase() === baseName.toLowerCase() ||
            (u.exam_number && u.exam_number.toLowerCase() === baseName.toLowerCase())
        );

        if (!targetUser) {
          notFoundCount += 1;
          continue;
        }

        try {
          const compressedUrl = await compressPhotoFile(file);
          const { error } = await supabase
            .from('users')
            .update({ photo_url: compressedUrl })
            .eq('id', targetUser.id);
          if (!error) successCount += 1;
        } catch (err) {}
      }

      if (successCount > 0) {
        showToast(
          `Berhasil memasang ${successCount} foto profil!${
            notFoundCount > 0 ? ` (${notFoundCount} file tidak cocok dengan username/no. peserta)` : ''
          }`
        );
        await refreshData();
      } else {
        showToast('Tidak ada nama file foto yang cocok dengan username / nomor peserta akun.', 'error');
      }
    } finally {
      setUploadingPhotos(false);
      e.target.value = '';
    }
  };

  const filteredUsers = isUserFilterSelected
    ? users.filter((u) => {
        if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
        if (roleFilter === 'siswa' && classFilter !== 'ALL' && u.class_name !== classFilter) return false;
        if (searchUser.trim()) {
          const q = searchUser.toLowerCase();
          const matchName = u.name?.toLowerCase().includes(q);
          const matchUser = u.username?.toLowerCase().includes(q);
          const matchExamNum = u.exam_number?.toLowerCase().includes(q);
          if (!matchName && !matchUser && !matchExamNum) return false;
        }
        return true;
      })
    : [];

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.id));

  const toggleSelectAllUsers = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedUserIds, ...filteredUsers.map((u) => u.id)]);
      setSelectedUserIds(Array.from(merged));
    }
  };

  const toggleSelectSingleUser = (id) => {
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  // ==================== KELOLA MASTER KELAS-RUANG & JAM SESI DEFAULT ====================
  const handleAddMasterClassRoom = () => {
    const cls = newMasterClass.trim().toUpperCase();
    const rm = newMasterRoom.trim();
    if (!cls) {
      showToast('Isi nama kelas terlebih dahulu.', 'error');
      return;
    }
    const existsIdx = masterClassRooms.findIndex((item) => item.class_name === cls);
    let updated;
    if (existsIdx >= 0) {
      updated = masterClassRooms.map((item, i) => (i === existsIdx ? { class_name: cls, room: rm } : item));
    } else {
      updated = [...masterClassRooms, { class_name: cls, room: rm }];
    }
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
    setNewMasterClass('');
    setNewMasterRoom('');
    showToast(`Master kelas ${cls} berhasil disimpan.`);
  };

  const handleUpdateMasterClassRoom = (idx, field, val) => {
    const updated = masterClassRooms.map((item, i) =>
      i === idx ? { ...item, [field]: field === 'class_name' ? val.toUpperCase() : val } : item
    );
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
  };

  const handleDeleteMasterClassRoom = (idx) => {
    const updated = masterClassRooms.filter((_, i) => i !== idx);
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
  };

  const handleSyncClassesFromStudents = () => {
    if (availableClasses.length === 0) {
      showToast('Belum ada data kelas di daftar akun siswa.', 'error');
      return;
    }
    const existingMap = new Map(masterClassRooms.map((item) => [item.class_name, item.room]));
    const merged = availableClasses.map((cls, idx) => ({
      class_name: cls,
      room: existingMap.get(cls) || `Ruang ${String(idx + 1).padStart(2, '0')}`,
    }));
    setMasterClassRooms(merged);
    persistMasterConfig(merged, masterSessionTemplates);
    showToast(`Berhasil menyinkronkan ${merged.length} kelas dari akun siswa!`);
  };

  const handleMasterSessionCountChange = (count) => {
    const n = Math.max(1, Math.min(6, Number(count) || 1));
    const next = [...masterSessionTemplates];
    while (next.length < n) {
      next.push({
        session: next.length + 1,
        start_time: '08:00',
        end_time: '09:30',
      });
    }
    const trimmed = next.slice(0, n).map((item, i) => ({ ...item, session: i + 1 }));
    setMasterSessionTemplates(trimmed);
    persistMasterConfig(masterClassRooms, trimmed);
  };

  const handleUpdateMasterSessionTime = (idx, field, val) => {
    const updated = masterSessionTemplates.map((tpl, i) =>
      i === idx ? { ...tpl, [field]: val } : tpl
    );
    setMasterSessionTemplates(updated);
    persistMasterConfig(masterClassRooms, updated);
  };

  // ==================== JADWAL UJIAN (SESI + SUB-SESI + WAJIB PILIH TANGGAL) ====================
  const availableScheduleDates = [
    ...new Set(schedules.map((s) => s.exam_date).filter(Boolean)),
  ].sort();

  const isScheduleDateFilterSelected = Boolean(scheduleViewDateFilter);

  const displayedSchedules = isScheduleDateFilterSelected
    ? schedules.filter((sch) =>
        scheduleViewDateFilter === 'ALL' ? true : sch.exam_date === scheduleViewDateFilter
      )
    : [];

  const resetScheduleForm = () => {
    setEditingScheduleId(null);
    setScheduleDate('');
    setSessionGroups(buildGroupsFromMaster(masterSessionTemplates, masterClassRooms));
  };

  const handleEditScheduleClick = (sch) => {
    const rawSlots = Array.isArray(sch.slots) ? sch.slots : [];
    const groupedMap = new Map();

    rawSlots.forEach((sl, idx) => {
      const sessNum = Number(sl.session) || idx + 1;
      const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          session: sessNum,
          start_time: sl.start_time || '07:30',
          end_time: sl.end_time || '09:00',
          items: [],
        });
      }
      groupedMap.get(key).items.push({
        subject: sl.subject || '',
        class_name: sl.class_name || sl.target_class || '',
        room: sl.room || '',
        proctor_name: sl.proctor_name || '',
      });
    });

    const parsedGroups = Array.from(groupedMap.values()).sort((a, b) => a.session - b.session);

    setEditingScheduleId(sch.id);
    setScheduleDate(sch.exam_date || '');
    setSessionGroups(parsedGroups.length > 0 ? parsedGroups : buildGroupsFromMaster());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSessionsCountChange = (count) => {
    const n = Math.max(1, Math.min(6, Number(count) || 1));
    setSessionGroups((prev) => {
      const next = prev.map((g, i) => ({ ...g, session: i + 1 }));
      while (next.length < n) {
        const nextIdx = next.length;
        const tpl = masterSessionTemplates[nextIdx] || { start_time: '08:00', end_time: '09:30' };
        const defaultItems =
          masterClassRooms.length > 0
            ? masterClassRooms.map((cr) => ({
                subject: '',
                class_name: cr.class_name,
                room: cr.room || '',
                proctor_name: '',
              }))
            : [{ subject: '', class_name: '', room: '', proctor_name: '' }];

        next.push({
          session: nextIdx + 1,
          start_time: tpl.start_time,
          end_time: tpl.end_time,
          items: defaultItems,
        });
      }
      return next.slice(0, n);
    });
  };

  const updateSessionHeader = (sIdx, field, val) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => (i === sIdx ? { ...grp, [field]: val } : grp))
    );
  };

  const updateSubItem = (sIdx, itemIdx, field, val) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx) return grp;
        const nextItems = grp.items.map((it, j) => {
          if (j !== itemIdx) return it;
          if (field === 'class_name') {
            const upperCls = String(val || '').toUpperCase();
            const matchedMaster = masterClassRooms.find(
              (cr) => cr.class_name.toUpperCase() === upperCls.trim()
            );
            return {
              ...it,
              class_name: upperCls,
              room: matchedMaster ? matchedMaster.room : it.room,
            };
          }
          return { ...it, [field]: val };
        });
        return { ...grp, items: nextItems };
      })
    );
  };

  const applySubjectToAllInSession = (sIdx) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx || grp.items.length === 0) return grp;
        const firstSubj = grp.items[0].subject;
        if (!firstSubj.trim()) return grp;
        return {
          ...grp,
          items: grp.items.map((it) => ({ ...it, subject: firstSubj })),
        };
      })
    );
    showToast(`Mata pelajaran baris pertama diterapkan ke seluruh kelas di Sesi ${sIdx + 1}.`);
  };

  const addSubItem = (sIdx, copyPrevSubject = true) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx) return grp;
        const lastItem = grp.items[grp.items.length - 1];
        return {
          ...grp,
          items: [
            ...grp.items,
            {
              subject: copyPrevSubject && lastItem ? lastItem.subject : '',
              class_name: '',
              room: '',
              proctor_name: '',
            },
          ],
        };
      })
    );
  };

  const removeSubItem = (sIdx, itemIdx) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx || grp.items.length <= 1) return grp;
        return {
          ...grp,
          items: grp.items.filter((_, j) => j !== itemIdx),
        };
      })
    );
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (!scheduleDate) {
      showToast('Pilih tanggal pelaksanaan ujian terlebih dahulu.', 'error');
      return;
    }
    setSavingSchedule(true);
    try {
      const savedDate = scheduleDate;
      const flattenedSlots = sessionGroups.flatMap((grp, sIdx) =>
        grp.items.map((it) => ({
          session: sIdx + 1,
          start_time: grp.start_time,
          end_time: grp.end_time,
          subject: String(it.subject || '').trim(),
          class_name: String(it.class_name || '').trim().toUpperCase(),
          room: String(it.room || '').trim(),
          proctor_name: it.proctor_name || '',
        }))
      );

      const payload = {
        exam_date: savedDate,
        sessions_per_day: sessionGroups.length,
        slots: flattenedSlots,
      };

      let error = null;
      if (editingScheduleId) {
        const res = await supabase.from('exam_schedules').update(payload).eq('id', editingScheduleId);
        error = res.error;
      } else {
        const res = await supabase.from('exam_schedules').insert([payload]);
        error = res.error;
      }

      if (error) {
        showToast(`Gagal menyimpan jadwal: ${error.message}`, 'error');
      } else {
        showToast(editingScheduleId ? 'Jadwal ujian berhasil diperbarui!' : 'Jadwal ujian berhasil disimpan!');
        setScheduleViewDateFilter(savedDate);
        resetScheduleForm();
        await refreshData();
      }
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id) => {
    if (!window.confirm('Hapus jadwal ujian pada tanggal ini?')) return;
    setDeletingScheduleId(id);
    try {
      const { error } = await supabase.from('exam_schedules').delete().eq('id', id);
      if (error) {
        showToast(`Gagal menghapus jadwal: ${error.message}`, 'error');
      } else {
        if (editingScheduleId === id) resetScheduleForm();
        showToast('Jadwal ujian berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingScheduleId(null);
    }
  };

  // ==================== PRINT PDF JADWAL UJIAN (DESAIN TERPISAH PER SESI) ====================
  const handlePrintSchedulesPDF = (targetSchedules = schedules) => {
    if (!targetSchedules || targetSchedules.length === 0) {
      showToast('Belum ada jadwal ujian yang tersedia untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=980,height=740');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const blocksHtml = targetSchedules
      .map((sch) => {
        const sessionMap = new Map();
        (sch.slots || []).forEach((sl, idx) => {
          const sessNum = Number(sl.session) || idx + 1;
          const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
          if (!sessionMap.has(key)) {
            sessionMap.set(key, {
              session: sessNum,
              start_time: sl.start_time || '-',
              end_time: sl.end_time || '-',
              items: [],
            });
          }
          sessionMap.get(key).items.push(sl);
        });

        const groupedSessions = Array.from(sessionMap.values()).sort((a, b) => a.session - b.session);

        const sessionsHtml = groupedSessions
          .map((grp) => {
            const subRows = grp.items
              .map(
                (sl, rIdx) => `
                <tr>
                  <td style="text-align:center; color:#64748b; font-weight:bold;">${rIdx + 1}</td>
                  <td><strong style="color:#0f172a;">${sl.subject || '-'}</strong></td>
                  <td style="text-align:center;">
                    <span class="class-badge">${sl.class_name || sl.target_class || '-'}</span>
                  </td>
                  <td style="text-align:center; font-weight:600; color:#0369a1;">${sl.room || '-'}</td>
                  <td>${sl.proctor_name || '-'}</td>
                </tr>
              `
              )
              .join('');

            return `
              <div class="session-card">
                <div class="session-banner">
                  <div class="session-left">
                    <span class="session-pill">SESI ${grp.session}</span>
                    <span class="session-time">Pukul ${grp.start_time} – ${grp.end_time} WIB</span>
                  </div>
                  <div class="session-right">${grp.items.length} Ruang / Kelas</div>
                </div>
                <table class="session-table">
                  <thead>
                    <tr>
                      <th style="width:42px;">No</th>
                      <th>Mata Pelajaran</th>
                      <th style="width:105px;">Kelas</th>
                      <th style="width:115px;">Ruang Ujian</th>
                      <th style="width:230px;">Pengawas Ruang</th>
                    </tr>
                  </thead>
                  <tbody>${subRows}</tbody>
                </table>
              </div>
            `;
          })
          .join('');

        return `
          <div class="day-container">
            <div class="day-header">
              <span>📅 ${formatIndoDate(sch.exam_date)}</span>
              <span class="day-meta">${groupedSessions.length} Sesi Pelaksanaan</span>
            </div>
            <div class="sessions-wrapper">
              ${sessionsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Jadwal Pelaksanaan Ujian & Pengawas</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: Arial, Helvetica, sans-serif;
            padding: 24px;
            color: #1e293b;
            background: #ffffff;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          ${sharedKopStyles}
          .day-container {
            margin-bottom: 24px;
            border: 1.5px solid #cbd5e1;
            border-radius: 10px;
            overflow: hidden;
            background: #f8fafc;
            page-break-inside: avoid;
          }
          .day-header {
            background: #0f172a;
            color: #ffffff;
            padding: 10px 14px;
            font-weight: bold;
            font-size: 13px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 3px solid #0ea5e9;
          }
          .day-meta {
            font-size: 11px;
            font-weight: normal;
            background: rgba(255, 255, 255, 0.14);
            padding: 3px 10px;
            border-radius: 999px;
          }
          .sessions-wrapper {
            padding: 12px;
          }
          .session-card {
            background: #ffffff;
            border: 1px solid #bae6fd;
            border-left: 4px solid #0284c7;
            border-radius: 8px;
            margin-bottom: 12px;
            overflow: hidden;
            page-break-inside: avoid;
          }
          .session-card:last-child {
            margin-bottom: 0;
          }
          .session-banner {
            background: #e0f2fe;
            padding: 7px 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #bae6fd;
          }
          .session-left {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .session-pill {
            background: #0284c7;
            color: #ffffff;
            font-weight: bold;
            font-size: 11px;
            padding: 3px 10px;
            border-radius: 5px;
            letter-spacing: 0.5px;
          }
          .session-time {
            font-weight: bold;
            font-size: 12px;
            color: #0c4a6e;
          }
          .session-right {
            font-size: 11px;
            color: #0369a1;
            font-weight: bold;
          }
          table.session-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11.5px;
          }
          table.session-table th,
          table.session-table td {
            border-bottom: 1px solid #e2e8f0;
            border-right: 1px solid #e2e8f0;
            padding: 6px 9px;
          }
          table.session-table th:last-child,
          table.session-table td:last-child {
            border-right: none;
          }
          table.session-table tr:last-child td {
            border-bottom: none;
          }
          table.session-table th {
            background: #f8fafc;
            color: #475569;
            font-size: 10.5px;
            text-transform: uppercase;
            text-align: center;
          }
          table.session-table tbody tr:nth-child(even) {
            background: #fcfdfe;
          }
          .class-badge {
            display: inline-block;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            color: #0f172a;
            font-weight: bold;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 11px;
          }
          .footer {
            display: flex;
            justify-content: flex-end;
            font-size: 12px;
            margin-top: 22px;
            page-break-inside: avoid;
          }
          .sign {
            text-align: center;
            width: 220px;
          }
          @media print {
            body { padding: 0; }
            @page { margin: 12mm; }
          }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml('Jadwal Pelaksanaan Ujian Online & Daftar Pengawas Ruang')}
        ${blocksHtml}
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // ==================== TOKEN & PAKET SOAL (WAJIB PILIH TANGGAL ATAU KELAS) ====================
  const getExamScheduleMatch = (ex) => {
    const subjLower = String(ex.subject || '').trim().toLowerCase();
    const clsUpper = String(ex.target_class || '').trim().toUpperCase();

    for (const sch of schedules) {
      const slot = (sch.slots || []).find((sl) => {
        const sSubj = String(sl.subject || '').trim().toLowerCase();
        const sCls = String(sl.class_name || sl.target_class || '').trim().toUpperCase();
        return sSubj === subjLower && (!sCls || sCls === clsUpper);
      });
      if (slot) {
        return {
          exam_date: sch.exam_date,
          session: slot.session || 1,
          start_time: slot.start_time || '-',
          end_time: slot.end_time || '-',
          room: slot.room || '-',
          proctor_name: slot.proctor_name || '-',
        };
      }
    }
    return null;
  };

  const enrichedExams = exams.map((ex) => ({
    ...ex,
    scheduleMatch: getExamScheduleMatch(ex),
  }));

  const availableTokenDates = [
    ...new Set(schedules.map((s) => s.exam_date).filter(Boolean)),
  ].sort();

  const availableTokenClasses = [
    ...new Set(exams.map((e) => e.target_class).filter(Boolean)),
  ].sort();

  const availableTokenSessions = [
    ...new Set(
      schedules
        .filter((s) => !tokenDateFilter || tokenDateFilter === 'ALL' || s.exam_date === tokenDateFilter)
        .flatMap((s) =>
          (s.slots || []).map(
            (sl, i) => `Sesi ${sl.session || i + 1} (${sl.start_time || '-'} - ${sl.end_time || '-'})`
          )
        )
    ),
  ];

  const isTokenFilterSelected = Boolean(tokenDateFilter || tokenClassFilter);

  const filteredTokenExams = isTokenFilterSelected
    ? enrichedExams.filter((ex) => {
        if (tokenClassFilter && tokenClassFilter !== 'ALL' && ex.target_class !== tokenClassFilter) {
          return false;
        }
        if (tokenDateFilter && tokenDateFilter !== 'ALL') {
          if (tokenDateFilter === 'UNSCHEDULED') {
            if (ex.scheduleMatch) return false;
          } else if (ex.scheduleMatch?.exam_date !== tokenDateFilter) {
            return false;
          }
        }
        if (tokenSessionFilter !== 'ALL') {
          const slotLabel = ex.scheduleMatch
            ? `Sesi ${ex.scheduleMatch.session} (${ex.scheduleMatch.start_time} - ${ex.scheduleMatch.end_time})`
            : '';
          if (slotLabel !== tokenSessionFilter) return false;
        }
        return true;
      })
    : [];

  const handlePrintTokenListPDF = () => {
    if (!isTokenFilterSelected) {
      showToast('Silakan pilih tanggal diujikan atau kelas terlebih dahulu sebelum mencetak PDF.', 'error');
      return;
    }
    if (filteredTokenExams.length === 0) {
      showToast('Tidak ada daftar paket soal / token pada filter saat ini untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const rowsHtml = filteredTokenExams
      .map((ex, idx) => {
        const teacher = users.find((u) => u.id === ex.teacher_id);
        const timeText = ex.scheduleMatch
          ? `${formatIndoDate(ex.scheduleMatch.exam_date)}<br/><small>Sesi ${ex.scheduleMatch.session} (${ex.scheduleMatch.start_time} - ${ex.scheduleMatch.end_time})</small>`
          : '<em>Belum dijadwalkan</em>';

        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${ex.subject}</strong></td>
            <td>${ex.title}</td>
            <td style="text-align:center;">${ex.target_class}</td>
            <td>${teacher?.name || '-'}</td>
            <td>${timeText}</td>
            <td style="text-align:center;">${ex.duration_minutes} mnt / ${ex.questions?.length || 0} soal</td>
            <td style="text-align:center; font-family:monospace; font-size:14px; font-weight:bold; letter-spacing:1.5px; background:#fef3c7;">
              ${ex.token}
            </td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Daftar Token & Paket Soal Ujian</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          ${sharedKopStyles}
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
          @media print { @page { margin: 12mm; } }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml('Daftar Token & Paket Soal Ujian Online (Pegangan Panitia & Pengawas)')}
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Mata Pelajaran</th>
              <th>Judul Paket Ujian</th>
              <th>Kelas</th>
              <th>Guru Pembuat</th>
              <th>Waktu Diujikan</th>
              <th>Durasi & Soal</th>
              <th>Token Ujian</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleDeleteExam = async (ex) => {
    if (!window.confirm(`Hapus paket soal "${ex.title}" beserta seluruh nilai terkait?`)) return;
    setDeletingExamId(ex.id);
    try {
      await supabase.from('submissions').delete().eq('exam_id', ex.id);
      const { error } = await supabase.from('exams').delete().eq('id', ex.id);
      if (error) {
        showToast(`Gagal menghapus paket ujian: ${error.message}`, 'error');
      } else {
        showToast('Paket ujian berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingExamId(null);
    }
  };

  // ==================== LIHAT NILAI SELURUH MAPEL (WAJIB PILIH KELAS) ====================
  const isGradeClassSelected = Boolean(gradeClassFilter);

  const availableGradeClassSubjects = isGradeClassSelected
    ? [
        ...new Set(
          fetchedAdminSubmissions
            .map((sub) => exams.find((e) => String(e.id) === String(sub.exam_id))?.subject)
            .filter(Boolean)
        ),
      ].sort()
    : [];

  const filteredGradeSubmissions = isGradeClassSelected
    ? fetchedAdminSubmissions.filter((sub) => {
        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
        if (gradeSubjectFilter !== 'ALL' && ex?.subject !== gradeSubjectFilter) return false;
        return true;
      })
    : [];

  const exportAllGradesToExcel = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mengunduh rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih.', 'error');
      return;
    }

    const sortedList = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => String(u.id) === String(a.student_id));
      const stuB = users.find((u) => String(u.id) === String(b.student_id));
      const clsCompare = (stuA?.class_name || '').localeCompare(stuB?.class_name || '');
      if (clsCompare !== 0) return clsCompare;
      return (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rows = sortedList.map((sub, idx) => {
      const stu = users.find((u) => String(u.id) === String(sub.student_id));
      const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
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
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai_Admin');
    XLSX.writeFile(wb, `Rekap_Nilai_${gradeClassFilter}_${gradeSubjectFilter}.xlsx`);
    showToast(`Berhasil mengunduh ${rows.length} baris rekap nilai!`);
  };

  const handlePrintRecapPDF = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mencetak PDF rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const sorted = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => String(u.id) === String(a.student_id));
      const stuB = users.find((u) => String(u.id) === String(b.student_id));
      return (stuA?.class_name || '').localeCompare(stuB?.class_name || '') || (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rowsHtml = sorted
      .map((sub, idx) => {
        const stu = users.find((u) => String(u.id) === String(sub.student_id));
        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${stu?.exam_number || stu?.username || '-'}</td>
            <td>${stu?.name || '-'}</td>
            <td style="text-align:center;">${stu?.class_name || '-'}</td>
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
        <title>Rekap Nilai Seluruh Mapel - Admin</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          ${sharedKopStyles}
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
          @media print { @page { margin: 12mm; } }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml(`Rekapitulasi Nilai Ujian Online (Kelas: ${gradeClassFilter} | Mapel: ${gradeSubjectFilter})`)}
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>No. Peserta</th>
              <th>Nama Siswa</th>
              <th>Kelas</th>
              <th>Mata Pelajaran</th>
              <th>Judul Ujian</th>
              <th>Auto</th>
              <th>Esai</th>
              <th>Nilai</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      {/* 4 KARTU RINGKASAN STATISTIK ADMIN */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Total Akun Terdaftar</p>
            <p className="text-xl font-extrabold text-slate-800">{adminStats.totalStudents} Siswa</p>
            <p className="text-[11px] text-slate-400">{adminStats.totalStaff} Guru / Kepsek / Admin</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Paket Soal & Jadwal</p>
            <p className="text-xl font-extrabold text-slate-800">{adminStats.totalExams} Paket Soal</p>
            <p className="text-[11px] text-slate-400">{adminStats.totalSchedules} Hari Ujian Terjadwal</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Pelanggaran & Ulang</p>
            <p className="text-xl font-extrabold text-rose-600">{adminStats.terminatedCount} Dihentikan</p>
            <p className="text-[11px] text-slate-400">{adminStats.retakeAllowedCount} Izin Ulang Aktif</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Nilai Masuk & Rata-Rata</p>
            <p className="text-xl font-extrabold text-emerald-700">{adminStats.totalSubmissions} Lembar</p>
            <p className="text-[11px] text-slate-400">Rata-rata global: {adminStats.avgScore}</p>
          </div>
        </div>
      </div>

      {/* KARTU PENGATURAN PIN PENGAWAS APLIKASI ANDROID (DINAMIS) */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-5 rounded-2xl border border-indigo-800/60 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-sm sm:text-base text-white">
                PIN Pengawas Aplikasi Ujian Android (UjianGuard)
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                Sinkron Otomatis ke APK
              </span>
            </div>
            <p className="text-xs text-indigo-200 mt-0.5">
              Digunakan pengawas ruang untuk melepas kunci layar / keluar dari aplikasi ujian pada HP siswa. PIN aktif saat ini:{' '}
              <strong className="font-mono text-amber-300 tracking-widest text-sm">{proctorPin}</strong>
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProctorPin} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={8}
            required
            placeholder="4-8 digit angka"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            className="w-36 sm:w-40 px-3.5 py-2.5 rounded-xl bg-white/10 border border-indigo-400/40 text-white placeholder-indigo-300/60 font-mono font-extrabold text-sm tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={savingPin}
            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-amber-600 text-slate-950 font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-sm transition"
          >
            {savingPin ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{savingPin ? 'Menyimpan...' : 'Simpan PIN'}</span>
          </button>
        </form>
      </div>

      {/* NAVIGASI TAB (LIVE MONITORING & IZIN ULANG DIGABUNG) */}
      <div className="flex overflow-x-auto gap-2 pb-1">
        <TabButton active={tab === 'users'} onClick={() => setTab('users')} icon={<Users className="w-4 h-4" />} label={`Kelola Akun (${users.length})`} />
        <TabButton active={tab === 'schedules'} onClick={() => setTab('schedules')} icon={<Calendar className="w-4 h-4" />} label="Jadwal Ujian" />
        <TabButton active={tab === 'tokens'} onClick={() => setTab('tokens')} icon={<KeyRound className="w-4 h-4" />} label={`Token & Paket Soal (${exams.length})`} />
        <TabButton active={tab === 'live'} onClick={() => setTab('live')} icon={<Activity className="w-4 h-4" />} label="Live Monitoring & Izin Ulang" />
        <TabButton active={tab === 'grades'} onClick={() => setTab('grades')} icon={<Award className="w-4 h-4" />} label={`Lihat Nilai (${fetchedAdminSubmissions.length})`} />
        <TabButton active={tab === 'berita_acara'} onClick={() => setTab('berita_acara')} icon={<FileText className="w-4 h-4" />} label="Berita Acara & Absensi" />
      </div>

      {/* TAB 1: KELOLA AKUN (WAJIB PILIH ROLE / KELAS TERLEBIH DAHULU) */}
      {tab === 'users' && (
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 flex items-center gap-2 text-base">
                <UserPlus className="w-5 h-5 text-indigo-600" />
                <span>{editingUserId ? 'Edit Data Akun Pengguna' : 'Tambah Akun Pengguna Baru'}</span>
              </h2>
              {editingUserId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingUserId(null);
                    setForm({ name: '', username: '', password: '', role: 'siswa', class_name: '', exam_number: '' });
                  }}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <form onSubmit={handleSaveUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                required
                placeholder="Nama Lengkap"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Username / NISN"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold"
              >
                <option value="siswa">Siswa</option>
                <option value="guru">Guru</option>
                <option value="kepsek">Kepala Sekolah</option>
                <option value="admin">Admin</option>
              </select>

              {form.role === 'siswa' ? (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Kelas (cth: VII-A)"
                    value={form.class_name}
                    onChange={(e) => setForm({ ...form, class_name: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase"
                  />
                  <input
                    type="text"
                    placeholder="No. Peserta Ujian"
                    value={form.exam_number}
                    onChange={(e) => setForm({ ...form, exam_number: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </>
              ) : (
                <div className="lg:col-span-2 flex items-center text-xs text-slate-400 px-2">
                  *Kelas & No. Peserta khusus akun Siswa
                </div>
              )}

              <button
                type="submit"
                disabled={submittingUser}
                className="sm:col-span-2 lg:col-span-6 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition inline-flex items-center justify-center gap-2"
              >
                {submittingUser && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>
                  {submittingUser
                    ? 'Menyimpan Data Akun...'
                    : editingUserId
                    ? 'Simpan Perubahan Akun'
                    : 'Simpan Akun Baru'}
                </span>
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Import Massal Akun via Excel (.xlsx)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Kolom template: <b>no_peserta_ujian</b>, <b>nama</b>, <b>username</b>, <b>password</b>, <b>role</b> (siswa/guru/kepsek/admin), dan <b>kelas</b>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={downloadExcelTemplate}
                  className="px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template Excel</span>
                </button>
                <label
                  className={`px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 transition ${
                    uploadingExcel
                      ? 'bg-emerald-400 cursor-wait'
                      : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                  }`}
                >
                  {uploadingExcel ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingExcel ? 'Mengupload & Memproses...' : 'Upload File Excel'}</span>
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    disabled={uploadingExcel}
                    onChange={handleExcelUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-600" />
                  <span>Upload Massal Pas Foto Siswa / Guru</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Beri nama file foto sesuai <b>username</b> atau <b>no_peserta_ujian</b> (misal: <code>0091234561.jpg</code>), lalu pilih banyak file sekaligus.
                </p>
              </div>
              <div>
                <label
                  className={`px-4 py-2 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    uploadingPhotos
                      ? 'bg-indigo-400 cursor-wait'
                      : 'bg-indigo-600 hover:bg-indigo-700 cursor-pointer'
                  }`}
                >
                  {uploadingPhotos ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingPhotos ? 'Mengompresi & Mengupload Foto...' : 'Pilih Banyak File Foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploadingPhotos}
                    onChange={handleBulkPhotoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Filter Wajib Pilih Role / Kelas Terlebih Dahulu */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setClassFilter('ALL');
                    setSelectedUserIds([]);
                  }}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold outline-none transition ${
                    !isUserFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Role Akun Terlebih Dahulu --</option>
                  <option value="siswa">Siswa ({users.filter((u) => u.role === 'siswa').length})</option>
                  <option value="guru">Guru ({users.filter((u) => u.role === 'guru').length})</option>
                  <option value="kepsek">Kepala Sekolah ({users.filter((u) => u.role === 'kepsek').length})</option>
                  <option value="admin">Admin ({users.filter((u) => u.role === 'admin').length})</option>
                  <option value="ALL">Tampilkan Semua Role ({users.length})</option>
                </select>

                {isUserFilterSelected && roleFilter === 'siswa' && (
                  <select
                    value={classFilter}
                    onChange={(e) => {
                      setClassFilter(e.target.value);
                      setSelectedUserIds([]);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                  >
                    <option value="ALL">Semua Kelas Siswa</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        Kelas {cls}
                      </option>
                    ))}
                  </select>
                )}

                {isUserFilterSelected && (
                  <input
                    type="text"
                    value={searchUser}
                    onChange={(e) => setSearchUser(e.target.value)}
                    placeholder="Cari nama / NISN / no. peserta..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-52"
                  />
                )}
              </div>

              {isUserFilterSelected && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedUserIds.length > 0 && (
                    <button
                      type="button"
                      disabled={bulkDeletingUsers}
                      onClick={handleBulkDeleteUsers}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                    >
                      {bulkDeletingUsers ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                      <span>
                        {bulkDeletingUsers
                          ? 'Menghapus Terpilih...'
                          : `Hapus Terpilih (${selectedUserIds.length})`}
                      </span>
                    </button>
                  )}

                  {filteredUsers.some((u) => u.role === 'siswa') && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetStudents = filteredUsers.filter((u) => u.role === 'siswa');
                        if (targetStudents.length === 0) {
                          showToast('Tidak ada akun siswa pada filter saat ini untuk dicetak kartunya.', 'error');
                          return;
                        }
                        setExamCardModal({
                          students: targetStudents,
                          title: classFilter !== 'ALL' ? `Kelas ${classFilter}` : 'Semua Kelas Terfilter',
                        });
                      }}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Cetak Kartu Ujian ({filteredUsers.filter((u) => u.role === 'siswa').length} Siswa)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {!isUserFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Users className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Role Akun Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Role Akun Terlebih Dahulu --"</strong> di atas (misal: <b>Siswa</b> lalu pilih kelas, atau <b>Guru</b>) untuk memuat daftar akun.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3 w-10 text-center">
                        <label className="inline-flex items-center justify-center cursor-pointer relative">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            onChange={toggleSelectAllUsers}
                            title="Pilih Semua Akun di Halaman Ini"
                            className="peer appearance-none w-[18px] h-[18px] rounded-[6px] border-[1.5px] border-slate-400 bg-white checked:bg-indigo-600 checked:border-indigo-600 hover:border-indigo-500 transition-all cursor-pointer"
                          />
                          <svg
                            className="w-3 h-3 text-white pointer-events-none hidden peer-checked:block absolute"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="3.5 8.5 6.5 11.5 12.5 4.5" />
                          </svg>
                        </label>
                      </th>
                      <th className="px-4 py-3">Nama & No. Peserta</th>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Password</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const isChecked = selectedUserIds.includes(u.id);
                      const isSelf = currentUser?.id === u.id;
                      return (
                        <tr key={u.id} className={isChecked ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                          <td className="px-4 py-3 text-center">
                            <label className="inline-flex items-center justify-center cursor-pointer relative">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectSingleUser(u.id)}
                                className="peer appearance-none w-[18px] h-[18px] rounded-[6px] border-[1.5px] border-slate-300 bg-white checked:bg-indigo-600 checked:border-indigo-600 hover:border-indigo-400 transition-all cursor-pointer"
                              />
                              <svg
                                className="w-3 h-3 text-white pointer-events-none hidden peer-checked:block absolute"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="3.5 8.5 6.5 11.5 12.5 4.5" />
                              </svg>
                            </label>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {u.photo_url ? (
                                <img src={u.photo_url} alt={u.name} className="w-8 h-8 rounded-full object-cover border" />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                                  {u.name?.charAt(0)}
                                </div>
                              )}
                              <div>
                                <p className="font-bold text-slate-800">{u.name}</p>
                                {u.role === 'siswa' && (
                                  <p className="text-[11px] font-mono text-indigo-600">
                                    No. Peserta: {u.exam_number || '-'}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{u.username}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">{u.password}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                                u.role === 'admin'
                                  ? 'bg-rose-100 text-rose-700'
                                  : u.role === 'kepsek'
                                  ? 'bg-purple-100 text-purple-700'
                                  : u.role === 'guru'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-indigo-100 text-indigo-700'
                              }`}
                            >
                              {u.role === 'kepsek' ? 'Kepala Sekolah' : u.role}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs font-bold">{u.class_name || '-'}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              {!isSelf && onImpersonateUser && (
                                <button
                                  type="button"
                                  onClick={() => onImpersonateUser(u)}
                                  title={`Masuk sebagai ${u.name}`}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Masuk</span>
                                </button>
                              )}
                              {u.role === 'siswa' && (
                                <button
                                  type="button"
                                  onClick={() => setExamCardModal({ students: [u], title: u.name })}
                                  title="Cetak Kartu Ujian Siswa Ini"
                                  className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-lg"
                                >
                                  <CreditCard className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleEditUserClick(u)}
                                title="Edit Akun"
                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingUserId === u.id}
                                onClick={() => handleDeleteUser(u.id, u.name)}
                                title="Hapus Akun"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-50"
                              >
                                {deletingUserId === u.id ? (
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
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan="7" className="text-center py-8 text-slate-400">
                          Tidak ada akun yang cocok dengan filter.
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

      {/* TAB 2: JADWAL UJIAN */}
      {tab === 'schedules' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-50/70 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    Pengaturan Master Kelas, Ruang Ujian & Jam Sesi Default
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Saat ini terdaftar <b>{masterClassRooms.length} Kelas</b> & <b>{masterSessionTemplates.length} Sesi Default</b> yang otomatis terisi saat membuat jadwal baru.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMasterConfig((v) => !v)}
                className="px-3.5 py-1.5 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-600 hover:text-white text-indigo-700 text-xs font-bold transition"
              >
                {showMasterConfig ? 'Tutup Pengaturan Master ▲' : 'Atur Master Kelas & Jam Default ▼'}
              </button>
            </div>

            {showMasterConfig && (
              <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6 bg-slate-50/50">
                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                      1. Master Kelas & Ruang Ujian
                    </h4>
                    <button
                      type="button"
                      onClick={handleSyncClassesFromStudents}
                      className="text-[11px] font-bold text-indigo-600 hover:underline inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Tarik dari Akun Siswa</span>
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Nama Kelas (cth: VII-A)"
                      value={newMasterClass}
                      onChange={(e) => setNewMasterClass(e.target.value)}
                      className="w-1/2 px-3 py-1.5 rounded-lg border border-slate-300 text-xs uppercase"
                    />
                    <input
                      type="text"
                      placeholder="Ruang Ujian (cth: Ruang 01)"
                      value={newMasterRoom}
                      onChange={(e) => setNewMasterRoom(e.target.value)}
                      className="w-1/2 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddMasterClassRoom}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {masterClassRooms.map((cr, idx) => (
                      <div key={idx} className="px-3 py-2 flex items-center gap-2 bg-white">
                        <input
                          type="text"
                          value={cr.class_name}
                          onChange={(e) => handleUpdateMasterClassRoom(idx, 'class_name', e.target.value)}
                          className="w-28 px-2 py-1 rounded border border-slate-200 text-xs font-bold uppercase"
                        />
                        <span className="text-slate-400 text-xs">→</span>
                        <input
                          type="text"
                          value={cr.room}
                          placeholder="Nama Ruang"
                          onChange={(e) => handleUpdateMasterClassRoom(idx, 'room', e.target.value)}
                          className="flex-1 px-2 py-1 rounded border border-slate-200 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteMasterClassRoom(idx)}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          title="Hapus Kelas dari Master"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {masterClassRooms.length === 0 && (
                      <p className="text-center py-4 text-xs text-slate-400">
                        Belum ada daftar kelas. Tambahkan kelas di atas atau klik "Tarik dari Akun Siswa".
                      </p>
                    )}
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                      2. Default Jumlah Sesi & Jam Ujian
                    </h4>
                    <select
                      value={masterSessionTemplates.length}
                      onChange={(e) => handleMasterSessionCountChange(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} Sesi Default
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    {masterSessionTemplates.map((tpl, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-extrabold text-indigo-700">Sesi {idx + 1}</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="time"
                            value={tpl.start_time}
                            onChange={(e) => handleUpdateMasterSessionTime(idx, 'start_time', e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                          />
                          <span className="text-xs text-slate-500">s/d</span>
                          <input
                            type="time"
                            value={tpl.end_time}
                            onChange={(e) => handleUpdateMasterSessionTime(idx, 'end_time', e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    *Perubahan pada Master otomatis disimpan dan langsung diterapkan pada form pembuatan jadwal baru di bawah.
                  </p>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveSchedule} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-800 text-base">
                  {editingScheduleId ? 'Edit Jadwal Pelaksanaan Ujian' : 'Tambah Jadwal Pelaksanaan Ujian'}
                </h2>
                {editingScheduleId && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                    Mode Edit
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!editingScheduleId && (
                  <button
                    type="button"
                    onClick={() => setSessionGroups(buildGroupsFromMaster())}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                    title="Muat ulang seluruh kelas & jam dari pengaturan Master"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reset ke Template Master</span>
                  </button>
                )}
                {editingScheduleId && (
                  <button
                    type="button"
                    onClick={resetScheduleForm}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl"
                  >
                    Batal Edit
                  </button>
                )}
                {schedules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePrintSchedulesPDF(schedules)}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF Semua Jadwal</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Ujian</label>
                <input
                  type="date"
                  required
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Jumlah Sesi Utama Hari Ini</label>
                <select
                  value={sessionGroups.length}
                  onChange={(e) => handleSessionsCountChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} Sesi
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <datalist id="master-classes-datalist">
              {masterClassRooms.map((cr) => (
                <option key={cr.class_name} value={cr.class_name} />
              ))}
            </datalist>

            <div className="space-y-4">
              {sessionGroups.map((grp, sIdx) => (
                <div key={sIdx} className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-extrabold text-xs">
                        Sesi {sIdx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          required
                          value={grp.start_time}
                          onChange={(e) => updateSessionHeader(sIdx, 'start_time', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                        />
                        <span className="text-xs font-bold text-slate-500">s/d</span>
                        <input
                          type="time"
                          required
                          value={grp.end_time}
                          onChange={(e) => updateSessionHeader(sIdx, 'end_time', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                        />
                      </div>
                      <span className="text-[11px] text-slate-500">
                        ({grp.items.length} kelas aktif di sesi ini)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {grp.items.length > 1 && grp.items[0]?.subject?.trim() && (
                        <button
                          type="button"
                          onClick={() => applySubjectToAllInSession(sIdx)}
                          className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition"
                          title="Salin mata pelajaran dari baris #1 ke seluruh kelas di sesi ini"
                        >
                          Samakan Mapel "{grp.items[0].subject}"
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => addSubItem(sIdx, true)}
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition"
                      >
                        + Tambah Sub-Sesi
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {grp.items.map((item, itemIdx) => (
                      <div
                        key={itemIdx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200"
                      >
                        <div className="sm:col-span-1 text-[11px] font-bold text-slate-400 text-center">
                          #{sIdx + 1}.{itemIdx + 1}
                        </div>

                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            required
                            list="master-classes-datalist"
                            placeholder="Kelas"
                            value={item.class_name}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'class_name', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold uppercase bg-indigo-50/40"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            placeholder="Ruang Ujian"
                            value={item.room}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'room', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-indigo-700"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <input
                            type="text"
                            required
                            placeholder="Mata Pelajaran"
                            value={item.subject}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'subject', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <select
                            value={item.proctor_name}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'proctor_name', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            <option value="">-- Pilih Pengawas --</option>
                            {users
                              .filter((u) => u.role === 'guru')
                              .map((g) => (
                                <option key={g.id} value={g.name}>
                                  {g.name}
                                </option>
                              ))}
                          </select>
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {grp.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeSubItem(sIdx, itemIdx)}
                              title="Hapus Kelas Ini dari Sesi"
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingSchedule}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2"
              >
                {savingSchedule && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>
                  {savingSchedule
                    ? 'Menyimpan Jadwal...'
                    : editingScheduleId
                    ? 'Simpan Perubahan Jadwal'
                    : 'Simpan Jadwal Ujian'}
                </span>
              </button>
              {editingScheduleId && (
                <button
                  type="button"
                  onClick={resetScheduleForm}
                  className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* Filter Wajib Pilih Tanggal Terlebih Dahulu untuk Daftar Jadwal Tersimpan */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-800 text-sm">Daftar Jadwal Pelaksanaan Ujian Tersimpan</h3>
              <p className="text-xs text-slate-500">
                Pilih tanggal pelaksanaan ujian untuk melihat, mengedit, atau mencetak jadwal sesi pada tanggal tersebut.
              </p>
            </div>
            <div className="sm:w-80">
              <select
                value={scheduleViewDateFilter}
                onChange={(e) => setScheduleViewDateFilter(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                  !isScheduleDateFilterSelected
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
          </div>

          {!isScheduleDateFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Tanggal Ujian Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Tanggal Ujian Terlebih Dahulu --"</strong> di atas untuk menampilkan detail sesi, ruang, dan pengawas ujian pada hari tersebut.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedSchedules.map((sch) => {
                const sessionMap = new Map();
                (sch.slots || []).forEach((sl, idx) => {
                  const sessNum = Number(sl.session) || idx + 1;
                  const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
                  if (!sessionMap.has(key)) {
                    sessionMap.set(key, {
                      session: sessNum,
                      start_time: sl.start_time || '-',
                      end_time: sl.end_time || '-',
                      items: [],
                    });
                  }
                  sessionMap.get(key).items.push(sl);
                });
                const groupedSessions = Array.from(sessionMap.values()).sort((a, b) => a.session - b.session);

                return (
                  <div
                    key={sch.id}
                    className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
                      editingScheduleId === sch.id ? 'border-amber-400 ring-2 ring-amber-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="bg-slate-800 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-sm">{formatIndoDate(sch.exam_date)}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold">
                          {groupedSessions.length} Sesi
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditScheduleClick(sch)}
                          className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintSchedulesPDF([sch])}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Cetak PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingScheduleId === sch.id}
                          onClick={() => handleDeleteSchedule(sch.id)}
                          className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {deletingScheduleId === sch.id ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>{deletingScheduleId === sch.id ? 'Menghapus...' : 'Hapus'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-4 space-y-3 bg-slate-50/60">
                      {groupedSessions.map((grp) => (
                        <div
                          key={grp.session}
                          className="bg-white rounded-xl border border-indigo-200 overflow-hidden shadow-xs"
                        >
                          <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-100 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-md bg-indigo-600 text-white font-extrabold text-[11px]">
                                Sesi {grp.session}
                              </span>
                              <span className="text-xs font-bold text-indigo-950">
                                Pukul {grp.start_time} – {grp.end_time} WIB
                              </span>
                            </div>
                            <span className="text-[11px] font-semibold text-indigo-700">
                              {grp.items.length} Kelas / Ruang
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50/80 text-slate-500 uppercase border-b border-slate-100">
                                <tr>
                                  <th className="px-4 py-2 w-12 text-center">No</th>
                                  <th className="px-4 py-2">Mata Pelajaran</th>
                                  <th className="px-4 py-2">Kelas</th>
                                  <th className="px-4 py-2">Ruang</th>
                                  <th className="px-4 py-2">Pengawas</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {grp.items.map((sl, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50">
                                    <td className="px-4 py-2 text-center text-slate-400 font-bold">{idx + 1}</td>
                                    <td className="px-4 py-2 font-semibold text-slate-800">{sl.subject}</td>
                                    <td className="px-4 py-2 font-bold text-slate-900">{sl.class_name}</td>
                                    <td className="px-4 py-2 font-semibold text-indigo-700">{sl.room || '-'}</td>
                                    <td className="px-4 py-2 text-slate-700">{sl.proctor_name || '-'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {displayedSchedules.length === 0 && (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-400">
                  Belum ada jadwal ujian yang tersimpan pada tanggal yang dipilih.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TOKEN & PAKET SOAL (WAJIB PILIH TANGGAL DIUJIKAN ATAU KELAS TERLEBIH DAHULU) */}
      {tab === 'tokens' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Daftar Paket Soal & Token Ujian</h2>
                <p className="text-xs text-slate-500">
                  Pilih tanggal pelaksanaan ujian atau kelas terlebih dahulu untuk menampilkan daftar paket soal dan token.
                </p>
              </div>
              {isTokenFilterSelected && (
                <button
                  type="button"
                  onClick={handlePrintTokenListPDF}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak PDF Daftar Token ({filteredTokenExams.length})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  1. Pilih Tanggal Diujikan (Wajib)
                </label>
                <select
                  value={tokenDateFilter}
                  onChange={(e) => {
                    setTokenDateFilter(e.target.value);
                    setTokenSessionFilter('ALL');
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Tanggal Diujikan --</option>
                  {availableTokenDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatIndoDate(dt)}
                    </option>
                  ))}
                  <option value="UNSCHEDULED">Belum Masuk Jadwal</option>
                  <option value="ALL">Semua Tanggal ({exams.length})</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  2. Atau Pilih Kelas Tujuan
                </label>
                <select
                  value={tokenClassFilter}
                  onChange={(e) => setTokenClassFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Kelas --</option>
                  {availableTokenClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                  <option value="ALL">Semua Kelas</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  3. Filter Sesi / Jam Ujian
                </label>
                <select
                  disabled={!isTokenFilterSelected}
                  value={tokenSessionFilter}
                  onChange={(e) => setTokenSessionFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold ${
                    !isTokenFilterSelected
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  {!isTokenFilterSelected ? (
                    <option value="ALL">Pilih tanggal atau kelas dulu...</option>
                  ) : (
                    <>
                      <option value="ALL">Semua Sesi & Waktu</option>
                      {availableTokenSessions.map((sessLabel) => (
                        <option key={sessLabel} value={sessLabel}>
                          {sessLabel}
                        </option>
                      ))}
                    </>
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
                Silakan Pilih Tanggal Diujikan atau Kelas Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Tanggal Diujikan --"</strong> atau <strong>"-- Pilih Kelas --"</strong> di atas untuk memuat daftar paket soal beserta token ujiannya.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 w-12 text-center">No</th>
                      <th className="px-4 py-3">Mata Pelajaran & Paket Ujian</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Guru Pembuat</th>
                      <th className="px-4 py-3">Waktu Diujikan</th>
                      <th className="px-4 py-3">Durasi / Soal</th>
                      <th className="px-4 py-3 text-center">Token Ujian</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTokenExams.map((ex, idx) => {
                      const teacher = users.find((u) => u.id === ex.teacher_id);
                      return (
                        <tr key={ex.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-center text-xs font-bold text-slate-500">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <span className="text-[11px] font-bold text-indigo-600 uppercase block">{ex.subject}</span>
                            <span className="font-bold text-slate-800 text-xs sm:text-sm">{ex.title}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg">
                              {ex.target_class}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{teacher?.name || '-'}</td>
                          <td className="px-4 py-3 text-xs">
                            {ex.scheduleMatch ? (
                              <div>
                                <p className="font-bold text-slate-800">{formatIndoDate(ex.scheduleMatch.exam_date)}</p>
                                <p className="text-indigo-600 font-semibold">
                                  Sesi {ex.scheduleMatch.session} ({ex.scheduleMatch.start_time} - {ex.scheduleMatch.end_time})
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">Belum terjadwal</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {ex.duration_minutes} Menit • <b>{ex.questions?.length || 0}</b> Soal
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="px-3 py-1 bg-amber-100 border border-amber-300 text-amber-950 font-mono font-extrabold rounded-lg text-sm tracking-widest">
                              {ex.token}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setCloningExam(ex)}
                                title="Duplikat Paket Ujian"
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white rounded-lg text-xs font-bold inline-flex items-center gap-1"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Duplikat</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingExamId === ex.id}
                                onClick={() => handleDeleteExam(ex)}
                                title="Hapus Paket Ujian"
                                className="p-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-lg disabled:opacity-50"
                              >
                                {deletingExamId === ex.id ? (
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
                    {filteredTokenExams.length === 0 && (
                      <tr>
                        <td colSpan="8" className="text-center py-8 text-slate-400">
                          Tidak ada paket ujian / token pada filter waktu atau kelas yang dipilih.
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

      {/* TAB 4: LIVE MONITORING & IZIN ULANG UJIAN (GABUNGAN) */}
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

      {/* TAB 5: LIHAT NILAI SELURUH MAPEL, GRAFIK ANALISIS & PRINT PDF */}
      {tab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Lihat Nilai & Grafik Analisis Ujian</h2>
                <p className="text-xs text-slate-500">
                  Pilih kelas terlebih dahulu untuk menampilkan grafik sebaran nilai, daftar nilai, dan ekspor PDF / Excel.
                </p>
              </div>
             
              {isGradeClassSelected && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={recalculatingGrades || filteredGradeSubmissions.length === 0}
                    onClick={handleRecalculateClassGrades}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
                    title="Hitung ulang nilai lama agar mengikuti skema skala 100 & bobot 60% Objektif + 40% Esai"
                  >
                    <RefreshCw className={`w-4 h-4 ${recalculatingGrades ? 'animate-spin' : ''}`} />
                    <span>
                      {recalculatingGrades ? 'Menghitung Ulang...' : 'Hitung Ulang (60:40)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintRecapPDF}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF Rekap</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportAllGradesToExcel}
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
                      ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-200 text-slate-800'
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
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  2. Filter Mata Pelajaran
                </label>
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
                  value={gradeKkmThreshold}
                  onChange={(e) => setGradeKkmThreshold(Number(e.target.value) || 0)}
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
                Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> pada bagian filter di atas untuk menampilkan grafik analisis & rekap nilai siswa kelas tersebut.
              </p>
            </div>
          ) : loadingAdminGrades ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
              <RefreshCw className="w-7 h-7 animate-spin text-indigo-600 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                Menarik data nilai seluruh mata pelajaran Kelas {gradeClassFilter}...
              </p>
            </div>
          ) : (
            <>
              <GradeAnalyticsPanel
                filteredSubmissions={filteredGradeSubmissions}
                allSubmissions={fetchedAdminSubmissions}
                users={users}
                exams={exams}
                selectedClass={gradeClassFilter}
                selectedSubject={gradeSubjectFilter}
                kkm={gradeKkmThreshold}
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
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredGradeSubmissions.map((sub) => {
                        const stu = users.find((u) => String(u.id) === String(sub.student_id));
                        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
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
                          </tr>
                        );
                      })}
                      {filteredGradeSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="6" className="text-center py-8 text-slate-400">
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

      {/* TAB 6: BERITA ACARA */}
      {tab === 'berita_acara' && (
        <BeritaAcaraAttendancePanel
          exams={exams}
          users={users}
          submissions={submissions}
          schedules={schedules}
          defaultProctorName="Panitia Ujian"
          showToast={showToast}
        />
      )}

      {/* MODAL CETAK KARTU UJIAN */}
      {examCardModal && (
        <ExamCardModal
          students={examCardModal.students}
          title={examCardModal.title}
          onClose={() => setExamCardModal(null)}
        />
      )}

      {/* MODAL DUPLIKAT PAKET SOAL */}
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
import { supabase } from '../../lib/supabase';
import { compressPhotoFile } from '../../utils/mediaUpload';
import TabButton from '../common/TabButton';
import LiveMonitoringPanel from '../shared/LiveMonitoringPanel';
import BeritaAcaraAttendancePanel from '../shared/BeritaAcaraAttendancePanel';
import CloneExamModal from '../shared/CloneExamModal';
import ExamCardModal from './ExamCardModal';
import GradeAnalyticsPanel from '../shared/GradeAnalyticsPanel';
import {
  normalizeQuestionsScale100,
  calculateExamScores,
} from '../../utils/examHelpers';

const MASTER_SCHEDULE_STORAGE_KEY = 'cbt_admin_schedule_master_v1';

export default function AdminDashboard({
  currentUser,
  users,
  exams,
  submissions,
  schedules = [],
  proctorPin = '202601',
  onUpdateProctorPin,
  onImpersonateUser,
  refreshData,
  showToast,
}) {
  const [tab, setTab] = useState('users'); // users | schedules | tokens | grades | live | berita_acara

  // State Pengaturan PIN Pengawas APK
  const [pinInput, setPinInput] = useState(proctorPin);
  const [savingPin, setSavingPin] = useState(false);

  useEffect(() => {
    if (proctorPin) setPinInput(proctorPin);
  }, [proctorPin]);

  const handleSaveProctorPin = async (e) => {
    e.preventDefault();
    const cleaned = String(pinInput || '').replace(/\D/g, '').trim();
    if (cleaned.length < 4 || cleaned.length > 8) {
      showToast('PIN Pengawas wajib berupa 4 hingga 8 digit angka.', 'error');
      return;
    }

    setSavingPin(true);
    try {
      const { error } = await supabase
        .from('app_settings')
        .upsert(
          {
            setting_key: 'proctor_pin',
            setting_value: cleaned,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'setting_key' }
        );

      if (error) {
        showToast(`Gagal menyimpan PIN Pengawas: ${error.message}`, 'error');
      } else {
        setPinInput(cleaned);
        if (onUpdateProctorPin) onUpdateProctorPin(cleaned);
        if (typeof window !== 'undefined' && window.UjianGuardBridge?.setProctorPin) {
          try {
            window.UjianGuardBridge.setProctorPin(cleaned);
          } catch (_e) {}
        }
        showToast(`PIN Pengawas APK berhasil diperbarui menjadi "${cleaned}"!`);
      }
    } finally {
      setSavingPin(false);
    }
  };

  // Ringkasan Statistik Cepat Admin (KPI Cards)
  const adminStats = useMemo(() => {
    const totalStudents = users.filter((u) => u.role === 'siswa').length;
    const totalStaff = users.filter((u) => u.role !== 'siswa').length;
    const totalExams = exams.length;
    const totalSchedules = schedules.length;
    const terminatedCount = submissions.filter((s) => s.status === 'terminated').length;
    const retakeAllowedCount = submissions.filter((s) => s.allow_retake).length;
    const validScores = submissions
      .map((s) => Number(s.total_score))
      .filter((n) => Number.isFinite(n));
    const avgScore =
      validScores.length > 0
        ? (validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(1)
        : '0.0';

    return {
      totalStudents,
      totalStaff,
      totalExams,
      totalSchedules,
      terminatedCount,
      retakeAllowedCount,
      totalSubmissions: submissions.length,
      avgScore,
    };
  }, [users, exams, schedules, submissions]);

  // State Kelola Akun (WAJIB pilih Role terlebih dahulu: '')
  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role: 'siswa',
    class_name: '',
    exam_number: '',
  });
  const [editingUserId, setEditingUserId] = useState(null);
  const [submittingUser, setSubmittingUser] = useState(false);
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState(null);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [bulkDeletingUsers, setBulkDeletingUsers] = useState(false);

  const [roleFilter, setRoleFilter] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [searchUser, setSearchUser] = useState('');
  const [examCardModal, setExamCardModal] = useState(null);

  const availableClasses = [
    ...new Set(users.filter((u) => u.role === 'siswa').map((u) => u.class_name).filter(Boolean)),
  ].sort();

  // ==================== MASTER PENGATURAN JADWAL (KELAS-RUANG & JAM DEFAULT) ====================
  const [showMasterConfig, setShowMasterConfig] = useState(false);
  const [masterClassRooms, setMasterClassRooms] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MASTER_SCHEDULE_STORAGE_KEY) || 'null');
      if (saved?.classRooms && Array.isArray(saved.classRooms) && saved.classRooms.length > 0) {
        return saved.classRooms;
      }
    } catch (e) {}
    return [];
  });

  const [masterSessionTemplates, setMasterSessionTemplates] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MASTER_SCHEDULE_STORAGE_KEY) || 'null');
      if (saved?.sessionTemplates && Array.isArray(saved.sessionTemplates) && saved.sessionTemplates.length > 0) {
        return saved.sessionTemplates;
      }
    } catch (e) {}
    return [
      { session: 1, start_time: '07:30', end_time: '09:00' },
      { session: 2, start_time: '09:30', end_time: '11:00' },
    ];
  });

  const [newMasterClass, setNewMasterClass] = useState('');
  const [newMasterRoom, setNewMasterRoom] = useState('');

  useEffect(() => {
    if (masterClassRooms.length === 0 && availableClasses.length > 0) {
      const initial = availableClasses.map((cls, idx) => ({
        class_name: cls,
        room: `Ruang ${String(idx + 1).padStart(2, '0')}`,
      }));
      setMasterClassRooms(initial);
    }
  }, [availableClasses, masterClassRooms.length]);

  const persistMasterConfig = (nextClassRooms, nextTemplates) => {
    try {
      localStorage.setItem(
        MASTER_SCHEDULE_STORAGE_KEY,
        JSON.stringify({
          classRooms: nextClassRooms,
          sessionTemplates: nextTemplates,
        })
      );
    } catch (e) {}
  };

  const buildGroupsFromMaster = (
    templates = masterSessionTemplates,
    classRooms = masterClassRooms
  ) => {
    const safeTemplates =
      templates.length > 0
        ? templates
        : [
            { session: 1, start_time: '07:30', end_time: '09:00' },
            { session: 2, start_time: '09:30', end_time: '11:00' },
          ];

    const safeClassItems =
      classRooms.length > 0
        ? classRooms.map((cr) => ({
            subject: '',
            class_name: cr.class_name,
            room: cr.room || '',
            proctor_name: '',
          }))
        : [{ subject: '', class_name: '', room: '', proctor_name: '' }];

    return safeTemplates.map((tpl, idx) => ({
      session: idx + 1,
      start_time: tpl.start_time || '07:30',
      end_time: tpl.end_time || '09:00',
      items: safeClassItems.map((it) => ({ ...it })),
    }));
  };

  // State Jadwal Ujian Berbasis Sesi & Sub-Sesi (WAJIB pilih Tanggal terlebih dahulu: '')
  const [editingScheduleId, setEditingScheduleId] = useState(null);
  const [scheduleDate, setScheduleDate] = useState('');
  const [sessionGroups, setSessionGroups] = useState(() => buildGroupsFromMaster());
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [deletingScheduleId, setDeletingScheduleId] = useState(null);
  const [scheduleViewDateFilter, setScheduleViewDateFilter] = useState('');

  useEffect(() => {
    if (!editingScheduleId) {
      setSessionGroups(buildGroupsFromMaster(masterSessionTemplates, masterClassRooms));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterClassRooms, masterSessionTemplates]);

  // State Token & Paket Soal (WAJIB pilih Tanggal Diujikan atau Kelas terlebih dahulu: '')
  const [cloningExam, setCloningExam] = useState(null);
  const [deletingExamId, setDeletingExamId] = useState(null);
  const [tokenDateFilter, setTokenDateFilter] = useState('');
  const [tokenSessionFilter, setTokenSessionFilter] = useState('ALL');
  const [tokenClassFilter, setTokenClassFilter] = useState('');

  // State Lihat Nilai Seluruh Mapel (WAJIB pilih kelas terlebih dahulu: '')
  const [gradeClassFilter, setGradeClassFilter] = useState('');
  const [gradeSubjectFilter, setGradeSubjectFilter] = useState('ALL');
  const [gradeKkmThreshold, setGradeKkmThreshold] = useState(75);
  const [recalculatingGrades, setRecalculatingGrades] = useState(false);

  const handleRecalculateClassGrades = async () => {
    if (!isGradeClassSelected || recalculatingGrades) return;
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada kelas/mapel ini untuk dihitung ulang.', 'error');
      return;
    }

    const ok = window.confirm(
      `Hitung ulang ${filteredGradeSubmissions.length} data nilai siswa di Kelas ${gradeClassFilter}` +
        `${gradeSubjectFilter !== 'ALL' ? ` (Mapel: ${gradeSubjectFilter})` : ''} agar mengikuti skema baru (Objektif 100 + Esai 100, bobot akhir 60% Objektif + 40% Esai)?\n\n` +
        `Catatan: Skor esai yang sudah dikoreksi guru tetap dipertahankan.`
    );
    if (!ok) return;

    setRecalculatingGrades(true);
    try {
      const uniqueExamIds = [...new Set(filteredGradeSubmissions.map((s) => String(s.exam_id)))];
      const examQuestionsMap = {};

      for (const exId of uniqueExamIds) {
        const localEx = exams.find((e) => String(e.id) === exId);
        if (localEx && Array.isArray(localEx.questions)) {
          examQuestionsMap[exId] = normalizeQuestionsScale100(localEx.questions);
        } else {
          const { data } = await supabase
            .from('exams')
            .select('id, questions')
            .eq('id', exId)
            .single();
          if (data && Array.isArray(data.questions)) {
            examQuestionsMap[exId] = normalizeQuestionsScale100(data.questions);
          }
        }
      }

      let updatedCount = 0;
      const updatePromises = [];

      filteredGradeSubmissions.forEach((sub) => {
        const questions = examQuestionsMap[String(sub.exam_id)];
        if (!questions) return;

        const hasEssayQuestions = questions.some((q) => q.type === 'ESAI');
        const hasGradedDetail =
          sub.essay_detail && Object.keys(sub.essay_detail).length > 0;
        const effectiveEssayGraded = !hasEssayQuestions
          ? true
          : Boolean(sub.is_essay_graded) || Boolean(hasGradedDetail);

        const resScore = calculateExamScores(
          questions,
          sub.answers || {},
          sub.essay_detail || {},
          effectiveEssayGraded
        );

        const isChanged =
          Number(sub.pg_score) !== Number(resScore.pgScore) ||
          Number(sub.essay_score) !== Number(resScore.essayScore) ||
          Number(sub.total_score) !== Number(resScore.totalScore) ||
          Boolean(sub.is_essay_graded) !== effectiveEssayGraded;

        if (isChanged) {
          updatedCount += 1;
          updatePromises.push(
            supabase
              .from('submissions')
              .update({
                pg_score: resScore.pgScore,
                essay_score: resScore.essayScore,
                total_score: resScore.totalScore,
                is_essay_graded: effectiveEssayGraded,
              })
              .eq('id', sub.id)
          );
        }
      });

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      showToast(
        updatedCount > 0
          ? `Berhasil menyelaraskan ${updatedCount} dari ${filteredGradeSubmissions.length} nilai siswa ke skema 60:40!`
          : `Seluruh ${filteredGradeSubmissions.length} nilai siswa sudah sesuai dengan skema 60:40.`
      );

      if (refreshData) await refreshData();
    } catch (err) {
      showToast(`Gagal menghitung ulang nilai: ${err.message}`, 'error');
    } finally {
      setRecalculatingGrades(false);
    }
  };

  const logoUrl = `${window.location.origin}/logo.png`;

  const buildPdfHeaderHtml = (subtitle) => `
    <div class="header-kop">
      <img src="${logoUrl}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />
      <div class="kop-text">
        <h1>MTs Subanul Yaum</h1>
        <p>${subtitle}</p>
      </div>
    </div>
  `;

  const sharedKopStyles = `
    .header-kop {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
      border-bottom: 3px double #0f172a;
      padding-bottom: 10px;
      margin-bottom: 18px;
    }
    .kop-logo {
      width: 56px;
      height: 56px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .kop-text {
      text-align: center;
    }
    .kop-text h1 {
      margin: 0;
      font-size: 18px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #0f172a;
    }
    .kop-text p {
      margin: 4px 0 0 0;
      font-size: 12px;
      color: #475569;
    }
  `;

  const autoPrintScript = `
    <script>
      window.onload = function() {
        var imgs = document.images;
        var loaded = 0;
        if (!imgs || imgs.length === 0) {
          setTimeout(function() { window.print(); }, 250);
          return;
        }
        function checkDone() {
          loaded++;
          if (loaded >= imgs.length) {
            setTimeout(function() { window.print(); }, 250);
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
  `;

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

  // ==================== KELOLA AKUN (WAJIB PILIH ROLE / FILTER) ====================
  const isUserFilterSelected = Boolean(roleFilter);

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (submittingUser) return;
    setSubmittingUser(true);

    try {
      const payload = {
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password.trim(),
        role: form.role,
        class_name: form.role === 'siswa' ? form.class_name.trim().toUpperCase() : null,
        exam_number: form.role === 'siswa' ? form.exam_number.trim() : null,
      };

      let error = null;
      if (editingUserId) {
        const res = await supabase.from('users').update(payload).eq('id', editingUserId);
        error = res.error;
      } else {
        const res = await supabase.from('users').insert([payload]);
        error = res.error;
      }

      if (error) {
        showToast(`Gagal menyimpan akun: ${error.message}`, 'error');
      } else {
        showToast(editingUserId ? 'Data akun berhasil diperbarui!' : 'Akun baru berhasil ditambahkan!');
        setRoleFilter(payload.role);
        if (payload.role === 'siswa' && payload.class_name) {
          setClassFilter(payload.class_name);
        }
        setEditingUserId(null);
        setForm({ name: '', username: '', password: '', role: 'siswa', class_name: '', exam_number: '' });
        await refreshData();
      }
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleEditUserClick = (u) => {
    setEditingUserId(u.id);
    setForm({
      name: u.name || '',
      username: u.username || '',
      password: u.password || '',
      role: u.role || 'siswa',
      class_name: u.class_name || '',
      exam_number: u.exam_number || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteUser = async (id, name) => {
    if (!window.confirm(`Hapus akun "${name}"?`)) return;
    setDeletingUserId(id);
    try {
      const { error } = await supabase.from('users').delete().eq('id', id);
      if (error) {
        showToast(`Gagal menghapus akun: ${error.message}`, 'error');
      } else {
        setSelectedUserIds((prev) => prev.filter((item) => item !== id));
        showToast('Akun berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleBulkDeleteUsers = async () => {
    if (selectedUserIds.length === 0 || bulkDeletingUsers) return;
    if (
      !window.confirm(
        `PERINGATAN: Anda akan menghapus ${selectedUserIds.length} akun pengguna sekaligus secara permanen.\n\nLanjutkan hapus massal?`
      )
    ) {
      return;
    }

    setBulkDeletingUsers(true);
    try {
      const { error } = await supabase.from('users').delete().in('id', selectedUserIds);
      if (error) {
        showToast(`Gagal menghapus massal: ${error.message}`, 'error');
      } else {
        showToast(`Berhasil menghapus ${selectedUserIds.length} akun sekaligus!`);
        setSelectedUserIds([]);
        await refreshData();
      }
    } finally {
      setBulkDeletingUsers(false);
    }
  };

  const downloadExcelTemplate = () => {
    const sampleData = [
      {
        no_peserta_ujian: '2026-07-001',
        nama: 'Ahmad Fauzi',
        username: '0091234561',
        password: '123',
        role: 'siswa',
        kelas: 'VII-A',
      },
      {
        no_peserta_ujian: '2026-07-002',
        nama: 'Siti Aminah',
        username: '0091234562',
        password: '123',
        role: 'siswa',
        kelas: 'VII-A',
      },
      {
        no_peserta_ujian: '',
        nama: 'Budi Santoso, S.Pd',
        username: 'guru_budi',
        password: '123',
        role: 'guru',
        kelas: '',
      },
      {
        no_peserta_ujian: '',
        nama: 'H. Muhammad Ridwan, M.Pd',
        username: 'kepsek',
        password: '123',
        role: 'kepsek',
        kelas: '',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Akun');
    XLSX.writeFile(wb, 'Template_Import_Akun_Ujian.xlsx');
  };

  const handleExcelUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingExcel(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const data = XLSX.utils.sheet_to_json(wb.Sheets[wsname]);

        const validRoles = ['admin', 'guru', 'siswa', 'kepsek'];
        const formattedUsers = data
          .filter((row) => row.nama && row.username && row.password)
          .map((row) => {
            const rawRole = String(row.role || 'siswa').toLowerCase().trim();
            const role = validRoles.includes(rawRole) ? rawRole : 'siswa';
            const rawExamNum = row.no_peserta_ujian ?? row.no_peserta ?? row.exam_number ?? '';
            return {
              name: String(row.nama).trim(),
              username: String(row.username).trim(),
              password: String(row.password).trim(),
              role,
              class_name: role === 'siswa' ? String(row.kelas || '').trim().toUpperCase() : null,
              exam_number: role === 'siswa' && rawExamNum ? String(rawExamNum).trim() : null,
            };
          });

        if (formattedUsers.length === 0) {
          showToast('Format Excel tidak sesuai atau baris data kosong.', 'error');
          return;
        }

        const { error } = await supabase
          .from('users')
          .upsert(formattedUsers, { onConflict: 'username' });

        if (error) {
          showToast(`Gagal import Excel: ${error.message}`, 'error');
        } else {
          showToast(`Berhasil mengimport ${formattedUsers.length} akun!`);
          await refreshData();
        }
      } catch (err) {
        showToast('Gagal membaca file Excel.', 'error');
      } finally {
        setUploadingExcel(false);
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setUploadingExcel(false);
      showToast('Gagal membaca file dari perangkat.', 'error');
    };
    reader.readAsBinaryString(file);
  };

  const handleBulkPhotoUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setUploadingPhotos(true);
    let successCount = 0;
    let notFoundCount = 0;

    try {
      for (const file of files) {
        const baseName = file.name.replace(/\.[^/.]+$/, '').trim();
        const targetUser = users.find(
          (u) =>
            u.username.toLowerCase() === baseName.toLowerCase() ||
            (u.exam_number && u.exam_number.toLowerCase() === baseName.toLowerCase())
        );

        if (!targetUser) {
          notFoundCount += 1;
          continue;
        }

        try {
          const compressedUrl = await compressPhotoFile(file);
          const { error } = await supabase
            .from('users')
            .update({ photo_url: compressedUrl })
            .eq('id', targetUser.id);
          if (!error) successCount += 1;
        } catch (err) {}
      }

      if (successCount > 0) {
        showToast(
          `Berhasil memasang ${successCount} foto profil!${
            notFoundCount > 0 ? ` (${notFoundCount} file tidak cocok dengan username/no. peserta)` : ''
          }`
        );
        await refreshData();
      } else {
        showToast('Tidak ada nama file foto yang cocok dengan username / nomor peserta akun.', 'error');
      }
    } finally {
      setUploadingPhotos(false);
      e.target.value = '';
    }
  };

  const filteredUsers = isUserFilterSelected
    ? users.filter((u) => {
        if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
        if (roleFilter === 'siswa' && classFilter !== 'ALL' && u.class_name !== classFilter) return false;
        if (searchUser.trim()) {
          const q = searchUser.toLowerCase();
          const matchName = u.name?.toLowerCase().includes(q);
          const matchUser = u.username?.toLowerCase().includes(q);
          const matchExamNum = u.exam_number?.toLowerCase().includes(q);
          if (!matchName && !matchUser && !matchExamNum) return false;
        }
        return true;
      })
    : [];

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.id));

  const toggleSelectAllUsers = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedUserIds, ...filteredUsers.map((u) => u.id)]);
      setSelectedUserIds(Array.from(merged));
    }
  };

  const toggleSelectSingleUser = (id) => {
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  // ==================== KELOLA MASTER KELAS-RUANG & JAM SESI DEFAULT ====================
  const handleAddMasterClassRoom = () => {
    const cls = newMasterClass.trim().toUpperCase();
    const rm = newMasterRoom.trim();
    if (!cls) {
      showToast('Isi nama kelas terlebih dahulu.', 'error');
      return;
    }
    const existsIdx = masterClassRooms.findIndex((item) => item.class_name === cls);
    let updated;
    if (existsIdx >= 0) {
      updated = masterClassRooms.map((item, i) => (i === existsIdx ? { class_name: cls, room: rm } : item));
    } else {
      updated = [...masterClassRooms, { class_name: cls, room: rm }];
    }
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
    setNewMasterClass('');
    setNewMasterRoom('');
    showToast(`Master kelas ${cls} berhasil disimpan.`);
  };

  const handleUpdateMasterClassRoom = (idx, field, val) => {
    const updated = masterClassRooms.map((item, i) =>
      i === idx ? { ...item, [field]: field === 'class_name' ? val.toUpperCase() : val } : item
    );
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
  };

  const handleDeleteMasterClassRoom = (idx) => {
    const updated = masterClassRooms.filter((_, i) => i !== idx);
    setMasterClassRooms(updated);
    persistMasterConfig(updated, masterSessionTemplates);
  };

  const handleSyncClassesFromStudents = () => {
    if (availableClasses.length === 0) {
      showToast('Belum ada data kelas di daftar akun siswa.', 'error');
      return;
    }
    const existingMap = new Map(masterClassRooms.map((item) => [item.class_name, item.room]));
    const merged = availableClasses.map((cls, idx) => ({
      class_name: cls,
      room: existingMap.get(cls) || `Ruang ${String(idx + 1).padStart(2, '0')}`,
    }));
    setMasterClassRooms(merged);
    persistMasterConfig(merged, masterSessionTemplates);
    showToast(`Berhasil menyinkronkan ${merged.length} kelas dari akun siswa!`);
  };

  const handleMasterSessionCountChange = (count) => {
    const n = Math.max(1, Math.min(6, Number(count) || 1));
    const next = [...masterSessionTemplates];
    while (next.length < n) {
      next.push({
        session: next.length + 1,
        start_time: '08:00',
        end_time: '09:30',
      });
    }
    const trimmed = next.slice(0, n).map((item, i) => ({ ...item, session: i + 1 }));
    setMasterSessionTemplates(trimmed);
    persistMasterConfig(masterClassRooms, trimmed);
  };

  const handleUpdateMasterSessionTime = (idx, field, val) => {
    const updated = masterSessionTemplates.map((tpl, i) =>
      i === idx ? { ...tpl, [field]: val } : tpl
    );
    setMasterSessionTemplates(updated);
    persistMasterConfig(masterClassRooms, updated);
  };

  // ==================== JADWAL UJIAN (SESI + SUB-SESI + WAJIB PILIH TANGGAL) ====================
  const availableScheduleDates = [
    ...new Set(schedules.map((s) => s.exam_date).filter(Boolean)),
  ].sort();

  const isScheduleDateFilterSelected = Boolean(scheduleViewDateFilter);

  const displayedSchedules = isScheduleDateFilterSelected
    ? schedules.filter((sch) =>
        scheduleViewDateFilter === 'ALL' ? true : sch.exam_date === scheduleViewDateFilter
      )
    : [];

  const resetScheduleForm = () => {
    setEditingScheduleId(null);
    setScheduleDate('');
    setSessionGroups(buildGroupsFromMaster(masterSessionTemplates, masterClassRooms));
  };

  const handleEditScheduleClick = (sch) => {
    const rawSlots = Array.isArray(sch.slots) ? sch.slots : [];
    const groupedMap = new Map();

    rawSlots.forEach((sl, idx) => {
      const sessNum = Number(sl.session) || idx + 1;
      const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          session: sessNum,
          start_time: sl.start_time || '07:30',
          end_time: sl.end_time || '09:00',
          items: [],
        });
      }
      groupedMap.get(key).items.push({
        subject: sl.subject || '',
        class_name: sl.class_name || sl.target_class || '',
        room: sl.room || '',
        proctor_name: sl.proctor_name || '',
      });
    });

    const parsedGroups = Array.from(groupedMap.values()).sort((a, b) => a.session - b.session);

    setEditingScheduleId(sch.id);
    setScheduleDate(sch.exam_date || '');
    setSessionGroups(parsedGroups.length > 0 ? parsedGroups : buildGroupsFromMaster());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSessionsCountChange = (count) => {
    const n = Math.max(1, Math.min(6, Number(count) || 1));
    setSessionGroups((prev) => {
      const next = prev.map((g, i) => ({ ...g, session: i + 1 }));
      while (next.length < n) {
        const nextIdx = next.length;
        const tpl = masterSessionTemplates[nextIdx] || { start_time: '08:00', end_time: '09:30' };
        const defaultItems =
          masterClassRooms.length > 0
            ? masterClassRooms.map((cr) => ({
                subject: '',
                class_name: cr.class_name,
                room: cr.room || '',
                proctor_name: '',
              }))
            : [{ subject: '', class_name: '', room: '', proctor_name: '' }];

        next.push({
          session: nextIdx + 1,
          start_time: tpl.start_time,
          end_time: tpl.end_time,
          items: defaultItems,
        });
      }
      return next.slice(0, n);
    });
  };

  const updateSessionHeader = (sIdx, field, val) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => (i === sIdx ? { ...grp, [field]: val } : grp))
    );
  };

  const updateSubItem = (sIdx, itemIdx, field, val) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx) return grp;
        const nextItems = grp.items.map((it, j) => {
          if (j !== itemIdx) return it;
          if (field === 'class_name') {
            const upperCls = String(val || '').toUpperCase();
            const matchedMaster = masterClassRooms.find(
              (cr) => cr.class_name.toUpperCase() === upperCls.trim()
            );
            return {
              ...it,
              class_name: upperCls,
              room: matchedMaster ? matchedMaster.room : it.room,
            };
          }
          return { ...it, [field]: val };
        });
        return { ...grp, items: nextItems };
      })
    );
  };

  const applySubjectToAllInSession = (sIdx) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx || grp.items.length === 0) return grp;
        const firstSubj = grp.items[0].subject;
        if (!firstSubj.trim()) return grp;
        return {
          ...grp,
          items: grp.items.map((it) => ({ ...it, subject: firstSubj })),
        };
      })
    );
    showToast(`Mata pelajaran baris pertama diterapkan ke seluruh kelas di Sesi ${sIdx + 1}.`);
  };

  const addSubItem = (sIdx, copyPrevSubject = true) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx) return grp;
        const lastItem = grp.items[grp.items.length - 1];
        return {
          ...grp,
          items: [
            ...grp.items,
            {
              subject: copyPrevSubject && lastItem ? lastItem.subject : '',
              class_name: '',
              room: '',
              proctor_name: '',
            },
          ],
        };
      })
    );
  };

  const removeSubItem = (sIdx, itemIdx) => {
    setSessionGroups((prev) =>
      prev.map((grp, i) => {
        if (i !== sIdx || grp.items.length <= 1) return grp;
        return {
          ...grp,
          items: grp.items.filter((_, j) => j !== itemIdx),
        };
      })
    );
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (!scheduleDate) {
      showToast('Pilih tanggal pelaksanaan ujian terlebih dahulu.', 'error');
      return;
    }
    setSavingSchedule(true);
    try {
      const savedDate = scheduleDate;
      const flattenedSlots = sessionGroups.flatMap((grp, sIdx) =>
        grp.items.map((it) => ({
          session: sIdx + 1,
          start_time: grp.start_time,
          end_time: grp.end_time,
          subject: String(it.subject || '').trim(),
          class_name: String(it.class_name || '').trim().toUpperCase(),
          room: String(it.room || '').trim(),
          proctor_name: it.proctor_name || '',
        }))
      );

      const payload = {
        exam_date: savedDate,
        sessions_per_day: sessionGroups.length,
        slots: flattenedSlots,
      };

      let error = null;
      if (editingScheduleId) {
        const res = await supabase.from('exam_schedules').update(payload).eq('id', editingScheduleId);
        error = res.error;
      } else {
        const res = await supabase.from('exam_schedules').insert([payload]);
        error = res.error;
      }

      if (error) {
        showToast(`Gagal menyimpan jadwal: ${error.message}`, 'error');
      } else {
        showToast(editingScheduleId ? 'Jadwal ujian berhasil diperbarui!' : 'Jadwal ujian berhasil disimpan!');
        setScheduleViewDateFilter(savedDate);
        resetScheduleForm();
        await refreshData();
      }
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id) => {
    if (!window.confirm('Hapus jadwal ujian pada tanggal ini?')) return;
    setDeletingScheduleId(id);
    try {
      const { error } = await supabase.from('exam_schedules').delete().eq('id', id);
      if (error) {
        showToast(`Gagal menghapus jadwal: ${error.message}`, 'error');
      } else {
        if (editingScheduleId === id) resetScheduleForm();
        showToast('Jadwal ujian berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingScheduleId(null);
    }
  };

  // ==================== PRINT PDF JADWAL UJIAN (DESAIN TERPISAH PER SESI) ====================
  const handlePrintSchedulesPDF = (targetSchedules = schedules) => {
    if (!targetSchedules || targetSchedules.length === 0) {
      showToast('Belum ada jadwal ujian yang tersedia untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=980,height=740');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const blocksHtml = targetSchedules
      .map((sch) => {
        const sessionMap = new Map();
        (sch.slots || []).forEach((sl, idx) => {
          const sessNum = Number(sl.session) || idx + 1;
          const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
          if (!sessionMap.has(key)) {
            sessionMap.set(key, {
              session: sessNum,
              start_time: sl.start_time || '-',
              end_time: sl.end_time || '-',
              items: [],
            });
          }
          sessionMap.get(key).items.push(sl);
        });

        const groupedSessions = Array.from(sessionMap.values()).sort((a, b) => a.session - b.session);

        const sessionsHtml = groupedSessions
          .map((grp) => {
            const subRows = grp.items
              .map(
                (sl, rIdx) => `
                <tr>
                  <td style="text-align:center; color:#64748b; font-weight:bold;">${rIdx + 1}</td>
                  <td><strong style="color:#0f172a;">${sl.subject || '-'}</strong></td>
                  <td style="text-align:center;">
                    <span class="class-badge">${sl.class_name || sl.target_class || '-'}</span>
                  </td>
                  <td style="text-align:center; font-weight:600; color:#0369a1;">${sl.room || '-'}</td>
                  <td>${sl.proctor_name || '-'}</td>
                </tr>
              `
              )
              .join('');

            return `
              <div class="session-card">
                <div class="session-banner">
                  <div class="session-left">
                    <span class="session-pill">SESI ${grp.session}</span>
                    <span class="session-time">Pukul ${grp.start_time} – ${grp.end_time} WIB</span>
                  </div>
                  <div class="session-right">${grp.items.length} Ruang / Kelas</div>
                </div>
                <table class="session-table">
                  <thead>
                    <tr>
                      <th style="width:42px;">No</th>
                      <th>Mata Pelajaran</th>
                      <th style="width:105px;">Kelas</th>
                      <th style="width:115px;">Ruang Ujian</th>
                      <th style="width:230px;">Pengawas Ruang</th>
                    </tr>
                  </thead>
                  <tbody>${subRows}</tbody>
                </table>
              </div>
            `;
          })
          .join('');

        return `
          <div class="day-container">
            <div class="day-header">
              <span>📅 ${formatIndoDate(sch.exam_date)}</span>
              <span class="day-meta">${groupedSessions.length} Sesi Pelaksanaan</span>
            </div>
            <div class="sessions-wrapper">
              ${sessionsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Jadwal Pelaksanaan Ujian & Pengawas</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: Arial, Helvetica, sans-serif;
            padding: 24px;
            color: #1e293b;
            background: #ffffff;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          ${sharedKopStyles}
          .day-container {
            margin-bottom: 24px;
            border: 1.5px solid #cbd5e1;
            border-radius: 10px;
            overflow: hidden;
            background: #f8fafc;
            page-break-inside: avoid;
          }
          .day-header {
            background: #0f172a;
            color: #ffffff;
            padding: 10px 14px;
            font-weight: bold;
            font-size: 13px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 3px solid #0ea5e9;
          }
          .day-meta {
            font-size: 11px;
            font-weight: normal;
            background: rgba(255, 255, 255, 0.14);
            padding: 3px 10px;
            border-radius: 999px;
          }
          .sessions-wrapper {
            padding: 12px;
          }
          .session-card {
            background: #ffffff;
            border: 1px solid #bae6fd;
            border-left: 4px solid #0284c7;
            border-radius: 8px;
            margin-bottom: 12px;
            overflow: hidden;
            page-break-inside: avoid;
          }
          .session-card:last-child {
            margin-bottom: 0;
          }
          .session-banner {
            background: #e0f2fe;
            padding: 7px 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #bae6fd;
          }
          .session-left {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .session-pill {
            background: #0284c7;
            color: #ffffff;
            font-weight: bold;
            font-size: 11px;
            padding: 3px 10px;
            border-radius: 5px;
            letter-spacing: 0.5px;
          }
          .session-time {
            font-weight: bold;
            font-size: 12px;
            color: #0c4a6e;
          }
          .session-right {
            font-size: 11px;
            color: #0369a1;
            font-weight: bold;
          }
          table.session-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11.5px;
          }
          table.session-table th,
          table.session-table td {
            border-bottom: 1px solid #e2e8f0;
            border-right: 1px solid #e2e8f0;
            padding: 6px 9px;
          }
          table.session-table th:last-child,
          table.session-table td:last-child {
            border-right: none;
          }
          table.session-table tr:last-child td {
            border-bottom: none;
          }
          table.session-table th {
            background: #f8fafc;
            color: #475569;
            font-size: 10.5px;
            text-transform: uppercase;
            text-align: center;
          }
          table.session-table tbody tr:nth-child(even) {
            background: #fcfdfe;
          }
          .class-badge {
            display: inline-block;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            color: #0f172a;
            font-weight: bold;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 11px;
          }
          .footer {
            display: flex;
            justify-content: flex-end;
            font-size: 12px;
            margin-top: 22px;
            page-break-inside: avoid;
          }
          .sign {
            text-align: center;
            width: 220px;
          }
          @media print {
            body { padding: 0; }
            @page { margin: 12mm; }
          }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml('Jadwal Pelaksanaan Ujian Online & Daftar Pengawas Ruang')}
        ${blocksHtml}
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // ==================== TOKEN & PAKET SOAL (WAJIB PILIH TANGGAL ATAU KELAS) ====================
  const getExamScheduleMatch = (ex) => {
    const subjLower = String(ex.subject || '').trim().toLowerCase();
    const clsUpper = String(ex.target_class || '').trim().toUpperCase();

    for (const sch of schedules) {
      const slot = (sch.slots || []).find((sl) => {
        const sSubj = String(sl.subject || '').trim().toLowerCase();
        const sCls = String(sl.class_name || sl.target_class || '').trim().toUpperCase();
        return sSubj === subjLower && (!sCls || sCls === clsUpper);
      });
      if (slot) {
        return {
          exam_date: sch.exam_date,
          session: slot.session || 1,
          start_time: slot.start_time || '-',
          end_time: slot.end_time || '-',
          room: slot.room || '-',
          proctor_name: slot.proctor_name || '-',
        };
      }
    }
    return null;
  };

  const enrichedExams = exams.map((ex) => ({
    ...ex,
    scheduleMatch: getExamScheduleMatch(ex),
  }));

  const availableTokenDates = [
    ...new Set(schedules.map((s) => s.exam_date).filter(Boolean)),
  ].sort();

  const availableTokenClasses = [
    ...new Set(exams.map((e) => e.target_class).filter(Boolean)),
  ].sort();

  const availableTokenSessions = [
    ...new Set(
      schedules
        .filter((s) => !tokenDateFilter || tokenDateFilter === 'ALL' || s.exam_date === tokenDateFilter)
        .flatMap((s) =>
          (s.slots || []).map(
            (sl, i) => `Sesi ${sl.session || i + 1} (${sl.start_time || '-'} - ${sl.end_time || '-'})`
          )
        )
    ),
  ];

  const isTokenFilterSelected = Boolean(tokenDateFilter || tokenClassFilter);

  const filteredTokenExams = isTokenFilterSelected
    ? enrichedExams.filter((ex) => {
        if (tokenClassFilter && tokenClassFilter !== 'ALL' && ex.target_class !== tokenClassFilter) {
          return false;
        }
        if (tokenDateFilter && tokenDateFilter !== 'ALL') {
          if (tokenDateFilter === 'UNSCHEDULED') {
            if (ex.scheduleMatch) return false;
          } else if (ex.scheduleMatch?.exam_date !== tokenDateFilter) {
            return false;
          }
        }
        if (tokenSessionFilter !== 'ALL') {
          const slotLabel = ex.scheduleMatch
            ? `Sesi ${ex.scheduleMatch.session} (${ex.scheduleMatch.start_time} - ${ex.scheduleMatch.end_time})`
            : '';
          if (slotLabel !== tokenSessionFilter) return false;
        }
        return true;
      })
    : [];

  const handlePrintTokenListPDF = () => {
    if (!isTokenFilterSelected) {
      showToast('Silakan pilih tanggal diujikan atau kelas terlebih dahulu sebelum mencetak PDF.', 'error');
      return;
    }
    if (filteredTokenExams.length === 0) {
      showToast('Tidak ada daftar paket soal / token pada filter saat ini untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const rowsHtml = filteredTokenExams
      .map((ex, idx) => {
        const teacher = users.find((u) => u.id === ex.teacher_id);
        const timeText = ex.scheduleMatch
          ? `${formatIndoDate(ex.scheduleMatch.exam_date)}<br/><small>Sesi ${ex.scheduleMatch.session} (${ex.scheduleMatch.start_time} - ${ex.scheduleMatch.end_time})</small>`
          : '<em>Belum dijadwalkan</em>';

        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${ex.subject}</strong></td>
            <td>${ex.title}</td>
            <td style="text-align:center;">${ex.target_class}</td>
            <td>${teacher?.name || '-'}</td>
            <td>${timeText}</td>
            <td style="text-align:center;">${ex.duration_minutes} mnt / ${ex.questions?.length || 0} soal</td>
            <td style="text-align:center; font-family:monospace; font-size:14px; font-weight:bold; letter-spacing:1.5px; background:#fef3c7;">
              ${ex.token}
            </td>
          </tr>
        `;
      })
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Daftar Token & Paket Soal Ujian</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          ${sharedKopStyles}
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
          @media print { @page { margin: 12mm; } }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml('Daftar Token & Paket Soal Ujian Online (Pegangan Panitia & Pengawas)')}
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Mata Pelajaran</th>
              <th>Judul Paket Ujian</th>
              <th>Kelas</th>
              <th>Guru Pembuat</th>
              <th>Waktu Diujikan</th>
              <th>Durasi & Soal</th>
              <th>Token Ujian</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleDeleteExam = async (ex) => {
    if (!window.confirm(`Hapus paket soal "${ex.title}" beserta seluruh nilai terkait?`)) return;
    setDeletingExamId(ex.id);
    try {
      await supabase.from('submissions').delete().eq('exam_id', ex.id);
      const { error } = await supabase.from('exams').delete().eq('id', ex.id);
      if (error) {
        showToast(`Gagal menghapus paket ujian: ${error.message}`, 'error');
      } else {
        showToast('Paket ujian berhasil dihapus.');
        await refreshData();
      }
    } finally {
      setDeletingExamId(null);
    }
  };

  // ==================== LIHAT NILAI SELURUH MAPEL (WAJIB PILIH KELAS) ====================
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

  const exportAllGradesToExcel = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mengunduh rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih.', 'error');
      return;
    }

    const sortedList = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => String(u.id) === String(a.student_id));
      const stuB = users.find((u) => String(u.id) === String(b.student_id));
      const clsCompare = (stuA?.class_name || '').localeCompare(stuB?.class_name || '');
      if (clsCompare !== 0) return clsCompare;
      return (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rows = sortedList.map((sub, idx) => {
      const stu = users.find((u) => String(u.id) === String(sub.student_id));
      const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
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
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai_Admin');
    XLSX.writeFile(wb, `Rekap_Nilai_${gradeClassFilter}_${gradeSubjectFilter}.xlsx`);
    showToast(`Berhasil mengunduh ${rows.length} baris rekap nilai!`);
  };

  const handlePrintRecapPDF = () => {
    if (!isGradeClassSelected) {
      showToast('Silakan pilih kelas terlebih dahulu sebelum mencetak PDF rekap nilai.', 'error');
      return;
    }
    if (filteredGradeSubmissions.length === 0) {
      showToast('Tidak ada data nilai pada filter yang dipilih untuk dicetak.', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=950,height=700');
    if (!printWindow) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak PDF.', 'error');
      return;
    }

    const sorted = [...filteredGradeSubmissions].sort((a, b) => {
      const stuA = users.find((u) => String(u.id) === String(a.student_id));
      const stuB = users.find((u) => String(u.id) === String(b.student_id));
      return (stuA?.class_name || '').localeCompare(stuB?.class_name || '') || (stuA?.name || '').localeCompare(stuB?.name || '');
    });

    const rowsHtml = sorted
      .map((sub, idx) => {
        const stu = users.find((u) => String(u.id) === String(sub.student_id));
        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${stu?.exam_number || stu?.username || '-'}</td>
            <td>${stu?.name || '-'}</td>
            <td style="text-align:center;">${stu?.class_name || '-'}</td>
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
        <title>Rekap Nilai Seluruh Mapel - Admin</title>
        <style>
          body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1e293b; }
          ${sharedKopStyles}
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }
          th, td { border: 1px solid #94a3b8; padding: 6px 8px; }
          th { background: #f1f5f9; text-align: center; }
          .footer { display: flex; justify-content: flex-end; font-size: 12px; margin-top: 20px; }
          .sign { text-align: center; width: 220px; }
          @media print { @page { margin: 12mm; } }
        </style>
      </head>
      <body>
        ${buildPdfHeaderHtml(`Rekapitulasi Nilai Ujian Online (Kelas: ${gradeClassFilter} | Mapel: ${gradeSubjectFilter})`)}
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>No. Peserta</th>
              <th>Nama Siswa</th>
              <th>Kelas</th>
              <th>Mata Pelajaran</th>
              <th>Judul Ujian</th>
              <th>Auto</th>
              <th>Esai</th>
              <th>Nilai</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">
          <div class="sign">
            <p>Panitia Ujian Madrasah,</p>
            <br/><br/><br/>
            <p><strong><u>Administrator Ujian</u></strong></p>
          </div>
        </div>
        ${autoPrintScript}
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      {/* 4 KARTU RINGKASAN STATISTIK ADMIN */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Total Akun Terdaftar</p>
            <p className="text-xl font-extrabold text-slate-800">{adminStats.totalStudents} Siswa</p>
            <p className="text-[11px] text-slate-400">{adminStats.totalStaff} Guru / Kepsek / Admin</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Paket Soal & Jadwal</p>
            <p className="text-xl font-extrabold text-slate-800">{adminStats.totalExams} Paket Soal</p>
            <p className="text-[11px] text-slate-400">{adminStats.totalSchedules} Hari Ujian Terjadwal</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Pelanggaran & Ulang</p>
            <p className="text-xl font-extrabold text-rose-600">{adminStats.terminatedCount} Dihentikan</p>
            <p className="text-[11px] text-slate-400">{adminStats.retakeAllowedCount} Izin Ulang Aktif</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase">Nilai Masuk & Rata-Rata</p>
            <p className="text-xl font-extrabold text-emerald-700">{adminStats.totalSubmissions} Lembar</p>
            <p className="text-[11px] text-slate-400">Rata-rata global: {adminStats.avgScore}</p>
          </div>
        </div>
      </div>

      {/* KARTU PENGATURAN PIN PENGAWAS APLIKASI ANDROID (DINAMIS) */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-5 rounded-2xl border border-indigo-800/60 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-sm sm:text-base text-white">
                PIN Pengawas Aplikasi Ujian Android (UjianGuard)
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                Sinkron Otomatis ke APK
              </span>
            </div>
            <p className="text-xs text-indigo-200 mt-0.5">
              Digunakan pengawas ruang untuk melepas kunci layar / keluar dari aplikasi ujian pada HP siswa. PIN aktif saat ini:{' '}
              <strong className="font-mono text-amber-300 tracking-widest text-sm">{proctorPin}</strong>
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProctorPin} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={8}
            required
            placeholder="4-8 digit angka"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            className="w-36 sm:w-40 px-3.5 py-2.5 rounded-xl bg-white/10 border border-indigo-400/40 text-white placeholder-indigo-300/60 font-mono font-extrabold text-sm tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={savingPin}
            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-amber-600 text-slate-950 font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-sm transition"
          >
            {savingPin ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{savingPin ? 'Menyimpan...' : 'Simpan PIN'}</span>
          </button>
        </form>
      </div>

      {/* NAVIGASI TAB (LIVE MONITORING & IZIN ULANG DIGABUNG) */}
      <div className="flex overflow-x-auto gap-2 pb-1">
        <TabButton active={tab === 'users'} onClick={() => setTab('users')} icon={<Users className="w-4 h-4" />} label={`Kelola Akun (${users.length})`} />
        <TabButton active={tab === 'schedules'} onClick={() => setTab('schedules')} icon={<Calendar className="w-4 h-4" />} label="Jadwal Ujian" />
        <TabButton active={tab === 'tokens'} onClick={() => setTab('tokens')} icon={<KeyRound className="w-4 h-4" />} label={`Token & Paket Soal (${exams.length})`} />
        <TabButton active={tab === 'live'} onClick={() => setTab('live')} icon={<Activity className="w-4 h-4" />} label="Live Monitoring & Izin Ulang" />
        <TabButton active={tab === 'grades'} onClick={() => setTab('grades')} icon={<Award className="w-4 h-4" />} label={`Lihat Nilai (${submissions.length})`} />
        <TabButton active={tab === 'berita_acara'} onClick={() => setTab('berita_acara')} icon={<FileText className="w-4 h-4" />} label="Berita Acara & Absensi" />
      </div>

      {/* TAB 1: KELOLA AKUN (WAJIB PILIH ROLE / KELAS TERLEBIH DAHULU) */}
      {tab === 'users' && (
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 flex items-center gap-2 text-base">
                <UserPlus className="w-5 h-5 text-indigo-600" />
                <span>{editingUserId ? 'Edit Data Akun Pengguna' : 'Tambah Akun Pengguna Baru'}</span>
              </h2>
              {editingUserId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingUserId(null);
                    setForm({ name: '', username: '', password: '', role: 'siswa', class_name: '', exam_number: '' });
                  }}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <form onSubmit={handleSaveUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                required
                placeholder="Nama Lengkap"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Username / NISN"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold"
              >
                <option value="siswa">Siswa</option>
                <option value="guru">Guru</option>
                <option value="kepsek">Kepala Sekolah</option>
                <option value="admin">Admin</option>
              </select>

              {form.role === 'siswa' ? (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Kelas (cth: VII-A)"
                    value={form.class_name}
                    onChange={(e) => setForm({ ...form, class_name: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase"
                  />
                  <input
                    type="text"
                    placeholder="No. Peserta Ujian"
                    value={form.exam_number}
                    onChange={(e) => setForm({ ...form, exam_number: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </>
              ) : (
                <div className="lg:col-span-2 flex items-center text-xs text-slate-400 px-2">
                  *Kelas & No. Peserta khusus akun Siswa
                </div>
              )}

              <button
                type="submit"
                disabled={submittingUser}
                className="sm:col-span-2 lg:col-span-6 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition inline-flex items-center justify-center gap-2"
              >
                {submittingUser && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>
                  {submittingUser
                    ? 'Menyimpan Data Akun...'
                    : editingUserId
                    ? 'Simpan Perubahan Akun'
                    : 'Simpan Akun Baru'}
                </span>
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Import Massal Akun via Excel (.xlsx)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Kolom template: <b>no_peserta_ujian</b>, <b>nama</b>, <b>username</b>, <b>password</b>, <b>role</b> (siswa/guru/kepsek/admin), dan <b>kelas</b>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={downloadExcelTemplate}
                  className="px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template Excel</span>
                </button>
                <label
                  className={`px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 transition ${
                    uploadingExcel
                      ? 'bg-emerald-400 cursor-wait'
                      : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                  }`}
                >
                  {uploadingExcel ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingExcel ? 'Mengupload & Memproses...' : 'Upload File Excel'}</span>
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    disabled={uploadingExcel}
                    onChange={handleExcelUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-600" />
                  <span>Upload Massal Pas Foto Siswa / Guru</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Beri nama file foto sesuai <b>username</b> atau <b>no_peserta_ujian</b> (misal: <code>0091234561.jpg</code>), lalu pilih banyak file sekaligus.
                </p>
              </div>
              <div>
                <label
                  className={`px-4 py-2 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    uploadingPhotos
                      ? 'bg-indigo-400 cursor-wait'
                      : 'bg-indigo-600 hover:bg-indigo-700 cursor-pointer'
                  }`}
                >
                  {uploadingPhotos ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingPhotos ? 'Mengompresi & Mengupload Foto...' : 'Pilih Banyak File Foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploadingPhotos}
                    onChange={handleBulkPhotoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Filter Wajib Pilih Role / Kelas Terlebih Dahulu */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setClassFilter('ALL');
                    setSelectedUserIds([]);
                  }}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold outline-none transition ${
                    !isUserFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Role Akun Terlebih Dahulu --</option>
                  <option value="siswa">Siswa ({users.filter((u) => u.role === 'siswa').length})</option>
                  <option value="guru">Guru ({users.filter((u) => u.role === 'guru').length})</option>
                  <option value="kepsek">Kepala Sekolah ({users.filter((u) => u.role === 'kepsek').length})</option>
                  <option value="admin">Admin ({users.filter((u) => u.role === 'admin').length})</option>
                  <option value="ALL">Tampilkan Semua Role ({users.length})</option>
                </select>

                {isUserFilterSelected && roleFilter === 'siswa' && (
                  <select
                    value={classFilter}
                    onChange={(e) => {
                      setClassFilter(e.target.value);
                      setSelectedUserIds([]);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white"
                  >
                    <option value="ALL">Semua Kelas Siswa</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        Kelas {cls}
                      </option>
                    ))}
                  </select>
                )}

                {isUserFilterSelected && (
                  <input
                    type="text"
                    value={searchUser}
                    onChange={(e) => setSearchUser(e.target.value)}
                    placeholder="Cari nama / NISN / no. peserta..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-52"
                  />
                )}
              </div>

              {isUserFilterSelected && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedUserIds.length > 0 && (
                    <button
                      type="button"
                      disabled={bulkDeletingUsers}
                      onClick={handleBulkDeleteUsers}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                    >
                      {bulkDeletingUsers ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                      <span>
                        {bulkDeletingUsers
                          ? 'Menghapus Terpilih...'
                          : `Hapus Terpilih (${selectedUserIds.length})`}
                      </span>
                    </button>
                  )}

                  {filteredUsers.some((u) => u.role === 'siswa') && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetStudents = filteredUsers.filter((u) => u.role === 'siswa');
                        if (targetStudents.length === 0) {
                          showToast('Tidak ada akun siswa pada filter saat ini untuk dicetak kartunya.', 'error');
                          return;
                        }
                        setExamCardModal({
                          students: targetStudents,
                          title: classFilter !== 'ALL' ? `Kelas ${classFilter}` : 'Semua Kelas Terfilter',
                        });
                      }}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Cetak Kartu Ujian ({filteredUsers.filter((u) => u.role === 'siswa').length} Siswa)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {!isUserFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Users className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Role Akun Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Role Akun Terlebih Dahulu --"</strong> di atas (misal: <b>Siswa</b> lalu pilih kelas, atau <b>Guru</b>) untuk memuat daftar akun.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3 w-10 text-center">
                        <label className="inline-flex items-center justify-center cursor-pointer relative">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            onChange={toggleSelectAllUsers}
                            title="Pilih Semua Akun di Halaman Ini"
                            className="peer appearance-none w-[18px] h-[18px] rounded-[6px] border-[1.5px] border-slate-400 bg-white checked:bg-indigo-600 checked:border-indigo-600 hover:border-indigo-500 transition-all cursor-pointer"
                          />
                          <svg
                            className="w-3 h-3 text-white pointer-events-none hidden peer-checked:block absolute"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="3.5 8.5 6.5 11.5 12.5 4.5" />
                          </svg>
                        </label>
                      </th>
                      <th className="px-4 py-3">Nama & No. Peserta</th>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Password</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const isChecked = selectedUserIds.includes(u.id);
                      const isSelf = currentUser?.id === u.id;
                      return (
                        <tr key={u.id} className={isChecked ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                          <td className="px-4 py-3 text-center">
                            <label className="inline-flex items-center justify-center cursor-pointer relative">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectSingleUser(u.id)}
                                className="peer appearance-none w-[18px] h-[18px] rounded-[6px] border-[1.5px] border-slate-300 bg-white checked:bg-indigo-600 checked:border-indigo-600 hover:border-indigo-400 transition-all cursor-pointer"
                              />
                              <svg
                                className="w-3 h-3 text-white pointer-events-none hidden peer-checked:block absolute"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="3.5 8.5 6.5 11.5 12.5 4.5" />
                              </svg>
                            </label>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {u.photo_url ? (
                                <img src={u.photo_url} alt={u.name} className="w-8 h-8 rounded-full object-cover border" />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                                  {u.name?.charAt(0)}
                                </div>
                              )}
                              <div>
                                <p className="font-bold text-slate-800">{u.name}</p>
                                {u.role === 'siswa' && (
                                  <p className="text-[11px] font-mono text-indigo-600">
                                    No. Peserta: {u.exam_number || '-'}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{u.username}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">{u.password}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                                u.role === 'admin'
                                  ? 'bg-rose-100 text-rose-700'
                                  : u.role === 'kepsek'
                                  ? 'bg-purple-100 text-purple-700'
                                  : u.role === 'guru'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-indigo-100 text-indigo-700'
                              }`}
                            >
                              {u.role === 'kepsek' ? 'Kepala Sekolah' : u.role}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs font-bold">{u.class_name || '-'}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              {!isSelf && onImpersonateUser && (
                                <button
                                  type="button"
                                  onClick={() => onImpersonateUser(u)}
                                  title={`Masuk sebagai ${u.name}`}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Masuk</span>
                                </button>
                              )}
                              {u.role === 'siswa' && (
                                <button
                                  type="button"
                                  onClick={() => setExamCardModal({ students: [u], title: u.name })}
                                  title="Cetak Kartu Ujian Siswa Ini"
                                  className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-lg"
                                >
                                  <CreditCard className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleEditUserClick(u)}
                                title="Edit Akun"
                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingUserId === u.id}
                                onClick={() => handleDeleteUser(u.id, u.name)}
                                title="Hapus Akun"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-50"
                              >
                                {deletingUserId === u.id ? (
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
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan="7" className="text-center py-8 text-slate-400">
                          Tidak ada akun yang cocok dengan filter.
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

      {/* TAB 2: JADWAL UJIAN */}
      {tab === 'schedules' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-50/70 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    Pengaturan Master Kelas, Ruang Ujian & Jam Sesi Default
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Saat ini terdaftar <b>{masterClassRooms.length} Kelas</b> & <b>{masterSessionTemplates.length} Sesi Default</b> yang otomatis terisi saat membuat jadwal baru.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMasterConfig((v) => !v)}
                className="px-3.5 py-1.5 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-600 hover:text-white text-indigo-700 text-xs font-bold transition"
              >
                {showMasterConfig ? 'Tutup Pengaturan Master ▲' : 'Atur Master Kelas & Jam Default ▼'}
              </button>
            </div>

            {showMasterConfig && (
              <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6 bg-slate-50/50">
                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                      1. Master Kelas & Ruang Ujian
                    </h4>
                    <button
                      type="button"
                      onClick={handleSyncClassesFromStudents}
                      className="text-[11px] font-bold text-indigo-600 hover:underline inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Tarik dari Akun Siswa</span>
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Nama Kelas (cth: VII-A)"
                      value={newMasterClass}
                      onChange={(e) => setNewMasterClass(e.target.value)}
                      className="w-1/2 px-3 py-1.5 rounded-lg border border-slate-300 text-xs uppercase"
                    />
                    <input
                      type="text"
                      placeholder="Ruang Ujian (cth: Ruang 01)"
                      value={newMasterRoom}
                      onChange={(e) => setNewMasterRoom(e.target.value)}
                      className="w-1/2 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddMasterClassRoom}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {masterClassRooms.map((cr, idx) => (
                      <div key={idx} className="px-3 py-2 flex items-center gap-2 bg-white">
                        <input
                          type="text"
                          value={cr.class_name}
                          onChange={(e) => handleUpdateMasterClassRoom(idx, 'class_name', e.target.value)}
                          className="w-28 px-2 py-1 rounded border border-slate-200 text-xs font-bold uppercase"
                        />
                        <span className="text-slate-400 text-xs">→</span>
                        <input
                          type="text"
                          value={cr.room}
                          placeholder="Nama Ruang"
                          onChange={(e) => handleUpdateMasterClassRoom(idx, 'room', e.target.value)}
                          className="flex-1 px-2 py-1 rounded border border-slate-200 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteMasterClassRoom(idx)}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          title="Hapus Kelas dari Master"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {masterClassRooms.length === 0 && (
                      <p className="text-center py-4 text-xs text-slate-400">
                        Belum ada daftar kelas. Tambahkan kelas di atas atau klik "Tarik dari Akun Siswa".
                      </p>
                    )}
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                      2. Default Jumlah Sesi & Jam Ujian
                    </h4>
                    <select
                      value={masterSessionTemplates.length}
                      onChange={(e) => handleMasterSessionCountChange(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} Sesi Default
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    {masterSessionTemplates.map((tpl, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-extrabold text-indigo-700">Sesi {idx + 1}</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="time"
                            value={tpl.start_time}
                            onChange={(e) => handleUpdateMasterSessionTime(idx, 'start_time', e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                          />
                          <span className="text-xs text-slate-500">s/d</span>
                          <input
                            type="time"
                            value={tpl.end_time}
                            onChange={(e) => handleUpdateMasterSessionTime(idx, 'end_time', e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    *Perubahan pada Master otomatis disimpan dan langsung diterapkan pada form pembuatan jadwal baru di bawah.
                  </p>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveSchedule} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-800 text-base">
                  {editingScheduleId ? 'Edit Jadwal Pelaksanaan Ujian' : 'Tambah Jadwal Pelaksanaan Ujian'}
                </h2>
                {editingScheduleId && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                    Mode Edit
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!editingScheduleId && (
                  <button
                    type="button"
                    onClick={() => setSessionGroups(buildGroupsFromMaster())}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                    title="Muat ulang seluruh kelas & jam dari pengaturan Master"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reset ke Template Master</span>
                  </button>
                )}
                {editingScheduleId && (
                  <button
                    type="button"
                    onClick={resetScheduleForm}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl"
                  >
                    Batal Edit
                  </button>
                )}
                {schedules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePrintSchedulesPDF(schedules)}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF Semua Jadwal</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Ujian</label>
                <input
                  type="date"
                  required
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Jumlah Sesi Utama Hari Ini</label>
                <select
                  value={sessionGroups.length}
                  onChange={(e) => handleSessionsCountChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} Sesi
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <datalist id="master-classes-datalist">
              {masterClassRooms.map((cr) => (
                <option key={cr.class_name} value={cr.class_name} />
              ))}
            </datalist>

            <div className="space-y-4">
              {sessionGroups.map((grp, sIdx) => (
                <div key={sIdx} className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-extrabold text-xs">
                        Sesi {sIdx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          required
                          value={grp.start_time}
                          onChange={(e) => updateSessionHeader(sIdx, 'start_time', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                        />
                        <span className="text-xs font-bold text-slate-500">s/d</span>
                        <input
                          type="time"
                          required
                          value={grp.end_time}
                          onChange={(e) => updateSessionHeader(sIdx, 'end_time', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                        />
                      </div>
                      <span className="text-[11px] text-slate-500">
                        ({grp.items.length} kelas aktif di sesi ini)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {grp.items.length > 1 && grp.items[0]?.subject?.trim() && (
                        <button
                          type="button"
                          onClick={() => applySubjectToAllInSession(sIdx)}
                          className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition"
                          title="Salin mata pelajaran dari baris #1 ke seluruh kelas di sesi ini"
                        >
                          Samakan Mapel "{grp.items[0].subject}"
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => addSubItem(sIdx, true)}
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition"
                      >
                        + Tambah Sub-Sesi
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {grp.items.map((item, itemIdx) => (
                      <div
                        key={itemIdx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200"
                      >
                        <div className="sm:col-span-1 text-[11px] font-bold text-slate-400 text-center">
                          #{sIdx + 1}.{itemIdx + 1}
                        </div>

                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            required
                            list="master-classes-datalist"
                            placeholder="Kelas"
                            value={item.class_name}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'class_name', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold uppercase bg-indigo-50/40"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            placeholder="Ruang Ujian"
                            value={item.room}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'room', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-indigo-700"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <input
                            type="text"
                            required
                            placeholder="Mata Pelajaran"
                            value={item.subject}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'subject', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <select
                            value={item.proctor_name}
                            onChange={(e) => updateSubItem(sIdx, itemIdx, 'proctor_name', e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            <option value="">-- Pilih Pengawas --</option>
                            {users
                              .filter((u) => u.role === 'guru')
                              .map((g) => (
                                <option key={g.id} value={g.name}>
                                  {g.name}
                                </option>
                              ))}
                          </select>
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {grp.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeSubItem(sIdx, itemIdx)}
                              title="Hapus Kelas Ini dari Sesi"
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingSchedule}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2"
              >
                {savingSchedule && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>
                  {savingSchedule
                    ? 'Menyimpan Jadwal...'
                    : editingScheduleId
                    ? 'Simpan Perubahan Jadwal'
                    : 'Simpan Jadwal Ujian'}
                </span>
              </button>
              {editingScheduleId && (
                <button
                  type="button"
                  onClick={resetScheduleForm}
                  className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* Filter Wajib Pilih Tanggal Terlebih Dahulu untuk Daftar Jadwal Tersimpan */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-800 text-sm">Daftar Jadwal Pelaksanaan Ujian Tersimpan</h3>
              <p className="text-xs text-slate-500">
                Pilih tanggal pelaksanaan ujian untuk melihat, mengedit, atau mencetak jadwal sesi pada tanggal tersebut.
              </p>
            </div>
            <div className="sm:w-80">
              <select
                value={scheduleViewDateFilter}
                onChange={(e) => setScheduleViewDateFilter(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold outline-none transition ${
                  !isScheduleDateFilterSelected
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
          </div>

          {!isScheduleDateFilterSelected ? (
            <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                Silakan Pilih Tanggal Ujian Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Tanggal Ujian Terlebih Dahulu --"</strong> di atas untuk menampilkan detail sesi, ruang, dan pengawas ujian pada hari tersebut.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedSchedules.map((sch) => {
                const sessionMap = new Map();
                (sch.slots || []).forEach((sl, idx) => {
                  const sessNum = Number(sl.session) || idx + 1;
                  const key = `${sessNum}_${sl.start_time || ''}_${sl.end_time || ''}`;
                  if (!sessionMap.has(key)) {
                    sessionMap.set(key, {
                      session: sessNum,
                      start_time: sl.start_time || '-',
                      end_time: sl.end_time || '-',
                      items: [],
                    });
                  }
                  sessionMap.get(key).items.push(sl);
                });
                const groupedSessions = Array.from(sessionMap.values()).sort((a, b) => a.session - b.session);

                return (
                  <div
                    key={sch.id}
                    className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
                      editingScheduleId === sch.id ? 'border-amber-400 ring-2 ring-amber-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="bg-slate-800 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-sm">{formatIndoDate(sch.exam_date)}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold">
                          {groupedSessions.length} Sesi
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditScheduleClick(sch)}
                          className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintSchedulesPDF([sch])}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Cetak PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingScheduleId === sch.id}
                          onClick={() => handleDeleteSchedule(sch.id)}
                          className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {deletingScheduleId === sch.id ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>{deletingScheduleId === sch.id ? 'Menghapus...' : 'Hapus'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-4 space-y-3 bg-slate-50/60">
                      {groupedSessions.map((grp) => (
                        <div
                          key={grp.session}
                          className="bg-white rounded-xl border border-indigo-200 overflow-hidden shadow-xs"
                        >
                          <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-100 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-md bg-indigo-600 text-white font-extrabold text-[11px]">
                                Sesi {grp.session}
                              </span>
                              <span className="text-xs font-bold text-indigo-950">
                                Pukul {grp.start_time} – {grp.end_time} WIB
                              </span>
                            </div>
                            <span className="text-[11px] font-semibold text-indigo-700">
                              {grp.items.length} Kelas / Ruang
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50/80 text-slate-500 uppercase border-b border-slate-100">
                                <tr>
                                  <th className="px-4 py-2 w-12 text-center">No</th>
                                  <th className="px-4 py-2">Mata Pelajaran</th>
                                  <th className="px-4 py-2">Kelas</th>
                                  <th className="px-4 py-2">Ruang</th>
                                  <th className="px-4 py-2">Pengawas</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {grp.items.map((sl, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50">
                                    <td className="px-4 py-2 text-center text-slate-400 font-bold">{idx + 1}</td>
                                    <td className="px-4 py-2 font-semibold text-slate-800">{sl.subject}</td>
                                    <td className="px-4 py-2 font-bold text-slate-900">{sl.class_name}</td>
                                    <td className="px-4 py-2 font-semibold text-indigo-700">{sl.room || '-'}</td>
                                    <td className="px-4 py-2 text-slate-700">{sl.proctor_name || '-'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {displayedSchedules.length === 0 && (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-400">
                  Belum ada jadwal ujian yang tersimpan pada tanggal yang dipilih.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TOKEN & PAKET SOAL (WAJIB PILIH TANGGAL DIUJIKAN ATAU KELAS TERLEBIH DAHULU) */}
      {tab === 'tokens' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Daftar Paket Soal & Token Ujian</h2>
                <p className="text-xs text-slate-500">
                  Pilih tanggal pelaksanaan ujian atau kelas terlebih dahulu untuk menampilkan daftar paket soal dan token.
                </p>
              </div>
              {isTokenFilterSelected && (
                <button
                  type="button"
                  onClick={handlePrintTokenListPDF}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak PDF Daftar Token ({filteredTokenExams.length})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  1. Pilih Tanggal Diujikan (Wajib)
                </label>
                <select
                  value={tokenDateFilter}
                  onChange={(e) => {
                    setTokenDateFilter(e.target.value);
                    setTokenSessionFilter('ALL');
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Tanggal Diujikan --</option>
                  {availableTokenDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatIndoDate(dt)}
                    </option>
                  ))}
                  <option value="UNSCHEDULED">Belum Masuk Jadwal</option>
                  <option value="ALL">Semua Tanggal ({exams.length})</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  2. Atau Pilih Kelas Tujuan
                </label>
                <select
                  value={tokenClassFilter}
                  onChange={(e) => setTokenClassFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold outline-none transition ${
                    !isTokenFilterSelected
                      ? 'bg-amber-50/80 border-amber-400 ring-2 ring-amber-200 text-slate-800'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  <option value="">-- Pilih Kelas --</option>
                  {availableTokenClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                  <option value="ALL">Semua Kelas</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  3. Filter Sesi / Jam Ujian
                </label>
                <select
                  disabled={!isTokenFilterSelected}
                  value={tokenSessionFilter}
                  onChange={(e) => setTokenSessionFilter(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs font-bold ${
                    !isTokenFilterSelected
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'border-slate-300 text-slate-700 bg-white'
                  }`}
                >
                  {!isTokenFilterSelected ? (
                    <option value="ALL">Pilih tanggal atau kelas dulu...</option>
                  ) : (
                    <>
                      <option value="ALL">Semua Sesi & Waktu</option>
                      {availableTokenSessions.map((sessLabel) => (
                        <option key={sessLabel} value={sessLabel}>
                          {sessLabel}
                        </option>
                      ))}
                    </>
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
                Silakan Pilih Tanggal Diujikan atau Kelas Terlebih Dahulu
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik dropdown <strong>"-- Pilih Tanggal Diujikan --"</strong> atau <strong>"-- Pilih Kelas --"</strong> di atas untuk memuat daftar paket soal beserta token ujiannya.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 w-12 text-center">No</th>
                      <th className="px-4 py-3">Mata Pelajaran & Paket Ujian</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Guru Pembuat</th>
                      <th className="px-4 py-3">Waktu Diujikan</th>
                      <th className="px-4 py-3">Durasi / Soal</th>
                      <th className="px-4 py-3 text-center">Token Ujian</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTokenExams.map((ex, idx) => {
                      const teacher = users.find((u) => u.id === ex.teacher_id);
                      return (
                        <tr key={ex.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-center text-xs font-bold text-slate-500">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <span className="text-[11px] font-bold text-indigo-600 uppercase block">{ex.subject}</span>
                            <span className="font-bold text-slate-800 text-xs sm:text-sm">{ex.title}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg">
                              {ex.target_class}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{teacher?.name || '-'}</td>
                          <td className="px-4 py-3 text-xs">
                            {ex.scheduleMatch ? (
                              <div>
                                <p className="font-bold text-slate-800">{formatIndoDate(ex.scheduleMatch.exam_date)}</p>
                                <p className="text-indigo-600 font-semibold">
                                  Sesi {ex.scheduleMatch.session} ({ex.scheduleMatch.start_time} - {ex.scheduleMatch.end_time})
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">Belum terjadwal</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {ex.duration_minutes} Menit • <b>{ex.questions?.length || 0}</b> Soal
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="px-3 py-1 bg-amber-100 border border-amber-300 text-amber-950 font-mono font-extrabold rounded-lg text-sm tracking-widest">
                              {ex.token}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setCloningExam(ex)}
                                title="Duplikat Paket Ujian"
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white rounded-lg text-xs font-bold inline-flex items-center gap-1"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Duplikat</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingExamId === ex.id}
                                onClick={() => handleDeleteExam(ex)}
                                title="Hapus Paket Ujian"
                                className="p-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-lg disabled:opacity-50"
                              >
                                {deletingExamId === ex.id ? (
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
                    {filteredTokenExams.length === 0 && (
                      <tr>
                        <td colSpan="8" className="text-center py-8 text-slate-400">
                          Tidak ada paket ujian / token pada filter waktu atau kelas yang dipilih.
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

      {/* TAB 4: LIVE MONITORING & IZIN ULANG UJIAN (GABUNGAN) */}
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

      {/* TAB 5: LIHAT NILAI SELURUH MAPEL, GRAFIK ANALISIS & PRINT PDF */}
      {tab === 'grades' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-800 text-sm">Lihat Nilai & Grafik Analisis Ujian</h2>
                <p className="text-xs text-slate-500">
                  Pilih kelas terlebih dahulu untuk menampilkan grafik sebaran nilai, daftar nilai, dan ekspor PDF / Excel.
                </p>
              </div>
             
              {isGradeClassSelected && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={recalculatingGrades || filteredGradeSubmissions.length === 0}
                    onClick={handleRecalculateClassGrades}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
                    title="Hitung ulang nilai lama agar mengikuti skema skala 100 & bobot 60% Objektif + 40% Esai"
                  >
                    <RefreshCw className={`w-4 h-4 ${recalculatingGrades ? 'animate-spin' : ''}`} />
                    <span>
                      {recalculatingGrades ? 'Menghitung Ulang...' : 'Hitung Ulang (60:40)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintRecapPDF}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF Rekap</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportAllGradesToExcel}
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
                      ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-200 text-slate-800'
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
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  2. Filter Mata Pelajaran
                </label>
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
                  value={gradeKkmThreshold}
                  onChange={(e) => setGradeKkmThreshold(Number(e.target.value) || 0)}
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
                Klik dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> pada bagian filter di atas untuk menampilkan grafik analisis & rekap nilai siswa kelas tersebut.
              </p>
            </div>
          ) : (
            <>
              <GradeAnalyticsPanel
                filteredSubmissions={filteredGradeSubmissions}
                allSubmissions={submissions}
                users={users}
                exams={exams}
                selectedClass={gradeClassFilter}
                selectedSubject={gradeSubjectFilter}
                kkm={gradeKkmThreshold}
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
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredGradeSubmissions.map((sub) => {
                        const stu = users.find((u) => String(u.id) === String(sub.student_id));
                        const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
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
                          </tr>
                        );
                      })}
                      {filteredGradeSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="6" className="text-center py-8 text-slate-400">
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

      {/* TAB 6: BERITA ACARA */}
      {tab === 'berita_acara' && (
        <BeritaAcaraAttendancePanel
          exams={exams}
          users={users}
          submissions={submissions}
          schedules={schedules}
          defaultProctorName="Panitia Ujian"
          showToast={showToast}
        />
      )}

      {/* MODAL CETAK KARTU UJIAN */}
      {examCardModal && (
        <ExamCardModal
          students={examCardModal.students}
          title={examCardModal.title}
          onClose={() => setExamCardModal(null)}
        />
      )}

      {/* MODAL DUPLIKAT PAKET SOAL */}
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
