import React, { useState } from 'react';
import {
  Crown,
  Receipt,
  ArrowLeft,
  AlertCircle,
  Loader2,
  LogOut,
  User,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import {
  signInStaffWithGoogle,
  signInStaffWithPassword,
  signOutStaff,
  StaffRole,
} from '../utils/firebaseAuth';
import { auth, BOOTSTRAP_SUPERADMIN_EMAIL } from '../firebase';

export type { StaffRole };

interface StaffLoginScreenProps {
  onLoginSuccess: (role: StaffRole) => void;
  onBackToCustomer: () => void;
}

export const StaffLoginScreen: React.FC<StaffLoginScreenProps> = ({
  onLoginSuccess,
  onBackToCustomer,
}) => {
  const { isDark } = useTheme();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoadingPassword, setIsLoadingPassword] = useState(false);
  const [isLoadingGoogle, setIsLoadingGoogle] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unauthorizedIdentity, setUnauthorizedIdentity] = useState<string | null>(
    auth.currentUser?.email || null
  );

  const isBusy = isLoadingPassword || isLoadingGoogle;

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setIsLoadingPassword(true);
    setErrorMsg(null);

    try {
      const { user, role } = await signInStaffWithPassword(identifier, password);
      if (role) {
        setUnauthorizedIdentity(null);
        onLoginSuccess(role);
      } else {
        await signOutStaff().catch(() => {});
        setUnauthorizedIdentity(null);
        setErrorMsg(
          `Akun ${user.email || identifier} sudah dicabut aksesnya atau belum terdaftar di kasir/admin.`
        );
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        setErrorMsg('Username/email atau password salah. Periksa kembali lalu coba lagi.');
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Login Username/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).'
        );
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Terlalu banyak percobaan gagal. Tunggu sebentar lalu coba lagi.');
      } else {
        setErrorMsg(
          err?.message || 'Gagal masuk. Periksa koneksi internet Anda lalu coba lagi.'
        );
      }
    } finally {
      setIsLoadingPassword(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    setIsLoadingGoogle(true);
    setErrorMsg(null);

    try {
      const { user, role } = await signInStaffWithGoogle();
      if (role) {
        setUnauthorizedIdentity(null);
        onLoginSuccess(role);
      } else {
        setUnauthorizedIdentity(user.email || 'akun tidak dikenal');
        setErrorMsg(
          `Email ${user.email || 'ini'} belum terdaftar sebagai staf Kasir atau Super Admin. Hubungi Owner (${BOOTSTRAP_SUPERADMIN_EMAIL}) untuk membuat akun atau mendaftarkan email.`
        );
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Jendela login Google ditutup sebelum selesai. Silakan coba lagi.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Popup login diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.');
      } else {
        setErrorMsg(
          err?.message || 'Gagal masuk dengan Google. Periksa koneksi internet Anda lalu coba lagi.'
        );
      }
    } finally {
      setIsLoadingGoogle(false);
    }
  };

  const handleSwitchAccount = async () => {
    setIsLoadingGoogle(true);
    try {
      await signOutStaff();
      setUnauthorizedIdentity(null);
      setErrorMsg(null);
      await handleGoogleSignIn();
    } finally {
      setIsLoadingGoogle(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 selection:bg-amber-500 selection:text-neutral-950 font-sans relative overflow-hidden ${
        isDark ? 'bg-neutral-950 text-neutral-100' : 'bg-neutral-100 text-neutral-900'
      }`}
    >
      {/* Background ambient lighting */}
      <div
        className={`absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 rounded-full blur-3xl pointer-events-none ${
          isDark ? 'bg-amber-500/10' : 'bg-amber-400/20'
        }`}
      />

      <div
        className={`w-full max-w-md border rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5 relative z-10 ${
          isDark ? 'bg-neutral-900 border-amber-500/30' : 'bg-white border-amber-200'
        }`}
      >
        {/* Resto Branding Header */}
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <BrandLogo size="lg" className="shadow-lg" />
          </div>
          <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Portal Masuk Kasir & Manajemen Restoran
          </p>
        </div>

        {/* Role Overview Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div
            className={`p-3 rounded-2xl border ${
              isDark
                ? 'bg-neutral-800/70 border-amber-500/30 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <Crown className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-extrabold">Super Admin</span>
            </div>
            <p className={`text-[10px] leading-snug ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Laporan, CRUD menu, QR meja & buat akun kasir.
            </p>
          </div>

          <div
            className={`p-3 rounded-2xl border ${
              isDark
                ? 'bg-neutral-800/70 border-neutral-700 text-neutral-200'
                : 'bg-neutral-50 border-neutral-200 text-neutral-800'
            }`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <Receipt className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-extrabold">Kasir & Dapur</span>
            </div>
            <p className={`text-[10px] leading-snug ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Antrean KDS real-time, bayar & kirim struk WA/Email.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-500/15 border border-rose-500/40 rounded-xl text-rose-500 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        )}

        {/* Simple Username/Email + Password Login Form */}
        <form onSubmit={handlePasswordSignIn} className="space-y-3">
          <div>
            <label
              className={`block text-[11px] font-bold mb-1 ${
                isDark ? 'text-neutral-300' : 'text-neutral-700'
              }`}
            >
              Username atau Email Staf
            </label>
            <div className="relative">
              <User
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${
                  isDark ? 'text-neutral-500' : 'text-neutral-400'
                }`}
              />
              <input
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Contoh: kasir1"
                className={`w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs focus:outline-none focus:border-amber-500 transition-colors ${
                  isDark
                    ? 'bg-neutral-950/70 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                    : 'bg-neutral-50 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                }`}
              />
            </div>
          </div>

          <div>
            <label
              className={`block text-[11px] font-bold mb-1 ${
                isDark ? 'text-neutral-300' : 'text-neutral-700'
              }`}
            >
              Password
            </label>
            <div className="relative">
              <Lock
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${
                  isDark ? 'text-neutral-500' : 'text-neutral-400'
                }`}
              />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password akun"
                className={`w-full pl-9 pr-10 py-2.5 border rounded-xl text-xs focus:outline-none focus:border-amber-500 transition-colors ${
                  isDark
                    ? 'bg-neutral-950/70 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                    : 'bg-neutral-50 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg cursor-pointer ${
                  isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-800'
                }`}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-neutral-950 font-black text-sm rounded-2xl shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
          >
            {isLoadingPassword ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Memeriksa Akun...</span>
              </>
            ) : (
              <span>Masuk Kasir / Staf</span>
            )}
          </button>
        </form>

        {/* Divider */}
        <div className="relative flex items-center py-0.5">
          <div className={`flex-grow border-t ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`} />
          <span
            className={`px-3 text-[10px] font-bold uppercase tracking-wider ${
              isDark ? 'text-neutral-500' : 'text-neutral-400'
            }`}
          >
            atau login owner / gmail
          </span>
          <div className={`flex-grow border-t ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`} />
        </div>

        {/* Google Sign-In Button for Owner / Google Staff */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleGoogleSignIn}
            className={`w-full py-2.5 px-4 border font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-100 border-neutral-700'
                : 'bg-white hover:bg-neutral-50 text-neutral-800 border-neutral-300 shadow-xs'
            }`}
          >
            {isLoadingGoogle ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                <span>Menghubungkan Google...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                  />
                </svg>
                <span>Masuk dengan Google (Owner / Staf)</span>
              </>
            )}
          </button>

          {unauthorizedIdentity && (
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSwitchAccount}
              className={`w-full py-2 px-4 border font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                isDark
                  ? 'bg-neutral-800/60 hover:bg-neutral-700 text-neutral-300 border-neutral-700'
                  : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border-neutral-300'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Ganti Akun Google Lain</span>
            </button>
          )}
        </div>

        {/* Back to Guest Table View */}
        <div
          className={`pt-2 border-t flex items-center justify-center ${
            isDark ? 'border-neutral-800' : 'border-neutral-200'
          }`}
        >
          <button
            type="button"
            onClick={onBackToCustomer}
            className={`text-xs flex items-center gap-1.5 transition-colors font-semibold cursor-pointer ${
              isDark ? 'text-neutral-400 hover:text-amber-300' : 'text-neutral-600 hover:text-amber-700'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Layar Meja Pelanggan</span>
          </button>
        </div>
      </div>
    </div>
  );
};
