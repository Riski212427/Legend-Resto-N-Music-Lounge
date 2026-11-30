import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Phone,
  Lock,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Receipt,
  ArrowRight,
  AlertCircle,
  ArrowLeftRight,
  Camera,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { isValidWhatsappNumber, normalizeWhatsappNumber } from '../utils/whatsappReceipt';
import { BrandLogo } from './BrandLogo';

const DEFAULT_TABLES = [
  'Meja 01', 'Meja 02', 'Meja 03', 'Meja 04', 'Meja 05',
  'Meja 06', 'Meja 07', 'Meja 08', 'Meja 09', 'Meja 10',
  'Meja 11', 'Meja 12', 'Meja 13',
];

interface CustomerProfileModalProps {
  isOpen: boolean;
  tableNumber: string;
  initialName: string;
  initialEmail: string;
  initialWhatsapp?: string;
  isDark: boolean;
  availableTables?: string[];
  onSave: (name: string, email: string, whatsapp: string) => void;
  onChangeTable?: (newTable: string) => void;
  onScanNewTable?: (draftName: string, draftEmail: string, draftWhatsapp: string) => void;
  onClose?: () => void;
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  isOpen,
  tableNumber,
  initialName,
  initialEmail,
  initialWhatsapp = '',
  isDark,
  availableTables = DEFAULT_TABLES,
  onSave,
  onChangeTable,
  onScanNewTable,
  onClose,
}) => {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [whatsapp, setWhatsapp] = useState(initialWhatsapp);
  const [error, setError] = useState<string | null>(null);
  const [isSwitchingTable, setIsSwitchingTable] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setEmail(initialEmail);
      setWhatsapp(initialWhatsapp);
      setError(null);
      setIsSwitchingTable(false);
    }
  }, [isOpen, initialName, initialEmail, initialWhatsapp]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanWhatsapp = normalizeWhatsappNumber(whatsapp);

    if (!cleanName || cleanName.length < 2) {
      setError('Mohon masukkan nama pemesan (minimal 2 huruf).');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      setError('Mohon masukkan format email yang valid (contoh: nama@email.com) untuk menerima struk pembayaran.');
      return;
    }

    if (!cleanWhatsapp || !isValidWhatsappNumber(whatsapp)) {
      setError('Mohon masukkan nomor WhatsApp aktif yang valid (contoh: 081234567890) untuk menerima struk WA.');
      return;
    }

    setError(null);
    onSave(cleanName, cleanEmail, cleanWhatsapp);
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/80 backdrop-blur-xs"
        />

        {/* Modal Card */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 15 }}
          transition={{ type: 'spring', damping: 26, stiffness: 350 }}
          className={`relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl p-6 shadow-2xl space-y-4 z-10 border transition-colors ${
            isDark
              ? 'bg-neutral-900 border-amber-500/40 text-neutral-100 shadow-amber-500/10'
              : 'bg-white border-amber-500/50 text-neutral-900 shadow-2xl'
          }`}
        >
          {/* Official Brand Logo */}
          <div className="flex justify-center pb-1">
            <BrandLogo size="sm" />
          </div>

          {/* Header Badge */}
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-neutral-950 flex items-center justify-center font-bold shadow-md shadow-amber-500/20 shrink-0">
              <QrCode className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className={`flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider ${
                isDark ? 'text-amber-500' : 'text-amber-700'
              }`}>
                <CheckCircle2 className={`w-3.5 h-3.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
                <span>Scan Berhasil · Terverifikasi</span>
              </div>
              <h3 className={`text-base font-bold font-serif ${
                isDark
                  ? 'text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200'
                  : 'text-amber-900'
              }`}>
                Data Pemesan & Struk Pembayaran
              </h3>
            </div>
          </div>

          <p className={`text-xs leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Masukkan nama, alamat email, dan nomor WhatsApp aktif. Struk pembayaran digital resmi akan otomatis dikirim setelah pembayaran dikonfirmasi lunas oleh kasir.
          </p>

          {/* Table Number Card with Switch Table Option */}
          <div
            className={`p-3 rounded-2xl border space-y-3 text-xs ${
              isDark
                ? 'bg-neutral-950/70 border-amber-500/30 text-neutral-200'
                : 'bg-amber-50/80 border-amber-300 text-neutral-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`w-7 h-7 rounded-lg font-bold flex items-center justify-center text-xs ${
                  isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-200/70 text-amber-800'
                }`}>
                  #
                </span>
                <div>
                  <span className={`text-[10px] uppercase font-semibold block ${isDark ? 'text-neutral-500' : 'text-neutral-600'}`}>
                    Nomor Meja Terdeteksi
                  </span>
                  <div className="flex items-center gap-2">
                    <span className={`font-extrabold text-sm font-mono ${isDark ? 'text-amber-500' : 'text-amber-800'}`}>
                      {tableNumber}
                    </span>
                    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                      isDark ? 'text-emerald-400' : 'text-emerald-700'
                    }`}>
                      <Lock className="w-2.5 h-2.5" />
                      <span>Terkunci</span>
                    </span>
                  </div>
                </div>
              </div>

              {(onChangeTable || onScanNewTable) && (
                <button
                  type="button"
                  onClick={() => setIsSwitchingTable((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 ${
                    isSwitchingTable
                      ? isDark
                        ? 'bg-neutral-800 border-neutral-600 text-neutral-300'
                        : 'bg-neutral-200 border-neutral-300 text-neutral-800'
                      : isDark
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-400'
                      : 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900'
                  }`}
                >
                  {isSwitchingTable ? (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>Tutup</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Pindah Meja</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Inline Table Selector & QR Re-scan */}
            <AnimatePresence>
              {isSwitchingTable && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className={`pt-3 border-t space-y-2.5 ${isDark ? 'border-neutral-800' : 'border-amber-200'}`}>
                    <div className="flex items-center justify-between">
                      <span className={`text-[11px] font-bold ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                        Pilih Meja Tujuan (Meja 01 - 13):
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {availableTables.map((tbl) => {
                        const isSelected = tbl === tableNumber;
                        return (
                          <button
                            key={tbl}
                            type="button"
                            onClick={() => {
                              onChangeTable?.(tbl);
                              setIsSwitchingTable(false);
                            }}
                            className={`py-1.5 px-1 rounded-lg text-[11px] font-bold text-center transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-500 text-neutral-950 ring-2 ring-amber-400 font-black'
                                : isDark
                                ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700/70'
                                : 'bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-300'
                            }`}
                          >
                            {tbl.replace('Meja ', 'M')}
                          </button>
                        );
                      })}
                    </div>

                    {onScanNewTable && (
                      <button
                        type="button"
                        onClick={() => onScanNewTable(name, email, whatsapp)}
                        className={`w-full py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                          isDark
                            ? 'bg-neutral-800/90 hover:bg-neutral-800 border-amber-500/30 text-amber-400'
                            : 'bg-white hover:bg-amber-50 border-amber-400 text-amber-700'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Scan QR Meja Lain dengan Kamera</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Error Alert */}
          {error && (
            <div className={`p-3 border rounded-xl text-xs flex items-center gap-2 ${
              isDark
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-rose-50 border-rose-300 text-rose-800'
            }`}>
              <AlertCircle className={`w-4 h-4 shrink-0 ${isDark ? 'text-rose-400' : 'text-rose-600'}`} />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
            {/* Input Nama Pemesan */}
            <div className="space-y-1">
              <label
                className={`block text-xs font-semibold flex items-center gap-1.5 ${
                  isDark ? 'text-neutral-300' : 'text-neutral-700'
                }`}
              >
                <User className="w-3.5 h-3.5 text-amber-500" />
                <span>Nama Pemesan *</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder="Masukkan nama Anda (misal: Rian Pratama)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`w-full px-3.5 py-2.5 text-xs border rounded-xl focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors ${
                  isDark
                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                    : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                }`}
              />
              <span className={`text-[10px] block ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                Nama akan tertera pada tiket dapur (KOT) & struk kasir.
              </span>
            </div>

            {/* Input Email Penerima Struk */}
            <div className="space-y-1">
              <label
                className={`block text-xs font-semibold flex items-center gap-1.5 ${
                  isDark ? 'text-neutral-300' : 'text-neutral-700'
                }`}
              >
                <Mail className="w-3.5 h-3.5 text-amber-500" />
                <span>Alamat Email (Untuk Menerima Struk) *</span>
              </label>
              <input
                type="email"
                required
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`w-full px-3.5 py-2.5 text-xs border rounded-xl font-mono focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors ${
                  isDark
                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                    : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                }`}
              />
              <span className={`text-[10px] block ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                Struk pembayaran resmi, rincian menu, dan kode transaksi akan dikirimkan ke email ini setelah lunas.
              </span>
            </div>

            {/* Input Nomor WhatsApp Penerima Struk */}
            <div className="space-y-1">
              <label
                className={`block text-xs font-semibold flex items-center gap-1.5 ${
                  isDark ? 'text-neutral-300' : 'text-neutral-700'
                }`}
              >
                <Phone className="w-3.5 h-3.5 text-amber-500" />
                <span>Nomor WhatsApp (Untuk Struk WA) *</span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                required
                placeholder="081234567890"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className={`w-full px-3.5 py-2.5 text-xs border rounded-xl font-mono focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors ${
                  isDark
                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                    : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                }`}
              />
              <span className={`text-[10px] block ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                Contoh: 081234567890 (otomatis diformat ke 628... untuk pengiriman struk WA dari kasir).
              </span>
            </div>

            {/* Security & Lock Guarantee Note */}
            <div
              className={`p-2.5 rounded-xl border text-[11px] space-y-1 ${
                isDark
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-200/90'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className={`flex items-center gap-1.5 font-bold ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                <span>Kerahasiaan & Kunci Otomatis Saat Memesan</span>
              </div>
              <p className="text-[10px] leading-relaxed">
                Setelah disimpan, <strong>nama pemesan dan nomor meja otomatis tercatat dan tidak bisa diubah</strong> terutama saat Anda ingin memesan menu di keranjang.
              </p>
            </div>

            {/* Submit Action */}
            <div className="pt-2 flex gap-2">
              <button
                type="submit"
                className="w-full py-3 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-neutral-950 font-bold text-xs uppercase tracking-wide rounded-xl shadow-lg shadow-amber-500/25 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Receipt className="w-4 h-4 stroke-[2.5]" />
                <span>Simpan & Lanjut Memesan</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
