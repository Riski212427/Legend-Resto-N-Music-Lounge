import { RESTO_INFO } from '../data/restoInfo';

export const WA_CONFIG_STORAGE_KEY = 'legend_wa_cloud_config';

export interface WhatsappCloudConfig {
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  languageCode: string;
  webhookRelayUrl: string;
}

export interface WhatsappReceiptPayload {
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  customerWhatsapp?: string;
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

export interface WhatsappReceiptResult {
  ok: boolean;
  status: 'sent' | 'not_configured' | 'invalid_number' | 'error';
  message: string;
}

const DEFAULT_WA_CONFIG: WhatsappCloudConfig = {
  phoneNumberId: (import.meta.env.VITE_WA_PHONE_NUMBER_ID || '').trim(),
  accessToken: (import.meta.env.VITE_WA_ACCESS_TOKEN || '').trim(),
  templateName: (import.meta.env.VITE_WA_TEMPLATE_NAME || 'struk_pembayaran').trim(),
  languageCode: (import.meta.env.VITE_WA_LANGUAGE_CODE || 'id').trim(),
  webhookRelayUrl: (import.meta.env.VITE_WA_WEBHOOK_URL || '').trim(),
};

const formatRupiah = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

export function normalizeWhatsappNumber(raw: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function isValidWhatsappNumber(raw: string): boolean {
  const normalized = normalizeWhatsappNumber(raw);
  return /^62[0-9]{8,13}$/.test(normalized) || /^[1-9][0-9]{8,14}$/.test(normalized);
}

export function formatWhatsappDisplay(raw?: string): string {
  const normalized = normalizeWhatsappNumber(raw || '');
  if (!normalized) return '';
  if (normalized.startsWith('62')) {
    return `+${normalized}`;
  }
  return `+${normalized}`;
}

export function getWhatsappCloudConfig(): WhatsappCloudConfig {
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(WA_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WhatsappCloudConfig>;
        return {
          phoneNumberId: (parsed.phoneNumberId ?? DEFAULT_WA_CONFIG.phoneNumberId).trim(),
          accessToken: (parsed.accessToken ?? DEFAULT_WA_CONFIG.accessToken).trim(),
          templateName: (parsed.templateName || DEFAULT_WA_CONFIG.templateName || 'struk_pembayaran').trim(),
          languageCode: (parsed.languageCode || DEFAULT_WA_CONFIG.languageCode || 'id').trim(),
          webhookRelayUrl: (parsed.webhookRelayUrl ?? DEFAULT_WA_CONFIG.webhookRelayUrl).trim(),
        };
      }
    } catch {
      // ignore storage error
    }
  }
  return { ...DEFAULT_WA_CONFIG };
}

export function saveWhatsappCloudConfig(config: WhatsappCloudConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const clean: WhatsappCloudConfig = {
      phoneNumberId: config.phoneNumberId.trim(),
      accessToken: config.accessToken.trim(),
      templateName: config.templateName.trim() || 'struk_pembayaran',
      languageCode: config.languageCode.trim() || 'id',
      webhookRelayUrl: config.webhookRelayUrl.trim(),
    };
    localStorage.setItem(WA_CONFIG_STORAGE_KEY, JSON.stringify(clean));
  } catch (e) {
    console.warn('Failed to save WhatsApp Cloud config:', e);
  }
}

export function isWhatsappCloudConfigured(config?: WhatsappCloudConfig): boolean {
  const cfg = config || getWhatsappCloudConfig();
  const hasDirectMeta = Boolean(cfg.phoneNumberId && cfg.accessToken && cfg.templateName);
  const hasRelay = Boolean(cfg.webhookRelayUrl && /^https?:\/\/.+/i.test(cfg.webhookRelayUrl));
  return hasDirectMeta || hasRelay;
}

// Meta Cloud API rejects newlines, tabs, and >4 consecutive spaces in template body parameters.
function sanitizeTemplateParam(value: string, maxLen = 900): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen) || '-';
}

