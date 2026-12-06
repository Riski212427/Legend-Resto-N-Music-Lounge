import { RESTO_INFO } from '../data/restoInfo';

export const RECEIPT_SCRIPT_STORAGE_KEY = 'legend_receipt_script_url';

export const DEFAULT_VPS_EMAIL_ENDPOINT =
  'https://api.legendrestolounge.my.id/email/send-receipt';

export function isValidEmailEndpointUrl(url: string): boolean {
  const clean = url.trim();
  if (!clean || clean.length > 400) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.toLowerCase() === 'script.google.com') return false;
    if (parsed.protocol === 'https:') return Boolean(parsed.hostname);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const ENV_RECEIPT_SCRIPT_URL = (import.meta.env.VITE_RECEIPT_SCRIPT_URL || '').trim();

export const DEFAULT_RECEIPT_SCRIPT_URL = isValidEmailEndpointUrl(ENV_RECEIPT_SCRIPT_URL)
  ? ENV_RECEIPT_SCRIPT_URL
  : DEFAULT_VPS_EMAIL_ENDPOINT;

export interface ReceiptOrderPayload {
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  customerEmail?: string;
  items: {
    menu: {
      name: string;
      price: number;
    };
    quantity: number;
    selectedOption?: string;
    notes?: string;
  }[];
  total: number;
  time: string;
  paymentMethod: string;
  notes?: string;
}

export interface EmailReceiptResult {
  ok: boolean;
  status: 'sent' | 'not_configured' | 'invalid_email' | 'error';
  message: string;
}

const formatRupiah = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

export function getReceiptScriptUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(RECEIPT_SCRIPT_STORAGE_KEY);
      if (stored && isValidEmailEndpointUrl(stored)) {
        return stored.trim();
      }
    } catch {
      // ignore storage error
    }
  }
  return DEFAULT_RECEIPT_SCRIPT_URL.trim();
}

