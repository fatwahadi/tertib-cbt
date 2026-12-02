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
  Lock,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import LoginPage from './components/auth/LoginPage';
import AdminDashboard from './components/admin/AdminDashboard';
import TeacherDashboard from './components/teacher/TeacherDashboard';
import StudentDashboard from './components/student/StudentDashboard';
import StudentExamRoom from './components/student/StudentExamRoom';
import PrincipalDashboard from './components/kepsek/PrincipalDashboard';
import Footer from './components/common/Footer';

// Link permanen APK resmi SMA IT Rijalul God di GitHub Releases
const OFFICIAL_APK_DOWNLOAD_URL =
  'https://github.com/bssmarg/cbt-berani/releases/latest/download/CBT-SMA-IT-RijalulGod.apk';

// Deteksi perangkat yang diizinkan:
// 1. APK Native Android UjianGuard SMA IT Rijalul God
// 2. Chromebook (Chrome OS / CrOS)
// 3. Laptop / Komputer Desktop asli (menolak browser HP termasuk mode "Situs Desktop")
function checkIsOfficialApp() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator?.userAgent || '';
  const hasBridge = typeof window.UjianGuardBridge !== 'undefined';

  // 1. APK Resmi Android SMA IT Rijalul God
  if (ua.includes('UjianGuard-SMA-IT-RijalulGod') || hasBridge) {
    return true;
  }

  // 2. Chromebook (Chrome OS)
  if (ua.includes('CrOS')) {
    return true;
  }

  // 3. Laptop / PC Desktop asli
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const maxTouchPoints = window.navigator?.maxTouchPoints || 0;
  const screenWidth = Math.max(window.innerWidth || 0, window.screen?.width || 0);
  const isDesktopOS = /Windows NT|Macintosh|Mac OS X|Linux x86_64/i.test(ua);

  if (!isMobileUA && maxTouchPoints === 0 && isDesktopOS && screenWidth >= 900) {
    return true;
  }

  return false;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [impersonatorAdmin, setImpersonatorAdmin] = useState(null);
  const [loading, setLoading] = useState(false);
  const [startingExamId, setStartingExamId] = useState(null);
  const [toast, setToast] = useState(null);

  const [users, setUsers] = useState([]);
  const [exams, setExams] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [activeExam, setActiveExam] = useState(null);

  // State gerbang perangkat & PIN Pengawas dinamis
  const [isOfficialDevice] = useState(() => checkIsOfficialApp());
  const [proctorPin, setProctorPin] = useState('202602');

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

  // Sinkronkan role & PIN Pengawas ke APK Android native (jika dibuka di dalam APK)
  useEffect(() => {
    try {
      if (window.UjianGuardBridge) {
        const activeRole = currentUser ? currentUser.role : 'guest';
        if (typeof window.UjianGuardBridge.setUserRole === 'function') {
          window.UjianGuardBridge.setUserRole(activeRole);
        }
        if (typeof window.UjianGuardBridge.setProctorPin === 'function' && proctorPin) {
          window.UjianGuardBridge.setProctorPin(String(proctorPin));
        }
      }
    } catch (e) {
      // Abaikan jika dibuka di browser laptop/Chromebook
    }
  }, [currentUser, proctorPin]);

  // OPTIMASI DISK IO:
  // 1. Jangan menarik kolom berat (questions JSONB berisi gambar/audio Base64, answers JSONB) untuk seluruh daftar.
  // 2. Untuk role siswa, filter data hanya untuk kelas & ID siswa yang bersangkutan.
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
        : Promise.resolve({ data: [] });

      const schedQuery = supabase
        .from('exam_schedules')
        .select('*')
        .order('exam_date', { ascending: true });

      const settingsQuery = supabase
        .from('app_settings')
        .select('proctor_pin')
        .limit(1)
        .maybeSingle();

      const [usersRes, examsRes, subsRes, schedRes, settingsRes] = await Promise.all([
        usersQuery,
        examsQuery,
        subsQuery,
        schedQuery,
        settingsQuery,
      ]);

      if (usersRes.data) setUsers(usersRes.data);
      if (examsRes.data) setExams(examsRes.data);
      if (subsRes.data) setSubmissions(subsRes.data);
      if (schedRes.data) setSchedules(schedRes.data);
      if (settingsRes?.data?.proctor_pin) {
        setProctorPin(String(settingsRes.data.proctor_pin).trim());
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      fetchAllData();
    }
  }, [currentUser, fetchAllData]);

  // Ambil detail questions (termasuk gambar/audio) HANYA untuk 1 ujian yang benar-benar akan dikerjakan siswa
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
  };

  const getRoleLabel = (role) => {
    if (role === 'kepsek') return 'Portal Kepala Sekolah';
    return `Portal ${role}`;
  };

  // GERBANG KEAMANAN: Blokir browser biasa di HP (wajib APK resmi), izinkan Laptop & Chromebook
  if (!isOfficialDevice) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white text-slate-800 rounded-3xl shadow-2xl overflow-hidden border border-indigo-200">
          <div className="bg-indigo-950 text-white p-6 text-center space-y-3">
            <div className="w-16 h-16 bg-rose-500/20 border border-rose-400/40 rounded-2xl flex items-center justify-center mx-auto">
              <ShieldAlert className="w-9 h-9 text-rose-400" />
            </div>
            <div>
              <span className="px-3 py-1 bg-rose-600 text-white text-[11px] font-extrabold uppercase tracking-wider rounded-full">
                Akses Browser HP Diblokir
              </span>
              <h1 className="text-xl font-extrabold mt-2.5 leading-snug">
                Ujian Online SMA IT Rijalul God
              </h1>
              <p className="text-xs text-indigo-200 mt-1">
                Sistem Pengamanan Ujian Berbasis Aplikasi Resmi
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-1.5 leading-relaxed">
              <p className="font-extrabold flex items-center gap-1.5 text-amber-900">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Mengapa halaman ini tidak bisa dibuka?</span>
              </p>
              <p>
                Untuk mencegah kecurangan (buka tab lain, salin soal, atau tangkapan layar), peserta ujian yang menggunakan{' '}
                <strong>HP Android wajib masuk melalui Aplikasi Resmi CBT SMA IT Rijalul God</strong>.
              </p>
            </div>

            <div className="space-y-2.5 text-xs text-slate-600">
              <div className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <Smartphone className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-slate-800 block">Pengguna HP Android:</strong>
                  Unduh dan instal aplikasi resmi melalui tombol di bawah, lalu buka ikon{' '}
                  <strong>CBT SMA IT Rijalul God</strong> di layar HP Anda.
                </div>
              </div>

              <div className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <Laptop className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-slate-800 block">Pengguna Laptop / Chromebook / Guru / Admin:</strong>
                  Dapat mengakses ujian secara langsung melalui browser pada perangkat Laptop, PC, atau Chromebook.
                </div>
              </div>
            </div>

            <a
              href={OFFICIAL_APK_DOWNLOAD_URL}
              className="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-extrabold text-sm rounded-2xl shadow-lg shadow-indigo-200 flex items-center justify-center gap-2 transition"
            >
              <Download className="w-5 h-5" />
              <span>Download Aplikasi Ujian (.APK)</span>
            </a>

            <p className="text-[11px] text-center text-slate-400">
              Jika muncul peringatan saat instalasi APK, pilih <strong>Tetap Instal / Izinkan dari Sumber Ini</strong>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        {toast && <ToastBanner toast={toast} />}
        <LoginPage onLogin={handleLogin} loading={loading} />
      </>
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
              <h1 className="font-bold text-base sm:text-lg leading-tight">Ujian Online SMA IT Rijalul God</h1>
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