export function buildWhatsappReceiptText(order: WhatsappReceiptPayload): string {
  const itemsText = order.items
    .map(
      (it) =>
        `• ${it.quantity}x ${it.menu.name}${it.selectedOption ? ` (${it.selectedOption})` : ''} = ${formatRupiah(
          it.menu.price * it.quantity
        )}`
    )
    .join('\n');

  return [
    `*STRUK PEMBAYARAN RESMI*`,
    `*${RESTO_INFO.name}*`,
    RESTO_INFO.shortAddress,
    '--------------------------------',
    `No. Tiket : ${order.orderNumber}`,
    `Meja      : ${order.tableNumber}`,
    `Pemesan   : ${order.customerName}`,
    `Waktu     : ${order.time}`,
    `Metode    : ${order.paymentMethod}`,
    `Status    : *LUNAS (Terkonfirmasi Kasir)*`,
    '--------------------------------',
    itemsText,
    order.notes ? `Catatan: "${order.notes}"` : '',
    '--------------------------------',
    `*TOTAL BAYAR: ${formatRupiah(order.total)}*`,
    '',
    `Terima kasih atas kunjungan Anda di ${RESTO_INFO.name}!`,
    `IG: ${RESTO_INFO.instagram}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildWhatsappClickToChatUrl(order: WhatsappReceiptPayload): string | null {
  const to = normalizeWhatsappNumber(order.customerWhatsapp || '');
  if (!to || !isValidWhatsappNumber(to)) return null;
  const text = buildWhatsappReceiptText(order);
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export async function sendReceiptViaWhatsappCloud(
  order: WhatsappReceiptPayload,
  overrideConfig?: WhatsappCloudConfig
): Promise<WhatsappReceiptResult> {
  const to = normalizeWhatsappNumber(order.customerWhatsapp || '');
  if (!to || !isValidWhatsappNumber(to)) {
    return {
      ok: false,
      status: 'invalid_number',
      message: 'Nomor WhatsApp pelanggan tidak valid atau belum diisi.',
    };
  }

  const cfg = overrideConfig || getWhatsappCloudConfig();
  if (!isWhatsappCloudConfigured(cfg)) {
    return {
      ok: false,
      status: 'not_configured',
      message:
        'Meta WhatsApp Cloud API belum diatur. Buka Super Admin > Pengaturan untuk mengisi Phone Number ID & Access Token.',
    };
  }

  const itemsSummary = sanitizeTemplateParam(
    order.items
      .map(
        (it) =>
          `${it.quantity}x ${it.menu.name}${it.selectedOption ? ` (${it.selectedOption})` : ''} (${formatRupiah(
            it.menu.price * it.quantity
          )})`
      )
      .join(', '),
    700
  );

  const metaTemplatePayload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: cfg.templateName || 'struk_pembayaran',
      language: {
        code: cfg.languageCode || 'id',
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: sanitizeTemplateParam(order.customerName, 120) },
            { type: 'text', text: sanitizeTemplateParam(order.orderNumber, 60) },
            { type: 'text', text: sanitizeTemplateParam(order.tableNumber, 40) },
            { type: 'text', text: sanitizeTemplateParam(formatRupiah(order.total), 60) },
            { type: 'text', text: sanitizeTemplateParam(`${order.paymentMethod} - LUNAS`, 80) },
            { type: 'text', text: itemsSummary },
          ],
        },
      ],
    },
  };

  // Mode 1: Jika tersedia Webhook / Backend Relay URL (disarankan untuk production dengan server/VPS)
  if (cfg.webhookRelayUrl && /^https?:\/\/.+/i.test(cfg.webhookRelayUrl)) {
    try {
      const relayPayload = {
        to,
        orderNumber: order.orderNumber,
        tableNumber: order.tableNumber,
        customerName: order.customerName,
        total: order.total,
        totalFormatted: formatRupiah(order.total),
        paymentMethod: order.paymentMethod,
        time: order.time,
        itemsSummary,
        textBody: buildWhatsappReceiptText(order),
        templateName: cfg.templateName || 'struk_pembayaran',
        languageCode: cfg.languageCode || 'id',
        metaPayload: metaTemplatePayload,
      };

      const isAppsScript = /script\.google\.com\/macros\/s\//i.test(cfg.webhookRelayUrl);
      const response = await fetch(cfg.webhookRelayUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': isAppsScript ? 'text/plain;charset=utf-8' : 'application/json',
        },
        body: JSON.stringify(relayPayload),
      });

      const rawText = await response.text();
      try {
        const parsed = JSON.parse(rawText);
        if (response.ok && (parsed.ok || parsed.messages)) {
          return {
            ok: true,
            status: 'sent',
            message: parsed.message || `Struk WhatsApp resmi terkirim ke +${to}.`,
          };
        }
        return {
          ok: false,
          status: 'error',
          message: parsed.error?.message || parsed.error || 'Relay server menolak pengiriman WhatsApp.',
        };
      } catch {
        if (response.ok) {
          return {
            ok: true,
            status: 'sent',
            message: `Struk WhatsApp dikirim lewat relay ke +${to}.`,
          };
        }
        return {
          ok: false,
          status: 'error',
          message: `Server relay mengembalikan status ${response.status}.`,
        };
      }
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message:
          'Gagal menghubungi URL Relay / Backend WhatsApp.' +
          (err instanceof Error && err.message ? ` (${err.message})` : ''),
      };
    }
  }

  // Mode 2: Langsung ke Meta WhatsApp Business Cloud API (Graph API v21.0)
  try {
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metaTemplatePayload),
    });

    const data = await response.json();
    if (response.ok && Array.isArray(data?.messages) && data.messages.length > 0) {
      return {
        ok: true,
        status: 'sent',
        message: `Struk WhatsApp resmi terkirim otomatis ke +${to} (ID: ${data.messages[0].id}).`,
      };
    }

    const metaErrMsg =
      data?.error?.error_user_msg ||
      data?.error?.message ||
      `Meta Graph API mengembalikan status ${response.status}.`;
    return {
      ok: false,
      status: 'error',
      message: `Gagal kirim WhatsApp Cloud API: ${metaErrMsg}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message:
        'Gagal terhubung ke Meta WhatsApp Cloud API.' +
        (err instanceof Error && err.message ? ` (${err.message})` : ''),
    };
  }
}

export const META_WA_UTILITY_TEMPLATE_GUIDE = `Nama Template : struk_pembayaran
Kategori      : UTILITY (Transaksional / Struk)
Bahasa        : Indonesian (id)

Isi Body Template (6 Parameter):
Halo {{1}}, pembayaran pesanan Anda di Legend Resto 'N Music Lounge telah *LUNAS*.

No. Tiket : {{2}}
Meja      : {{3}}
Total     : {{4}}
Metode    : {{5}}
Menu      : {{6}}

Terima kasih atas kunjungan Anda! Simpan pesan ini sebagai bukti pembayaran resmi.`;