export function saveReceiptScriptUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = url.trim();
    if (!clean) {
      localStorage.removeItem(RECEIPT_SCRIPT_STORAGE_KEY);
    } else {
      localStorage.setItem(RECEIPT_SCRIPT_STORAGE_KEY, clean);
    }
  } catch (e) {
    console.warn('Failed to save receipt script URL:', e);
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildReceiptEmailContent(order: ReceiptOrderPayload): {
  subject: string;
  htmlBody: string;
  textBody: string;
} {
  const subject = `Struk Pembayaran ${order.orderNumber} - Legend Resto 'N Music Lounge (${order.tableNumber})`;

  const itemRowsHtml = order.items
    .map((it) => {
      const subtotal = formatRupiah(it.menu.price * it.quantity);
      const optionHtml = it.selectedOption
        ? `<div style="font-size:12px;color:#b45309;margin-top:2px;">Varian: ${escapeHtml(it.selectedOption)}</div>`
        : '';
      const noteHtml = it.notes
        ? `<div style="font-size:12px;color:#6b7280;font-style:italic;margin-top:2px;">Catatan: "${escapeHtml(it.notes)}"</div>`
        : '';

      return `
        <tr>
          <td style="padding:10px 0;border-bottom:1px dashed #e5e7eb;vertical-align:top;">
            <div style="font-weight:700;color:#111827;font-size:14px;">${it.quantity}x ${escapeHtml(it.menu.name)}</div>
            ${optionHtml}
            ${noteHtml}
          </td>
          <td style="padding:10px 0;border-bottom:1px dashed #e5e7eb;text-align:right;font-weight:700;color:#111827;font-size:14px;white-space:nowrap;vertical-align:top;">
            ${escapeHtml(subtotal)}
          </td>
        </tr>
      `;
    })
    .join('');

  const orderNotesHtml = order.notes
    ? `
      <div style="margin:16px 0;padding:12px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:13px;color:#92400e;">
        <strong>Catatan Pesanan:</strong><br />
        "${escapeHtml(order.notes)}"
      </div>
    `
    : '';

  const htmlBody = `
    <div style="background:#f3f4f6;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 16px rgba(0,0,0,0.06);">
        <div style="background:#171717;padding:22px 24px;text-align:center;border-bottom:3px solid #f59e0b;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#fbbf24;font-weight:700;">E-Receipt Resmi · ${escapeHtml(RESTO_INFO.tagline)}</div>
          <h1 style="margin:6px 0 6px;font-size:19px;color:#ffffff;letter-spacing:0.5px;">${escapeHtml(RESTO_INFO.name)}</h1>
          <p style="margin:0;font-size:11.5px;color:#d4d4d4;line-height:1.45;">
            ${escapeHtml(RESTO_INFO.address)}<br />
            Telp: ${escapeHtml(RESTO_INFO.phone)} · IG: ${escapeHtml(RESTO_INFO.instagram)}
          </p>
        </div>

        <div style="padding:20px 24px;">
          <table style="width:100%;border-collapse:collapse;font-size:13px;color:#374151;margin-bottom:14px;">
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Nomor Tiket</td>
              <td style="padding:4px 0;text-align:right;font-weight:800;color:#d97706;">${escapeHtml(order.orderNumber)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Nomor Meja</td>
              <td style="padding:4px 0;text-align:right;font-weight:700;color:#111827;">${escapeHtml(order.tableNumber)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Nama Pemesan</td>
              <td style="padding:4px 0;text-align:right;font-weight:700;color:#111827;">${escapeHtml(order.customerName)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Waktu Pesan</td>
              <td style="padding:4px 0;text-align:right;color:#111827;">${escapeHtml(order.time)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Metode Pembayaran</td>
              <td style="padding:4px 0;text-align:right;font-weight:700;color:#111827;">${escapeHtml(order.paymentMethod)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#6b7280;">Status Pembayaran</td>
              <td style="padding:4px 0;text-align:right;font-weight:800;color:#059669;">LUNAS (Terkonfirmasi Kasir)</td>
            </tr>
          </table>

          <div style="border-top:2px solid #f3f4f6;padding-top:8px;">
            <table style="width:100%;border-collapse:collapse;">
              ${itemRowsHtml}
            </table>
          </div>

          ${orderNotesHtml}

          <div style="margin-top:16px;padding:14px 16px;background:#171717;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
            <table style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="color:#d4d4d4;font-size:13px;font-weight:700;">TOTAL PEMBAYARAN</td>
                <td style="text-align:right;color:#fbbf24;font-size:18px;font-weight:800;">${escapeHtml(formatRupiah(order.total))}</td>
              </tr>
            </table>
          </div>

          <p style="margin:18px 0 0;text-align:center;font-size:12px;color:#6b7280;line-height:1.55;">
            Terima kasih telah berkunjung ke <strong>${escapeHtml(RESTO_INFO.name)}</strong>.<br />
            Jam Buka: ${escapeHtml(RESTO_INFO.hours)}<br />
            Simpan email ini sebagai bukti transaksi resmi Anda.
          </p>
        </div>
      </div>
    </div>
  `;

  const itemsText = order.items
    .map(
      (it) =>
        `- ${it.quantity}x ${it.menu.name}${it.selectedOption ? ` (${it.selectedOption})` : ''}: ${formatRupiah(
          it.menu.price * it.quantity
        )}`
    )
    .join('\n');

  const textBody = [
    `STRUK PEMBAYARAN RESMI - ${RESTO_INFO.name}`,
    RESTO_INFO.address,
    `Telp: ${RESTO_INFO.phone} | IG: ${RESTO_INFO.instagram}`,
    `Jam Buka: ${RESTO_INFO.hours}`,
    '================================================',
    `No. Tiket : ${order.orderNumber}`,
    `Meja      : ${order.tableNumber}`,
    `Pemesan   : ${order.customerName}`,
    `Waktu     : ${order.time}`,
    `Metode    : ${order.paymentMethod}`,
    `Status    : LUNAS (Terkonfirmasi Kasir)`,
    '------------------------------------------------',
    itemsText,
    order.notes ? `\nCatatan: "${order.notes}"` : '',
    '------------------------------------------------',
    `TOTAL BAYAR: ${formatRupiah(order.total)}`,
    '================================================',
    `Terima kasih atas kunjungan Anda di ${RESTO_INFO.name}!`,
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, htmlBody, textBody };
}

export async function sendReceiptViaAppsScript(
  order: ReceiptOrderPayload,
  overrideScriptUrl?: string
): Promise<EmailReceiptResult> {
  const to = (order.customerEmail || '').trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return {
      ok: false,
      status: 'invalid_email',
      message: 'Alamat email pelanggan tidak valid.',
    };
  }

  const scriptUrl = (overrideScriptUrl ?? getReceiptScriptUrl()).trim();
  if (!scriptUrl) {
    return {
      ok: false,
      status: 'not_configured',
      message:
        'URL endpoint email SMTP/Brevo VPS belum diatur. Buka Super Admin > Pengaturan untuk menghubungkannya.',
    };
  }

  if (!isValidEmailEndpointUrl(scriptUrl)) {
    return {
      ok: false,
      status: 'error',
      message:
        'Format URL harus berupa endpoint HTTPS backend SMTP/Brevo yang valid (mis. https://api.legendrestolounge.my.id/email/send-receipt).',
    };
  }

  const { subject, htmlBody, textBody } = buildReceiptEmailContent(order);

  const payload = {
    to,
    subject,
    htmlBody,
    textBody,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    customerName: order.customerName,
    totalFormatted: formatRupiah(order.total),
    paymentMethod: order.paymentMethod,
    time: order.time,
  };

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText);
      if (parsed.ok || (response.ok && parsed.success)) {
        return {
          ok: true,
          status: 'sent',
          message: parsed.message || `Struk berhasil dikirim ke ${to}`,
        };
      }
      return {
        ok: false,
        status: 'error',
        message:
          parsed.error ||
          parsed.message ||
          'Server SMTP/Brevo menolak pengiriman email.',
      };
    } catch {
      if (response.ok) {
        return {
          ok: true,
          status: 'sent',
          message: `Struk berhasil dikirim ke ${to}`,
        };
      }
      return {
        ok: false,
        status: 'error',
        message: `Server email mengembalikan HTTP ${response.status}.`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message:
        'Gagal terhubung ke endpoint SMTP/Brevo VPS (pastikan server aktif, HTTPS valid, dan CORS mengizinkan domain resto).' +
        (err instanceof Error && err.message ? ` (${err.message})` : ''),
    };
  }
}

