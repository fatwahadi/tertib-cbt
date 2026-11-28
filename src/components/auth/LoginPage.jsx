import React, { useState, useEffect } from 'react';
import { Lock, Smartphone, Download, Share, CheckCircle2 } from 'lucide-react';

export default function LoginPage({ onLogin, loading }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // State PWA Install
  const [installPrompt, setInstallPrompt] = useState(() => window.__deferredInstallPrompt || null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installSuccess, setInstallSuccess] = useState(false);

  useEffect(() => {
    // Cek apakah sudah dibuka dalam mode fullscreen / aplikasi terpasang
    const standaloneCheck =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    setIsStandalone(standaloneCheck);

    // Deteksi perangkat iOS (iPhone / iPad)
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handlePromptReady = () => {
      if (window.__deferredInstallPrompt) {
        setInstallPrompt(window.__deferredInstallPrompt);
      }
    };

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      window.__deferredInstallPrompt = e;
      setInstallPrompt(e);
    };

    const handleAppInstalled = () => {
      window.__deferredInstallPrompt = null;
      setInstallPrompt(null);
      setInstallSuccess(true);
    };

    window.addEventListener('pwa-install-available', handlePromptReady);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('pwa-install-available', handlePromptReady);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === 'accepted') {
        window.__deferredInstallPrompt = null;
        setInstallPrompt(null);
        setInstallSuccess(true);
      }
    } else if (isIOS) {
      setShowIOSGuide((prev) => !prev);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!username || !password) return;
    onLogin(username, password);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="bg-indigo-600 p-6 sm:p-8 text-center text-white">
          <img src="/logo.png" alt="Logo" className="w-20 h-20 object-contain mx-auto mb-4" />
          <h1 className="text-2xl font-extrabold tracking-tight">Ujian Online MTs Subanul Yaum</h1>
          <p className="text-indigo-100 text-sm mt-1">Sistem Ujian Online Berbasis Pengawasan Aktif</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-5">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Username / NISN
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username Anda"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 outline-none text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 outline-none text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-bold rounded-xl shadow-lg shadow-indigo-200 transition flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Memeriksa Akun...' : 'Masuk ke Ruang Ujian'}</span>
          </button>

          {/* Banner Install Aplikasi Fullscreen (Hanya muncul jika dibuka di browser biasa) */}
          {!isStandalone && !installSuccess && (installPrompt || isIOS) && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-indigo-950 truncate">
                      Pasang Shortcut Layar Penuh
                    </p>
                    <p className="text-[11px] text-indigo-700 leading-tight">
                      Buka ujian langsung fullscreen seperti aplikasi HP.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shrink-0 shadow-sm transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isIOS ? 'Cara Pasang' : 'Install'}</span>
                </button>
              </div>

              {isIOS && showIOSGuide && (
                <div className="bg-white border border-indigo-100 rounded-xl p-2.5 text-[11px] text-slate-700 space-y-1">
                  <p className="font-bold text-indigo-900">Cara pasang di iPhone / iPad:</p>
                  <p className="flex items-center gap-1">
                    1. Tekan tombol <Share className="w-3.5 h-3.5 text-indigo-600 inline" /> <b>Share</b> di bilah bawah Safari.
                  </p>
                  <p>
                    2. Pilih <b>Tambah ke Layar Utama (Add to Home Screen)</b>, lalu tekan <b>Tambah</b>.
                  </p>
                </div>
              )}
            </div>
          )}

          {installSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 flex items-center justify-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Aplikasi berhasil dipasang ke layar utama HP!</span>
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-500 text-center">
            Gunakan akun yang diberikan oleh Admin Sekolah. Hubungi pengawas jika mengalami kendala login.
          </div>
        </form>
      </div>
    </div>
  );
}
