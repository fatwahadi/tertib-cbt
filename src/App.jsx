import React, { useState, useEffect, useCallback } from 'react';
import {
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Eye,
  ArrowLeftCircle,
  ShieldAlert,
  Download,
  Smartphone,
  Laptop,
  FileCode2,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import LoginPage from './components/auth/LoginPage';
import AdminDashboard from './components/admin/AdminDashboard';
import TeacherDashboard from './components/teacher/TeacherDashboard';
import StudentDashboard from './components/student/StudentDashboard';
import StudentExamRoom from './components/student/StudentExamRoom';
import PrincipalDashboard from './components/kepsek/PrincipalDashboard';
import Footer from './components/common/Footer';

// Link permanen APK resmi MTs Subanul Yaum di GitHub Releases
const OFFICIAL_APK_DOWNLOAD_URL =
  'https://github.com/fatwahadi/ujian-juara/releases/latest/download/CBT-MTs-SubanulYaum.apk';

// Link resmi Safe Exam Browser (SEB) & file konfigurasi sekolah di folder /public
const OFFICIAL_SEB_INSTALLER_URL = 'https://safeexambrowser.org/download_en.html';
const OFFICIAL_SEB_CONFIG_URL = '/CBT-MTs-SubanulYaum.seb';

// Deteksi apakah dibuka melalui Aplikasi Native Android UjianGuard ATAU Safe Exam Browser (SEB) Laptop
function checkIsOfficialApp() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator?.userAgent || '';
  const hasBridge = typeof window.UjianGuardBridge !== 'undefined';
  const isAndroidGuard = ua.includes('UjianGuard-MTs-SubanulYaum') || hasBridge;
  const isSafeExamBrowser = ua.includes('SEB');
  return isAndroidGuard || isSafeExamBrowser;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [impersonatorAdmin, setImpersonatorAdmin] = useState(null);
  const [loading, setLoading] = useState(false);
  const [startingExamId, setStartingExamId] = useState(null);
  const [toast, setToast] = useState(null);
  const [proctorPin, setProctorPin] = useState('202601');

  const [users, setUsers] = useState([]);
  const [exams, setExams] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [activeExam, setActiveExam] = useState(null);

  const isOfficialApp = checkIsOfficialApp();

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const savedAdmin = sessionStorage.getItem('ujianguard_impersonator_admin');
    const savedTarget = sessionStorage.getItem('ujianguard_impersonated_user');
    if (savedAdmin && savedTarget) {
      try {
        setImpersonatorAdmin(JSON.parse(savedAdmin));
        setCurrentUser(JSON.parse(savedTarget));
        return;
      } catch (e) {
        sessionStorage.removeItem('ujianguard_impersonator_admin');
        sessionStorage.removeItem('ujianguard_impersonated_user');
      }
    }

    const saved = localStorage.getItem('ujianguard_user');
    if (saved) {
      try {
        setCurrentUser(JSON.parse(saved));
      } catch (e) {
        localStorage.removeItem('ujianguard_user');
      }
    }
  }, []);

  // Sinkronisasi Role & PIN Pengawas ke Jembatan Aplikasi Native Android (jika dibuka lewat APK)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.UjianGuardBridge) {
      try {
        const effectiveRole = impersonatorAdmin
          ? impersonatorAdmin.role
          : currentUser?.role || 'siswa';

        if (typeof window.UjianGuardBridge.setUserRole === 'function') {
          window.UjianGuardBridge.setUserRole(effectiveRole);
        }
        if (proctorPin && typeof window.UjianGuardBridge.setProctorPin === 'function') {
          window.UjianGuardBridge.setProctorPin(String(proctorPin));
        }
      } catch (err) {
        console.warn('Bridge sync warning:', err);
      }
    }
  }, [currentUser, impersonatorAdmin, proctorPin]);

  // Ambil pengaturan PIN Pengawas dinamis dari Supabase
  const fetchProctorPinSetting = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('setting_value')
        .eq('setting_key', 'proctor_pin')
        .maybeSingle();

      if (data?.setting_value) {
        setProctorPin(String(data.setting_value).trim());
      }
    } catch (_err) {
      // Tetap gunakan fallback '202601' jika tabel belum dibuat
    }
  }, []);

  // OPTIMASI DISK IO:
  const fetchAllData = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const isStudent = currentUser.role === 'siswa';
      const studentClass = String(currentUser.class_name || '').trim().toUpperCase();

      const usersQuery = isStudent
        ? supabase
            .from('users')
            .select('id, name, username, role, class_name, exam_number, photo_url')
            .eq('id', currentUser.id)
        : supabase
            .from('users')
            .select('id, name, username, role, class_name, exam_number, photo_url, created_at')
            .order('created_at', { ascending: false });

      let examsQuery = supabase
        .from('exams')
        .select('id, title, subject, target_class, duration_minutes, token, teacher_id, created_at')
        .order('created_at', { ascending: false });

      if (isStudent && studentClass) {
        examsQuery = examsQuery.ilike('target_class', `%${studentClass}%`);
      }

      const subsQuery = isStudent
        ? supabase
            .from('submissions')
            .select(
              'id, exam_id, student_id, pg_score, essay_score, total_score, is_essay_graded, status, termination_reason, violations, allow_retake, submitted_at'
            )
            .eq('student_id', currentUser.id)
            .order('submitted_at', { ascending: false })
        : supabase
            .from('submissions')
            .select(
              'id, exam_id, student_id, answers, pg_score, essay_score, essay_detail, total_score, is_essay_graded, status, termination_reason, violations, allow_retake, submitted_at'
            )
            .order('submitted_at', { ascending: false });

      const schedQuery = supabase
        .from('exam_schedules')
        .select('*')
        .order('exam_date', { ascending: true });

      const [usersRes, examsRes, subsRes, schedRes] = await Promise.all([
        usersQuery,
        examsQuery,
        subsQuery,
        schedQuery,
      ]);

      if (usersRes.data) setUsers(usersRes.data);
      if (examsRes.data) setExams(examsRes.data);
      if (subsRes.data) setSubmissions(subsRes.data);
      if (schedRes.data) setSchedules(schedRes.data);

      await fetchProctorPinSetting();
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUser, fetchProctorPinSetting]);

  useEffect(() => {
    if (currentUser) {
      fetchAllData();
    }
  }, [currentUser, fetchAllData]);

  const handleStartStudentExam = async (examMeta) => {
    if (!examMeta?.id) return;
    if (Array.isArray(examMeta.questions) && examMeta.questions.length > 0) {
      setActiveExam(examMeta);
      return;
    }

    setStartingExamId(examMeta.id);
    try {
      const { data, error } = await supabase
        .from('exams')
        .select('*')
        .eq('id', examMeta.id)
        .single();

      if (error || !data) {
        showToast('Gagal memuat butir soal ujian. Periksa koneksi internet Anda.', 'error');
        return;
      }

      if (!Array.isArray(data.questions) || data.questions.length === 0) {
        showToast('Paket ujian ini belum memiliki butir soal.', 'error');
        return;
      }

      setActiveExam(data);
    } catch (err) {
      showToast('Koneksi bermasalah saat mengunduh soal ujian.', 'error');
    } finally {
      setStartingExamId(null);
    }
  };

  const handleLogin = async (username, password) => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('username', username.trim())
        .eq('password', password.trim())
        .single();

      if (error || !data) {
        showToast('Username atau Password salah!', 'error');
      } else {
        setImpersonatorAdmin(null);
        sessionStorage.removeItem('ujianguard_impersonator_admin');
        sessionStorage.removeItem('ujianguard_impersonated_user');
        setCurrentUser(data);
        localStorage.setItem('ujianguard_user', JSON.stringify(data));
        showToast(`Selamat datang, ${data.name}!`);
      }
    } catch (err) {
      showToast('Terjadi kesalahan koneksi database.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleImpersonateUser = (targetUser) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    if (!targetUser || targetUser.id === currentUser.id) return;

    const adminAccount = impersonatorAdmin || currentUser;
    setImpersonatorAdmin(adminAccount);
    setCurrentUser(targetUser);
    setActiveExam(null);

    sessionStorage.setItem('ujianguard_impersonator_admin', JSON.stringify(adminAccount));
    sessionStorage.setItem('ujianguard_impersonated_user', JSON.stringify(targetUser));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Beralih ke tampilan akun: ${targetUser.name} (${targetUser.role.toUpperCase()})`);
  };

  const handleStopImpersonating = () => {
    if (!impersonatorAdmin) return;
    const restoredAdmin = impersonatorAdmin;
    setCurrentUser(restoredAdmin);
    setImpersonatorAdmin(null);
    setActiveExam(null);

    sessionStorage.removeItem('ujianguard_impersonator_admin');
    sessionStorage.removeItem('ujianguard_impersonated_user');
    localStorage.setItem('ujianguard_user', JSON.stringify(restoredAdmin));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Kembali ke akun Admin: ${restoredAdmin.name}`);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setImpersonatorAdmin(null);
    setActiveExam(null);
    localStorage.removeItem('ujianguard_user');
    sessionStorage.removeItem('ujianguard_impersonator_admin');
    sessionStorage.removeItem('ujianguard_impersonated_user');

    if (typeof window !== 'undefined' && window.UjianGuardBridge?.setUserRole) {
      try {
        window.UjianGuardBridge.setUserRole('siswa');
      } catch (_e) {}
    }
  };

  const getRoleLabel = (role) => {
    if (role === 'kepsek') return 'Portal Kepala Sekolah';
    return `Portal ${role}`;
  };

  if (!currentUser) {
    return (
      <>
        {toast && <ToastBanner toast={toast} />}
        <LoginPage onLogin={handleLogin} loading={loading} />
      </>
    );
  }

  // GERBANG KEAMANAN: Siswa WAJIB menggunakan Aplikasi Android Resmi (.APK) ATAU Safe Exam Browser (SEB) di Laptop
  if (currentUser.role === 'siswa' && !isOfficialApp && !impersonatorAdmin) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full bg-slate-900 border border-rose-500/40 rounded-3xl p-6 sm:p-7 shadow-2xl text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-400">
            <ShieldAlert className="w-9 h-9" />
          </div>

          <div className="space-y-1.5">
            <span className="inline-block px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 text-xs font-bold tracking-wider uppercase">
              Akses Browser Biasa Ditolak
            </span>
            <h1 className="text-xl font-extrabold text-white">
              Pilih Aplikasi Resmi Sesuai Perangkat Anda
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Halo <strong className="text-white">{currentUser.name}</strong>, demi menjaga kejujuran ujian di{' '}
              <strong className="text-indigo-300">MTs Subanul Yaum</strong>, akun siswa wajib menggunakan aplikasi pengaman ujian resmi (HP Android atau Laptop).
            </p>
          </div>

          {/* KARTU 1: PENGGUNA HP ANDROID */}
          <div className="bg-slate-800/85 border border-emerald-500/30 rounded-2xl p-4 text-left space-y-2.5">
            <p className="font-bold text-sm text-emerald-300 flex items-center gap-2">
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>1. Jika Ujian Menggunakan HP Android</span>
            </p>
            <p className="text-xs text-slate-300 leading-relaxed">
              Unduh & instal aplikasi <strong>CBT MTs Subanul Yaum (.apk)</strong>, buka aplikasinya, klik <strong>Sematkan Layar / Pin</strong>, lalu login kembali.
            </p>
            <a
              href={OFFICIAL_APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-950 transition"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Aplikasi HP Android (.APK)</span>
            </a>
          </div>

          {/* KARTU 2: PENGGUNA LAPTOP (WINDOWS / MAC) */}
          <div className="bg-slate-800/85 border border-sky-500/30 rounded-2xl p-4 text-left space-y-2.5">
            <p className="font-bold text-sm text-sky-300 flex items-center gap-2">
              <Laptop className="w-4 h-4 shrink-0" />
              <span>2. Jika Ujian Menggunakan Laptop (Windows / Mac)</span>
            </p>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
              <li>Pastikan aplikasi <strong>Safe Exam Browser (SEB)</strong> sudah terinstal di laptop.</li>
              <li>Unduh <strong>File Konfigurasi Ujian (.seb)</strong> di bawah, lalu klik 2x file tersebut untuk masuk ruang ujian.</li>
            </ol>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <a
                href={OFFICIAL_SEB_CONFIG_URL}
                download="CBT-MTs-SubanulYaum.seb"
                className="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md transition"
              >
                <FileCode2 className="w-4 h-4 shrink-0" />
                <span>Unduh Konfigurasi (.SEB)</span>
              </a>
              <a
                href={OFFICIAL_SEB_INSTALLER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Unduh Installer SEB</span>
              </a>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar / Ganti Akun</span>
          </button>
        </div>
      </div>
    );
  }

  if (currentUser.role === 'siswa' && activeExam) {
    return (
      <>
        {toast && <ToastBanner toast={toast} />}
        <StudentExamRoom
          exam={activeExam}
          student={currentUser}
          onFinish={() => {
            setActiveExam(null);
            fetchAllData();
          }}
          showToast={showToast}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 flex flex-col">
      {toast && <ToastBanner toast={toast} />}

      {impersonatorAdmin && (
        <div className="bg-amber-400 text-slate-950 px-4 py-2.5 shadow-md sticky top-0 z-40 border-b-2 border-amber-500">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 shrink-0 text-slate-900" />
              <span>
                Mode Pratinjau Admin: Anda sedang masuk sebagai{' '}
                <strong>{currentUser.name}</strong> (
                <span className="uppercase font-bold">
                  {currentUser.role === 'kepsek' ? 'Kepala Sekolah' : currentUser.role}
                </span>
                {currentUser.role === 'siswa' && currentUser.class_name ? ` • Kelas ${currentUser.class_name}` : ''})
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopImpersonating}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <ArrowLeftCircle className="w-4 h-4 text-amber-400" />
              <span>Kembali ke Akun Admin</span>
            </button>
          </div>
        </div>
      )}

      <header className={`bg-indigo-950 text-white shadow-md sticky ${impersonatorAdmin ? 'top-[44px]' : 'top-0'} z-30`}>
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Logo" className="w-9 h-9 object-contain" />
            <div>
              <h1 className="font-bold text-base sm:text-lg leading-tight">Ujian Online MTs Subanul Yaum</h1>
              <p className="text-[11px] text-indigo-300 uppercase tracking-wider font-semibold">
                {getRoleLabel(currentUser.role)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <p className="text-sm font-semibold">{currentUser.name}</p>
              <p className="text-xs text-indigo-300">
                {currentUser.role === 'siswa' ? `Kelas ${currentUser.class_name || '-'}` : `@${currentUser.username}`}
              </p>
            </div>
            {currentUser.photo_url && (
              <img
                src={currentUser.photo_url}
                alt={currentUser.name}
                className={`object-cover border border-indigo-300 shrink-0 ${
                  currentUser.role === 'siswa' ? 'w-8 h-10 rounded-md' : 'w-9 h-9 rounded-full'
                }`}
              />
            )}
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-medium px-3 py-2 rounded-xl transition"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {currentUser.role === 'admin' && (
          <AdminDashboard
            currentUser={currentUser}
            users={users}
            exams={exams}
            submissions={submissions}
            schedules={schedules}
            proctorPin={proctorPin}
            onUpdateProctorPin={setProctorPin}
            onImpersonateUser={handleImpersonateUser}
            refreshData={fetchAllData}
            showToast={showToast}
          />
        )}

        {currentUser.role === 'kepsek' && (
          <PrincipalDashboard
            currentUser={currentUser}
            users={users}
            exams={exams}
            submissions={submissions}
            schedules={schedules}
            refreshData={fetchAllData}
            showToast={showToast}
          />
        )}

        {currentUser.role === 'guru' && (
          <TeacherDashboard
            currentUser={currentUser}
            exams={exams}
            submissions={submissions}
            users={users}
            schedules={schedules}
            refreshData={fetchAllData}
            showToast={showToast}
          />
        )}

        {currentUser.role === 'siswa' && (
          <StudentDashboard
            currentUser={currentUser}
            exams={exams}
            submissions={submissions}
            schedules={schedules}
            startingExamId={startingExamId}
            onStartExam={handleStartStudentExam}
            showToast={showToast}
          />
        )}
      </main>
      <Footer />
    </div>
  );
}

function ToastBanner({ toast }) {
  return (
    <div
      className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl text-white text-sm font-medium flex items-center gap-2.5 animate-bounce ${
        toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
      }`}
    >
      {toast.type === 'error' ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
      <span>{toast.message}</span>
    </div>
  );
}