export const VPS_SMTP_BREVO_HANDLER_CODE = `// Jalankan di VPS Node.js (npm install express cors nodemailer)
// Simpan SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM di file .env VPS (JANGAN di frontend)
// Contoh Brevo (gratis 300 email/hari): SMTP_HOST=smtp-relay.brevo.com, SMTP_PORT=587
// Contoh SMTP Domain Sendiri (cPanel/Zoho/Hostinger): sesuaikan host & port 465/587

import express from 'express';
import cors from 'cors';
import nodemailer from 'nodemailer';

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: '1mb' }));

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

app.post('/email/send-receipt', async (req, res) => {
  try {
    const { to, subject, htmlBody, textBody } = req.body || {};
    if (!to || !subject) {
      return res.status(400).json({ ok: false, error: 'Email tujuan atau subjek kosong.' });
    }
    await transporter.sendMail({
      from: process.env.SMTP_FROM || '"Legend Resto \'N Music Lounge" <struk@domainanda.com>',
      to: String(to).trim(),
      subject: String(subject),
      html: htmlBody || '',
      text: textBody || '',
    });
    res.json({ ok: true, message: 'E-Receipt terkirim ke ' + to });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Gagal mengirim email SMTP.' });
  }
});

app.listen(4000, '127.0.0.1', () => console.log('Mailer VPS aktif di port 4000'));`;
