import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Printer,
  CheckCircle2,
  Receipt,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  Lock,
  Phone,
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { PlacedOrder } from '../App';
import { OrderStore, StoreOrder } from '../data/orderStore';
import { printHtmlContent } from '../utils/printHelper';
import { sendReceiptViaAppsScript } from '../utils/emailReceipt';
import { formatWhatsappDisplay } from '../utils/whatsappReceipt';
import { downloadReceiptPdf } from '../utils/receiptPdf';
import { RESTO_INFO } from '../data/restoInfo';

interface CustomerReceiptModalProps {
  isOpen: boolean;
  order: PlacedOrder | StoreOrder | null;
  onClose: () => void;
  isDark: boolean;
  formatRupiah: (val: number) => string;
  initialEmailStatus?: 'idle' | 'waiting_payment' | 'sending' | 'sent' | 'not_configured' | 'error';
  initialEmailMessage?: string;
}

export const CustomerReceiptModal: React.FC<CustomerReceiptModalProps> = ({
  isOpen,
  order,
  onClose,
  isDark,
  formatRupiah,
  initialEmailStatus = 'idle',
  initialEmailMessage = '',
}) => {
  const [isSending, setIsSending] = useState(false);
  const [isResent, setIsResent] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    type: 'success' | 'warning' | 'error' | null;
    text: string;
  }>({ type: null, text: '' });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (initialEmailStatus === 'waiting_payment') {
      setEmailFeedback({
        type: 'warning',
        text:
          initialEmailMessage ||
          'Struk digital baru akan dikirim otomatis ke email setelah kasir mengonfirmasi pembayaran lunas.',
      });
    } else if (initialEmailStatus === 'sent') {
      setEmailFeedback({
        type: 'success',
        text: initialEmailMessage || `Struk telah dikirimkan ke ${order?.customerEmail}`,
      });
    } else if (initialEmailStatus === 'error') {
      setEmailFeedback({
        type: 'error',
        text: initialEmailMessage || 'Gagal mengirim email otomatis.',
      });
    } else if (initialEmailStatus === 'not_configured') {
      setEmailFeedback({
        type: 'warning',
        text: initialEmailMessage || 'URL Google Apps Script belum terpasang.',
      });
    } else {
      setEmailFeedback({ type: null, text: '' });
    }
  }, [isOpen, initialEmailStatus, initialEmailMessage, order?.customerEmail]);

  if (!isOpen || !order) return null;

  const isOrderPaid = 'isPaid' in order ? Boolean(order.isPaid) : false;
  const isReceiptAlreadySent =
    'receiptEmailSent' in order ? Boolean(order.receiptEmailSent) : false;
  const isWhatsappAlreadySent =
    'receiptWhatsappSent' in order ? Boolean(order.receiptWhatsappSent) : false;

  const handlePrint = () => {
    const itemsRows = order.items
      .map(
        (it) => `
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 11px;">
          <div style="padding-right: 8px;">
            <span style="font-weight: bold;">${it.quantity}x</span> ${it.menu.name}
            ${it.selectedOption ? `<div style="font-size: 10px; color: #444;">(${it.selectedOption})</div>` : ''}
            ${it.notes ? `<div style="font-size: 10px; color: #555; font-style: italic;">* ${it.notes}</div>` : ''}
          </div>
          <div style="font-weight: bold; white-space: nowrap;">
            ${formatRupiah(it.menu.price * it.quantity)}
          </div>
        </div>
      `
      )
      .join('');

    const html = `
      <div style="width: 100%; max-width: 80mm; margin: 0 auto; font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.35; color: #000; padding: 6px; background: #fff;">
        <div style="text-align: center; border-bottom: 1px dashed #000; padding-bottom: 8px; margin-bottom: 8px;">
          <h2 style="font-size: 14px; font-weight: 900; margin: 0; letter-spacing: 0.5px; text-transform: uppercase;">${RESTO_INFO.name}</h2>
          <div style="font-size: 9px; margin-top: 2px; font-style: italic;">"${RESTO_INFO.tagline}"</div>
          <div style="font-size: 10px; margin-top: 3px;">${RESTO_INFO.address}</div>
          <div style="font-size: 10px;">Telp: ${RESTO_INFO.phone} · IG: ${RESTO_INFO.instagram}</div>
        </div>

        <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px; font-size: 11px;">
          <div style="display: flex; justify-content: space-between;">
            <span>No. Tiket:</span>
            <strong>${order.orderNumber}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Nomor Meja:</span>
            <strong>${order.tableNumber}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Nama Pemesan:</span>
            <strong>${order.customerName}</strong>
          </div>
          ${
            order.customerEmail
              ? `
          <div style="display: flex; justify-content: space-between;">
            <span>Email Penerima:</span>
            <span>${order.customerEmail}</span>
          </div>
          `
              : ''
          }
          ${
            order.customerWhatsapp
              ? `
          <div style="display: flex; justify-content: space-between;">
            <span>WhatsApp:</span>
            <span>${formatWhatsappDisplay(order.customerWhatsapp)}</span>
          </div>
          `
              : ''
          }
          <div style="display: flex; justify-content: space-between;">
            <span>Waktu:</span>
            <span>${order.time}</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Metode:</span>
            <span>${order.paymentMethod}</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Status:</span>
            <strong>${isOrderPaid ? 'LUNAS' : 'MENUNGGU PEMBAYARAN'}</strong>
          </div>
        </div>

        <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px;">
          ${itemsRows}
        </div>

        ${
          order.notes
            ? `
          <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px; font-size: 10px;">
            <div style="font-weight: bold;">Catatan Khusus:</div>
            <div style="font-style: italic; background: #eee; padding: 4px; border-radius: 4px; margin-top: 2px;">"${order.notes}"</div>
          </div>
        `
            : ''
        }

        <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px;">
          <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 900;">
            <span>TOTAL BAYAR:</span>
            <span>${formatRupiah(order.total)}</span>
          </div>
        </div>

        <div style="text-align: center; font-size: 10px; margin-top: 8px;">
          <div style="font-weight: bold;">${isOrderPaid ? 'STRUK PEMBAYARAN DIGITAL (LUNAS)' : 'RINGKASAN PESANAN (BELUM LUNAS)'}</div>
          <div style="color: #444; margin-top: 2px;">Jam Buka: ${RESTO_INFO.hours}</div>
          <div style="color: #444; margin-top: 2px;">Terima kasih atas kunjungan Anda di Legend Resto</div>
        </div>
      </div>
    `;

    printHtmlContent(`EReceipt_${order.orderNumber}`, html);
  };

  const handleResendEmail = async () => {
    if (!isOrderPaid) {
      setEmailFeedback({
        type: 'warning',
        text: 'Struk pembayaran resmi baru bisa dikirim ke email setelah kasir mengonfirmasi pesanan sudah terbayar.',
      });
      return;
    }
    if (isSending) return;
    setIsSending(true);
    setEmailFeedback({ type: null, text: '' });

    const res = await sendReceiptViaAppsScript(order);
    setIsSending(false);

    if (res.ok) {
      if ('id' in order && order.id) {
        OrderStore.markReceiptSent(order.id);
      }
      setIsResent(true);
      setEmailFeedback({ type: 'success', text: res.message });
      setTimeout(() => {
        setIsResent(false);
      }, 3500);
    } else if (res.status === 'not_configured') {
      setEmailFeedback({ type: 'warning', text: res.message });
    } else {
      setEmailFeedback({ type: 'error', text: res.message });
    }
  };

  const handleCopySummary = () => {
    const summary = `STRUK DIGITAL ${RESTO_INFO.name}
Alamat: ${RESTO_INFO.address}
Telp: ${RESTO_INFO.phone} | IG: ${RESTO_INFO.instagram}
Jam Buka: ${RESTO_INFO.hours}
---
Tiket: ${order.orderNumber}
Meja: ${order.tableNumber}
Pemesan: ${order.customerName}
Email: ${order.customerEmail || '-'}
WhatsApp: ${order.customerWhatsapp ? formatWhatsappDisplay(order.customerWhatsapp) : '-'}
Waktu: ${order.time}
Total: ${formatRupiah(order.total)}
Metode: ${order.paymentMethod}`;
    navigator.clipboard?.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/85 backdrop-blur-xs"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ type: 'spring', damping: 25, stiffness: 350 }}
          className={`relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4 z-10 border transition-colors ${
            isDark ? 'bg-neutral-900 border-amber-500/40 text-neutral-100' : 'bg-white border-amber-400 text-neutral-900'
          }`}
        >
          {/* Header */}
          <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-neutral-700/60' : 'border-neutral-200'}`}>
            <div className="flex items-center gap-2">
              <span className={`p-1.5 rounded-xl ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-700'}`}>
                <Receipt className="w-4 h-4" />
              </span>
              <div>
                <h3 className={`text-xs font-bold ${isDark ? 'text-amber-500' : 'text-amber-800'}`}>
                  Struk Pembayaran Digital (E-Receipt)
                </h3>
                <p className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Bukti resmi transaksi Legend Resto
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                isDark
                  ? 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                  : 'text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Thermal Paper Look */}
          <div className="bg-white text-neutral-950 p-4 rounded-2xl font-mono text-xs shadow-md space-y-2 select-all border border-neutral-300">
            {/* Header Resto */}
            <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-neutral-400">
              <h4 className="font-black text-[13px] tracking-wide uppercase font-serif">
                {RESTO_INFO.name}
              </h4>
              <p className="text-[9px] italic text-neutral-500">"{RESTO_INFO.tagline}"</p>
              <p className="text-[10px] text-neutral-600 leading-tight">{RESTO_INFO.shortAddress}</p>
              <p className="text-[10px] text-neutral-600">
                Telp: {RESTO_INFO.phone} · IG: {RESTO_INFO.instagram}
              </p>
            </div>

            {/* Metadata Pemesan & Meja */}
            <div className="text-[11px] space-y-0.5 pb-2 border-b border-dashed border-neutral-400">
              <div className="flex justify-between">
                <span>Tiket:</span>
                <strong className="font-bold text-amber-600">{order.orderNumber}</strong>
              </div>
              <div className="flex justify-between">
                <span>Nomor Meja:</span>
                <strong className="font-bold">{order.tableNumber}</strong>
              </div>
              <div className="flex justify-between">
                <span>Nama Pemesan:</span>
                <strong className="font-bold">{order.customerName}</strong>
              </div>
              {order.customerEmail && (
                <div className="flex justify-between items-center text-[10px]">
                  <span>Email Struk:</span>
                  <span className="truncate max-w-[170px] text-neutral-700 font-semibold">
                    {order.customerEmail}
                  </span>
                </div>
              )}
              {order.customerWhatsapp && (
                <div className="flex justify-between items-center text-[10px]">
                  <span>WhatsApp:</span>
                  <span className="truncate max-w-[170px] text-neutral-700 font-semibold">
                    {formatWhatsappDisplay(order.customerWhatsapp)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Waktu Order:</span>
                <span>{order.time}</span>
              </div>
              <div className="flex justify-between">
                <span>Metode Bayar:</span>
                <span>{order.paymentMethod}</span>
              </div>
              <div className="flex justify-between">
                <span>Status Bayar:</span>
                <strong className={isOrderPaid ? 'text-emerald-700' : 'text-rose-600'}>
                  {isOrderPaid ? 'LUNAS ✓' : 'BELUM BAYAR'}
                </strong>
              </div>
            </div>

            {/* Items */}
            <div className="py-2 space-y-1.5 border-b border-dashed border-neutral-400 text-[11px]">
              {order.items.map((it, idx) => (
                <div key={idx} className="flex justify-between items-start">
                  <div className="pr-2 leading-tight">
                    <span className="font-bold">{it.quantity}x </span>
                    <span>{it.menu.name}</span>
                    {it.selectedOption && (
                      <span className="text-[10px] block text-neutral-600">
                        ({it.selectedOption})
                      </span>
                    )}
                    {it.notes && (
                      <span className="text-[10px] block italic text-neutral-500">
                        Catatan: "{it.notes}"
                      </span>
                    )}
                  </div>
                  <span className="font-bold shrink-0">
                    {formatRupiah(it.menu.price * it.quantity)}
                  </span>
                </div>
              ))}
            </div>

            {/* Catatan Keseluruhan */}
            {order.notes && (
              <div className="py-1.5 border-b border-dashed border-neutral-400 text-[10px] space-y-0.5">
                <span className="font-bold text-neutral-800">Catatan Meja:</span>
                <p className="italic text-neutral-700 bg-neutral-100 p-1 rounded">
                  "{order.notes}"
                </p>
              </div>
            )}

            {/* Total */}
            <div className="pt-1 space-y-1 text-[11px]">
              <div className="flex justify-between font-black text-xs pt-1 border-t border-dashed border-neutral-400">
                <span>TOTAL BAYAR:</span>
                <span className="text-sm font-mono text-amber-700">
                  {formatRupiah(order.total)}
                </span>
              </div>
            </div>

            {/* Delivery Confirmation */}
            {(order.customerEmail || order.customerWhatsapp) && (
              <div
                className={`pt-2 text-center text-[10px] p-1.5 rounded-lg border space-y-1 ${
                  isOrderPaid
                    ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                    : 'text-amber-900 bg-amber-50 border-amber-200'
                }`}
              >
                {order.customerEmail && (
                  <div>
                    <span>
                      {isOrderPaid
                        ? isReceiptAlreadySent
                          ? 'E-Receipt Terkirim ke: '
                          : 'Email Siap Dikirim ke: '
                        : 'Menunggu Bayar (Tujuan Email): '}
                    </span>
                    <strong className="block font-mono">{order.customerEmail}</strong>
                  </div>
                )}
                {order.customerWhatsapp && (
                  <div className="flex items-center justify-center gap-1 text-[9.5px] font-mono">
                    <Phone className="w-3 h-3 shrink-0" />
                    <span>
                      {isOrderPaid
                        ? isWhatsappAlreadySent
                          ? `WA Terkirim (${formatWhatsappDisplay(order.customerWhatsapp)})`
                          : `WA Kasir (${formatWhatsappDisplay(order.customerWhatsapp)})`
                        : `WA Menunggu Lunas (${formatWhatsappDisplay(order.customerWhatsapp)})`}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Footer Note */}
            <div className="text-center pt-2 text-[10px] text-neutral-600 border-t border-dashed border-neutral-400 space-y-0.5">
              <p className="font-bold">Terima Kasih Atas Kunjungan Anda</p>
              <p className="text-[9px]">Buka: {RESTO_INFO.hours}</p>
              <p className="text-[9px]">Nikmati santapan &amp; alunan musik di Legend Lounge</p>
            </div>
          </div>

          {/* Live Email Send Feedback */}
          {emailFeedback.type && (
            <div
              className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                emailFeedback.type === 'success'
                  ? isDark
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : emailFeedback.type === 'warning'
                  ? isDark
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                  : isDark
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
              }`}
            >
              {emailFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug">{emailFeedback.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => downloadReceiptPdf({ ...order, isPaid: isOrderPaid })}
                className="py-2.5 px-3 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-neutral-950 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 active:scale-95 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Unduh File PDF</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className={`py-2.5 px-3 border rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer ${
                  isDark
                    ? 'bg-neutral-800 border-amber-500/40 text-amber-400 hover:bg-neutral-700'
                    : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Struk</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSending || !isOrderPaid}
                onClick={handleResendEmail}
                title={
                  !isOrderPaid
                    ? 'Struk email hanya bisa dikirim setelah pembayaran dikonfirmasi lunas oleh kasir'
                    : 'Kirim struk pembayaran ke email pelanggan'
                }
                className={`py-2 px-3 border rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  !isOrderPaid
                    ? isDark
                      ? 'bg-neutral-800/60 border-neutral-700 text-neutral-500 cursor-not-allowed'
                      : 'bg-neutral-100 border-neutral-300 text-neutral-400 cursor-not-allowed'
                    : isResent
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400 cursor-pointer'
                    : isDark
                    ? 'bg-neutral-800 border-neutral-700 text-neutral-200 hover:bg-neutral-700 cursor-pointer'
                    : 'bg-white border-neutral-300 text-neutral-800 hover:bg-neutral-50 cursor-pointer'
                }`}
              >
                {!isOrderPaid ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span className="text-[11px]">Terkunci (Belum Bayar)</span>
                  </>
                ) : isSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin" />
                    <span className="text-[11px]">Mengirim...</span>
                  </>
                ) : isResent ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[11px]">Terkirim</span>
                  </>
                ) : (
                  <>
                    <Mail className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-[11px]">
                      {isReceiptAlreadySent ? 'Kirim Ulang Email' : 'Kirim ke Email'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className={`py-2 px-3 border rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  copied
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                    : isDark
                    ? 'bg-neutral-800 border-neutral-700 text-neutral-200 hover:bg-neutral-700'
                    : 'bg-white border-neutral-300 text-neutral-800 hover:bg-neutral-50'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[11px]">Disalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-[11px]">Salin Teks</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
