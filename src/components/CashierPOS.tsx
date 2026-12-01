import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Printer,
  CheckCircle2,
  Clock,
  Flame,
  Search,
  RefreshCw,
  ArrowLeft,
  DollarSign,
  AlertCircle,
  Coffee,
  Check,
  X,
  Volume2,
  VolumeX,
  CreditCard,
  Banknote,
  Users,
  Star,
  MessageSquareQuote,
  Copy,
  LogOut,
  Bell,
  BellOff,
  BellRing,
  Crown,
  Sun,
  Moon,
  Mail,
  Lock,
  Phone,
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { OrderStore, StoreOrder, OrderStatus } from '../data/orderStore';
import { useTheme } from '../utils/theme';
import { printHtmlContent } from '../utils/printHelper';
import { RESTO_INFO, isQrisPayment } from '../data/restoInfo';
import { BrandLogo } from './BrandLogo';
import { sendReceiptViaAppsScript, saveReceiptScriptUrl } from '../utils/emailReceipt';
import {
  sendReceiptViaWhatsappCloud,
  formatWhatsappDisplay,
  buildWhatsappClickToChatUrl,
  saveWhatsappCloudConfig,
} from '../utils/whatsappReceipt';
import { downloadReceiptPdf } from '../utils/receiptPdf';
import { subscribeIntegrationSettings } from '../utils/storeConfigSync';
import {
  canSendEmailReceipt,
  canSendWhatsappReceipt,
  createEmptyMetric,
  getCachedUsageLimits,
  getDailyPeriodKey,
  recordReceiptUsageEvent,
  subscribeCurrentUsageMetrics,
  subscribeUsageLimits,
  UsageLimitsConfig,
  UsageMetricSnapshot,
} from '../utils/usageMonitor';

interface CashierPOSProps {
  onBackToCustomer: () => void;
  onLogout?: () => void;
}

const ALL_TABLES = [
  'Meja 01', 'Meja 02', 'Meja 03', 'Meja 04', 'Meja 05',
  'Meja 06', 'Meja 07', 'Meja 08', 'Meja 09', 'Meja 10',
  'Meja 11', 'Meja 12', 'Meja 13',
];

const formatRupiah = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

// Realistic dual-stage restaurant service bell chime (Dining Service Ding-Dong)
function playOrderChime() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle'; // Richer overtones for bell resonance
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration);
    };

    // First strike: High crystal bell (E6 ~1318 Hz + overtone B5 ~988 Hz)
    playTone(1318.5, now, 0.45, 0.35);
    playTone(987.8, now, 0.5, 0.2);

    // Second strike: Warm reverberating follow-up (A5 ~880 Hz + C#6 ~1108 Hz + low body)
    playTone(1108.7, now + 0.14, 0.65, 0.4);
    playTone(880.0, now + 0.14, 0.8, 0.25);
    playTone(440.0, now + 0.14, 0.9, 0.15);
  } catch (err) {
    console.warn('Audio chime playback error:', err);
  }
}

export const CashierPOS: React.FC<CashierPOSProps> = ({
  onBackToCustomer,
  onLogout,
}) => {
  const { theme, isDark, toggleTheme } = useTheme();
  const [orders, setOrders] = useState<StoreOrder[]>(() => OrderStore.getOrders());
  const [activeTab, setActiveTab] = useState<'antrean' | 'denah' | 'laporan'>('antrean');
  const [statusFilter, setStatusFilter] = useState<'semua' | OrderStatus | 'qris_pending'>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState('');
  const [selectedReceiptOrder, setSelectedReceiptOrder] = useState<StoreOrder | null>(null);
  const [selectedKotOrder, setSelectedKotOrder] = useState<StoreOrder | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [posToast, setPosToast] = useState<string | null>(null);
  const [sendingReceiptId, setSendingReceiptId] = useState<string | null>(null);
  const [sendingWhatsappId, setSendingWhatsappId] = useState<string | null>(null);
  const [usageLimits, setUsageLimits] = useState<UsageLimitsConfig>(() => getCachedUsageLimits());
  const [todayUsage, setTodayUsage] = useState<UsageMetricSnapshot>(() =>
    createEmptyMetric(getDailyPeriodKey(), 'daily')
  );
  const posToastTimerRef = useRef<any>(null);

  const showPosToast = (msg: string) => {
    setPosToast(msg);
    if (posToastTimerRef.current) clearTimeout(posToastTimerRef.current);
    posToastTimerRef.current = setTimeout(() => {
      setPosToast(null);
    }, 3500);
  };
  
  // Browser Notification & Alert States
  const [browserNotificationPerm, setBrowserNotificationPerm] = useState<NotificationPermission | 'unsupported'>('default');
  const [incomingOrderAlert, setIncomingOrderAlert] = useState<StoreOrder | null>(null);
  const bannerTimerRef = useRef<any>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const notifiedOrderIdsRef = useRef<Set<string>>(new Set());

  const triggerNewOrderNotification = (newOrder: StoreOrder) => {
    if (notifiedOrderIdsRef.current.has(newOrder.id)) return;
    notifiedOrderIdsRef.current.add(newOrder.id);
    knownOrderIdsRef.current.add(newOrder.id);

    // 1. Play kitchen bell chime
    if (soundEnabledRef.current) {
      playOrderChime();
    }

    // 2. Trigger browser notification if allowed
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        const notif = new Notification(`Pesanan Baru: ${newOrder.tableNumber}!`, {
          body: `${newOrder.customerName} memesan ${newOrder.items.length} menu (${formatRupiah(newOrder.total)}). Pembayaran: ${newOrder.paymentMethod}`,
          tag: `legend-order-${newOrder.id}`,
          icon: '/favicon.ico',
        });
        notif.onclick = () => {
          window.focus();
          notif.close();
        };
      } catch (err) {
        console.warn('Browser notification error:', err);
      }
    }

    // 3. In-app floating popup banner
    setIncomingOrderAlert(newOrder);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setIncomingOrderAlert(null);
    }, 8000);
  };

  const handleRequestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      alert('Browser ini tidak mendukung HTML5 Web Notification.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setBrowserNotificationPerm(perm);
      if (perm === 'granted') {
        playOrderChime();
        try {
          const testNotif = new Notification('Notifikasi Kasir Legend Aktif!', {
            body: 'Kasir akan menerima notifikasi desktop setiap kali ada pesanan baru masuk dari Meja 01 - 13.',
            icon: '/favicon.ico',
          });
          testNotif.onclick = () => {
            window.focus();
            testNotif.close();
          };
        } catch {
          // ignore
        }
      }
    } catch (e) {
      console.warn('Request notification permission failed:', e);
    }
  };

  const handleCopyCashierLink = () => {
    try {
      const url = `${window.location.origin}/?mode=kasir`;
      navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // fallback
    }
  };

  // Live Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleDateString('id-ID', {
          weekday: 'long',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }) +
          ' · ' +
          now.toLocaleTimeString('id-ID') +
          ' WIB'
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Real-time Firestore order monitoring + integration settings sync
  useEffect(() => {
    const currentOrders = OrderStore.getOrders();
    currentOrders.forEach((o) => {
      knownOrderIdsRef.current.add(o.id);
    });

    const unsubStaffOrders = OrderStore.subscribeStaffOrders(
      (updatedOrders) => {
        setOrders(updatedOrders);
      },
      (newOrder) => {
        triggerNewOrderNotification(newOrder);
      }
    );

    const unsubIntegration = subscribeIntegrationSettings((settings) => {
      if (settings.receiptScriptUrl) {
        saveReceiptScriptUrl(settings.receiptScriptUrl);
      }
      if (settings.waConfig) {
        saveWhatsappCloudConfig(settings.waConfig);
      }
    });

    const unsubLimits = subscribeUsageLimits((limits) => {
      setUsageLimits(limits);
    });

    const unsubMetrics = subscribeCurrentUsageMetrics(({ today }) => {
      setTodayUsage(today);
    });

    return () => {
      unsubStaffOrders();
      unsubIntegration();
      unsubLimits();
      unsubMetrics();
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      const matchStatus =
        statusFilter === 'semua'
          ? true
          : statusFilter === 'qris_pending'
          ? isQrisPayment(ord.paymentMethod) && !ord.isPaid && ord.status !== 'batal'
          : ord.status === statusFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.tableNumber.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        ord.items.some((it) => it.menu.name.toLowerCase().includes(q));
      return matchStatus && matchSearch;
    });
  }, [orders, statusFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const totalOmzet = orders
      .filter((o) => o.status !== 'batal')
      .reduce((sum, o) => sum + o.total, 0);

    const activeOrders = orders.filter((o) => o.status !== 'lunas' && o.status !== 'batal');
    const waitingKitchen = orders.filter((o) => o.status === 'menunggu');
    const qrisPendingCount = orders.filter(
      (o) => isQrisPayment(o.paymentMethod) && !o.isPaid && o.status !== 'batal'
    ).length;

    // Tables occupied
    const occupiedTables = new Set(
      activeOrders.map((o) => o.tableNumber)
    );

    return {
      totalOmzet,
      activeCount: activeOrders.length,
      waitingCount: waitingKitchen.length,
      qrisPendingCount,
      occupiedCount: occupiedTables.size,
    };
  }, [orders]);

  // Customer satisfaction reviews & statistics
  const ratingsList = useMemo(() => {
    return orders
      .filter((o) => o.rating && o.rating.stars > 0)
      .map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        tableNumber: o.tableNumber,
        customerName: o.customerName,
        time: o.time,
        rating: o.rating!,
      }));
  }, [orders]);

  const ratingStats = useMemo(() => {
    if (ratingsList.length === 0) {
      return { avg: 0, count: 0, breakdown: [0, 0, 0, 0, 0] };
    }
    const sum = ratingsList.reduce((acc, r) => acc + r.rating.stars, 0);
    const avg = Number((sum / ratingsList.length).toFixed(1));
    const breakdown = [0, 0, 0, 0, 0]; // 5, 4, 3, 2, 1 stars
    ratingsList.forEach((r) => {
      const starIndex = 5 - r.rating.stars;
      if (starIndex >= 0 && starIndex < 5) {
        breakdown[starIndex]++;
      }
    });
    return { avg, count: ratingsList.length, breakdown };
  }, [ratingsList]);

  const triggerAutoReceiptEmail = async (
    order: StoreOrder,
    reasonPrefix?: string,
    forceResend = false
  ): Promise<string | null> => {
    if (!order.customerEmail) {
      if (reasonPrefix) showPosToast(reasonPrefix);
      return null;
    }
    if (order.receiptEmailSent && !forceResend) {
      if (reasonPrefix) showPosToast(reasonPrefix);
      return null;
    }

    const quotaCheck = canSendEmailReceipt(usageLimits, todayUsage);
    if (!quotaCheck.allowed) {
      const msg = quotaCheck.reason || 'Batas harian Email tercapai.';
      if (forceResend || !order.customerWhatsapp) {
        showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}`);
      }
      return msg;
    }

    setSendingReceiptId(order.id);
    try {
      const res = await sendReceiptViaAppsScript(order);
      if (res.ok) {
        OrderStore.markReceiptSent(order.id);
        void recordReceiptUsageEvent('email_sent');
        const msg = `E-Receipt terkirim ke ${order.customerEmail}`;
        if (forceResend || !order.customerWhatsapp) {
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}.`);
        }
        return msg;
      } else if (res.status === 'not_configured') {
        const msg = 'Email Apps Script belum diatur di Super Admin';
        if (forceResend || !order.customerWhatsapp) {
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}.`);
        }
        return msg;
      } else {
        void recordReceiptUsageEvent('email_failed');
        const msg = `Email gagal: ${res.message}`;
        if (forceResend || !order.customerWhatsapp) {
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}`);
        }
        return msg;
      }
    } finally {
      setSendingReceiptId((curr) => (curr === order.id ? null : curr));
    }
  };

  const triggerAutoReceiptWhatsapp = async (
    order: StoreOrder,
    reasonPrefix?: string,
    forceResend = false
  ): Promise<string | null> => {
    if (!order.customerWhatsapp) {
      return null;
    }
    if (order.receiptWhatsappSent && !forceResend) {
      return null;
    }

    const quotaCheck = canSendWhatsappReceipt(usageLimits, todayUsage);
    if (!quotaCheck.allowed) {
      const msg = quotaCheck.reason || 'Batas harian WhatsApp tercapai.';
      if (forceResend) {
        showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}`);
      }
      return msg;
    }

    setSendingWhatsappId(order.id);
    try {
      const res = await sendReceiptViaWhatsappCloud(order);
      if (res.ok) {
        OrderStore.markWhatsappReceiptSent(order.id);
        void recordReceiptUsageEvent(res.sentAsPdf ? 'wa_pdf_sent' : 'wa_text_sent');
        const msg = res.sentAsPdf
          ? `Struk PDF WA terkirim ke ${formatWhatsappDisplay(order.customerWhatsapp)}`
          : `Struk WA terkirim ke ${formatWhatsappDisplay(order.customerWhatsapp)}`;
        if (forceResend) {
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}.`);
        }
        return msg;
      } else if (res.status === 'not_configured') {
        if (forceResend) {
          const msg = 'Meta WA Cloud API belum diatur di Super Admin';
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}.`);
          return msg;
        }
        return null;
      } else {
        void recordReceiptUsageEvent('wa_failed');
        const msg = `WA Cloud API gagal: ${res.message}`;
        if (forceResend) {
          showPosToast(`${reasonPrefix ? `${reasonPrefix} ` : ''}${msg}`);
        }
        return msg;
      }
    } finally {
      setSendingWhatsappId((curr) => (curr === order.id ? null : curr));
    }
  };

  const triggerAllPaidReceipts = async (order: StoreOrder, reasonPrefix: string) => {
    const [emailStatus, waStatus] = await Promise.all([
      order.customerEmail && !order.receiptEmailSent
        ? triggerAutoReceiptEmail(order, undefined, false)
        : Promise.resolve(null),
      order.customerWhatsapp && !order.receiptWhatsappSent
        ? triggerAutoReceiptWhatsapp(order, undefined, false)
        : Promise.resolve(null),
    ]);

    const parts = [emailStatus, waStatus].filter(Boolean);
    if (parts.length > 0) {
      showPosToast(`${reasonPrefix} ${parts.join(' · ')}.`);
    } else {
      showPosToast(reasonPrefix);
    }
  };

  // Status changers
  const handleUpdateStatus = (id: string, newStatus: OrderStatus) => {
    const target = orders.find((o) => o.id === id);
    const res = OrderStore.updateStatus(id, newStatus);
    if (!res.ok && res.reason) {
      showPosToast(res.reason);
      return false;
    }
    if (newStatus === 'lunas' && target) {
      void triggerAllPaidReceipts(
        { ...target, isPaid: true, status: 'lunas' },
        `Pesanan ${target.orderNumber} LUNAS!`
      );
    }
    return true;
  };

  const handleConfirmQrisPaid = (id: string, orderNumber: string) => {
    const target = orders.find((o) => o.id === id);
    OrderStore.setPaid(id, true);
    if (target) {
      void triggerAllPaidReceipts(
        { ...target, isPaid: true },
        `Pembayaran QRIS ${orderNumber} dikonfirmasi LUNAS!`
      );
    } else {
      showPosToast(`Pembayaran QRIS ${orderNumber} dikonfirmasi LUNAS! Pesanan siap diproses dapur.`);
    }
  };

  const handleTogglePaid = (id: string) => {
    const target = orders.find((o) => o.id === id);
    if (target && (target.status === 'lunas' || target.status === 'batal')) {
      showPosToast('Status pembayaran pesanan yang sudah Lunas atau Batal terkunci.');
      return;
    }
    if (target && isQrisPayment(target.paymentMethod) && target.isPaid && target.status !== 'menunggu') {
      showPosToast('Pesanan QRIS yang sudah diproses dapur tidak dapat diubah kembali menjadi belum bayar.');
      return;
    }
    const becomingPaid = target ? !target.isPaid : false;
    OrderStore.togglePaid(id);
    if (target && becomingPaid) {
      void triggerAllPaidReceipts(
        { ...target, isPaid: true },
        `Pembayaran ${target.orderNumber} dikonfirmasi LUNAS!`
      );
    }
  };

  const handleDelete = (id: string) => {
    if (confirm('Hapus tiket pesanan ini dari antrean kasir?')) {
      OrderStore.deleteOrder(id);
    }
  };

  // Dedicated thermal print functions with full restaurant info & reliable in-DOM isolation
  const handlePrintReceipt = (order: StoreOrder) => {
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
            <span>Tiket:</span>
            <strong>${order.orderNumber}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Meja:</span>
            <strong>${order.tableNumber}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>Pelanggan:</span>
            <span>${order.customerName}</span>
          </div>
          ${
            order.customerEmail
              ? `
          <div style="display: flex; justify-content: space-between;">
            <span>E-Receipt:</span>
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
        </div>

        <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px;">
          ${itemsRows}
        </div>

        ${
          order.notes
            ? `
          <div style="border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px; font-size: 10px;">
            <div style="font-weight: bold;">Catatan Khusus Meja:</div>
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
          <div style="display: flex; justify-content: space-between; font-size: 10px; margin-top: 3px;">
            <span>Status Pembayaran:</span>
            <strong>${order.isPaid ? 'LUNAS' : 'MENUNGGU KASIR'}</strong>
          </div>
        </div>

        <div style="text-align: center; font-size: 10px; margin-top: 8px;">
          <div style="font-weight: bold;">TERIMA KASIH ATAS KUNJUNGAN ANDA</div>
          <div style="color: #444; margin-top: 2px;">Jam Buka: ${RESTO_INFO.hours}</div>
          <div style="color: #444; margin-top: 2px;">Nikmati santapan &amp; alunan musik di Legend Lounge</div>
        </div>
      </div>
    `;

    printHtmlContent(`Struk_${order.orderNumber}_${order.tableNumber}`, html);
  };

  const handlePrintKOT = (order: StoreOrder) => {
    const kotItems = order.items
      .map(
        (it) => `
        <div style="margin-bottom: 8px; border-bottom: 1px dotted #888; padding-bottom: 4px;">
          <div style="display: flex; align-items: baseline; font-size: 14px; font-weight: 900;">
            <span style="display: inline-block; background: #000; color: #fff; padding: 1px 6px; border-radius: 4px; margin-right: 6px;">${it.quantity}X</span>
            <span style="text-transform: uppercase;">${it.menu.name}</span>
          </div>
          ${it.selectedOption ? `<div style="margin-left: 28px; font-size: 11px; font-weight: bold;">▶ Opsi: ${it.selectedOption}</div>` : ''}
          ${it.notes ? `<div style="margin-left: 28px; font-size: 11px; font-weight: bold; background: #fee2e2; color: #991b1b; padding: 2px 4px; border-left: 3px solid #dc2626; margin-top: 2px;">KOKI NOTE: "${it.notes}"</div>` : ''}
        </div>
      `
      )
      .join('');

    const html = `
      <div style="width: 100%; max-width: 80mm; margin: 0 auto; font-family: 'Courier New', Courier, monospace; font-size: 12px; line-height: 1.35; color: #000; padding: 6px; background: #fff;">
        <div style="text-align: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px;">
          <div style="display: inline-block; background: #000; color: #fff; font-weight: 900; font-size: 12px; padding: 2px 8px; border-radius: 4px; letter-spacing: 2px; text-transform: uppercase;">*** TIKET DAPUR (KOT) ***</div>
          <div style="font-size: 26px; font-weight: 900; margin: 8px 0; background: #fef08a; color: #000; padding: 4px; border: 2px solid #000; border-radius: 8px;">${order.tableNumber}</div>
          <div style="font-size: 11px; font-weight: bold;">
            <div>No. Tiket : ${order.orderNumber}</div>
            <div>Waktu : ${order.time} · Tamu : ${order.customerName}</div>
          </div>
        </div>

        <div style="border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px;">
          ${kotItems}
        </div>

        ${
          order.notes
            ? `
          <div style="border: 2px solid #000; background: #fef3c7; padding: 6px; border-radius: 6px; margin-bottom: 8px;">
            <div style="font-weight: 900; font-size: 11px; text-transform: uppercase;">INSTRUKSI MEJA / CATATAN KHUSUS:</div>
            <div style="font-weight: bold; font-size: 12px; margin-top: 3px; background: #fff; padding: 4px; border: 1px solid #d97706; border-radius: 4px;">"${order.notes}"</div>
          </div>
        `
            : ''
        }

        <div style="text-align: center; font-size: 10px; font-weight: bold;">
          <div style="font-size: 11px; text-transform: uppercase;">JEPIT PADA NAMPAN PESANAN</div>
          <div style="color: #444; font-weight: normal; margin-top: 2px;">Harap hidangkan panas & tepat waktu</div>
        </div>
      </div>
    `;

    printHtmlContent(`KOT_${order.tableNumber}_${order.orderNumber}`, html);
  };

  return (
    <div
      className={`min-h-screen flex flex-col font-sans selection:bg-amber-500 selection:text-neutral-950 transition-colors duration-200 ${
        isDark ? 'bg-neutral-950 text-neutral-100' : 'bg-neutral-100 text-neutral-900'
      }`}
    >
      {/* Top Bar Kasir */}
      <header
        className={`sticky top-0 z-40 backdrop-blur-md border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg transition-colors duration-200 ${
          isDark
            ? 'bg-neutral-900/95 border-amber-500/20 text-neutral-100'
            : 'bg-white/95 border-amber-500/30 text-neutral-900'
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToCustomer}
            className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border-neutral-700'
                : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border-neutral-300'
            }`}
            title="Kembali ke Tampilan Tamu Meja"
          >
            <ArrowLeft className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
            <span className="hidden sm:inline">Layar Meja Pelanggan</span>
          </button>

          <div className={`h-6 w-px hidden sm:block ${isDark ? 'bg-neutral-800' : 'bg-neutral-300'}`} />

          <div>
            <div className="flex items-center gap-2">
              <BrandLogo size="sm" />
              <span
                className={`px-2 py-0.5 border text-[10px] font-extrabold rounded-md uppercase tracking-wider ${
                  isDark
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-amber-100 border-amber-300 text-amber-900'
                }`}
              >
                POS Kasir & KDS
              </span>
            </div>
            <div className={`flex items-center gap-2 text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              <span className={`inline-flex items-center gap-1 font-semibold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                <span className={`w-2 h-2 rounded-full animate-pulse ${isDark ? 'bg-emerald-400' : 'bg-emerald-600'}`} />
                Live Sync (13 Meja)
              </span>
              <span className={isDark ? 'text-neutral-600' : 'text-neutral-400'}>·</span>
              <span className={`hidden md:inline ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>{currentTime}</span>
            </div>
          </div>
        </div>

        {/* Right Tools */}
        <div className="flex items-center gap-2">
          {/* Copy Direct Cashier URL button */}
          <button
            type="button"
            onClick={handleCopyCashierLink}
            className={`p-2 rounded-xl border transition-all flex items-center gap-1.5 text-xs font-semibold active:scale-95 shadow-sm cursor-pointer ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-300 border-neutral-700/80'
                : 'bg-neutral-100 hover:bg-neutral-200 text-amber-800 border-neutral-300'
            }`}
            title="Salin tautan akses khusus kasir (?mode=kasir) untuk dibuka di laptop/tablet kasir"
          >
            <Copy className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
            <span className="hidden sm:inline">
              {copiedLink ? 'Link Tersalin! ✓' : 'Salin Link Kasir'}
            </span>
          </button>
          {/* Browser Notification Button */}
          {browserNotificationPerm === 'granted' && (
            <button
              type="button"
              onClick={() => {
                try {
                  const testNotif = new Notification('Notifikasi Browser Kasir Aktif', {
                    body: 'Sistem siap memberitahukan pesanan masuk dari Meja 01 s/d 13 secara real-time.',
                    icon: '/favicon.ico',
                  });
                  testNotif.onclick = () => {
                    window.focus();
                    testNotif.close();
                  };
                } catch {
                  // ignore
                }
                playOrderChime();
              }}
              className={`p-2 rounded-xl border transition-all flex items-center gap-1.5 text-xs font-semibold shadow-xs cursor-pointer ${
                isDark
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
              }`}
              title="Notifikasi Browser Aktif! Klik untuk tes bunyi bel & notifikasi"
            >
              <span className={`w-2 h-2 rounded-full animate-pulse ${isDark ? 'bg-emerald-400' : 'bg-emerald-600'}`} />
              <Bell className={`w-4 h-4 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`} />
              <span className="hidden xl:inline">Notif Browser: ON</span>
            </button>
          )}

          {browserNotificationPerm === 'default' && (
            <button
              type="button"
              onClick={handleRequestNotificationPermission}
              className={`p-2 rounded-xl border transition-all flex items-center gap-1.5 text-xs font-bold animate-pulse shadow-md cursor-pointer ${
                isDark
                  ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/50'
                  : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-400'
              }`}
              title="Klik untuk mengizinkan notifikasi pop-up desktop saat pesanan baru masuk"
            >
              <BellRing className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
              <span className="hidden sm:inline">Izinkan Notif Browser</span>
            </button>
          )}

          {browserNotificationPerm === 'denied' && (
            <button
              type="button"
              onClick={() =>
                alert(
                  'Notifikasi browser sedang diblokir di pengaturan peramban Anda. Silakan klik ikon gembok di sebelah kiri alamat web browser untuk mengizinkan Notifikasi.'
                )
              }
              className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
                isDark
                  ? 'bg-neutral-800 text-neutral-500 border-neutral-700/80'
                  : 'bg-neutral-100 text-neutral-600 border-neutral-300'
              }`}
              title="Izin notifikasi browser diblokir"
            >
              <BellOff className="w-4 h-4" />
              <span className="hidden xl:inline">Notif Diblokir</span>
            </button>
          )}

          {/* Sound Toggle with Bell Test */}
          <div
            className={`flex items-center rounded-xl border p-0.5 shadow-sm ${
              isDark ? 'bg-neutral-800/90 border-neutral-700/80' : 'bg-neutral-100 border-neutral-300'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                soundEnabledRef.current = next;
                if (next) playOrderChime();
              }}
              className={`p-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                soundEnabled
                  ? isDark
                    ? 'bg-amber-500/20 text-amber-300 font-bold'
                    : 'bg-amber-100 text-amber-900 font-bold'
                  : isDark
                  ? 'text-neutral-500 hover:text-neutral-300'
                  : 'text-neutral-500 hover:text-neutral-800'
              }`}
              title={soundEnabled ? 'Bel suara aktif. Klik untuk mute' : 'Bel suara mati. Klik untuk aktifkan'}
            >
              {soundEnabled ? <Volume2 className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} /> : <VolumeX className="w-4 h-4" />}
              <span className="hidden lg:inline">{soundEnabled ? 'Bel ON' : 'Mute'}</span>
            </button>
          </div>

          {/* Theme Toggle Button for Cashier */}
          <button
            type="button"
            onClick={toggleTheme}
            className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95 shadow-sm ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-400 border-neutral-700/80'
                : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border-neutral-300'
            }`}
            title={isDark ? 'Beralih ke Mode Terang (Light Mode)' : 'Beralih ke Mode Gelap (Dark Mode)'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-neutral-700" />}
            <span className="hidden xl:inline">{isDark ? 'Light' : 'Dark'}</span>
          </button>

          {onLogout && (
            <button
              type="button"
              onClick={() => onLogout()}
              className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95 ${
                isDark
                  ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300'
              }`}
              title="Kunci & Keluar dari Layar Kasir"
            >
              <LogOut className={`w-4 h-4 ${isDark ? 'text-rose-400' : 'text-rose-600'}`} />
              <span className="hidden md:inline">Kunci / Keluar</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-5 space-y-5">
        {/* Real-Time Floating New Order Alert Banner */}
        <AnimatePresence>


          {incomingOrderAlert && (
            <motion.div
              initial={{ opacity: 0, y: -25, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.96 }}
              transition={{ type: 'spring', damping: 22, stiffness: 320 }}
              className="p-4 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 text-neutral-950 rounded-2xl shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-2 border-amber-300 ring-4 ring-amber-500/20"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-neutral-950 text-amber-400 flex items-center justify-center shrink-0 shadow-lg animate-bounce">
                  <BellRing className="w-6 h-6 fill-amber-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-sm uppercase px-2.5 py-0.5 bg-neutral-950 text-amber-300 rounded-lg shadow-sm">
                      {incomingOrderAlert.tableNumber}
                    </span>
                    <strong className="text-base font-extrabold tracking-tight">
                      PESANAN BARU MASUK!
                    </strong>
                    <span className="text-xs font-mono font-bold opacity-85">
                      {incomingOrderAlert.orderNumber}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-neutral-900 mt-1">
                    Pelanggan: <strong className="font-bold">{incomingOrderAlert.customerName}</strong> · Memesan{' '}
                    <strong className="font-bold">{incomingOrderAlert.items.length} Menu</strong> · Total{' '}
                    <strong className="font-mono font-black text-sm">{formatRupiah(incomingOrderAlert.total)}</strong> ({incomingOrderAlert.paymentMethod})
                  </p>
                  {isQrisPayment(incomingOrderAlert.paymentMethod) && !incomingOrderAlert.isPaid && (
                    <div className="mt-1.5 px-2.5 py-1 bg-rose-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>QRIS Online — Cek mutasi &amp; konfirmasi terbayar dulu sebelum diproses dapur</span>
                    </div>
                  )}
                  {incomingOrderAlert.notes && (
                    <div className="mt-1.5 px-2.5 py-1 bg-neutral-950/15 border border-neutral-950/20 rounded-lg text-xs font-bold text-neutral-950 flex items-center gap-1.5">
                      <MessageSquareQuote className="w-3.5 h-3.5 shrink-0 text-neutral-950" />
                      <span>Catatan Khusus: "{incomingOrderAlert.notes}"</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end pt-1 sm:pt-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKotOrder(incomingOrderAlert);
                    setIncomingOrderAlert(null);
                  }}
                  className="px-3.5 py-2 bg-neutral-950 hover:bg-neutral-900 text-amber-300 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                >
                  <UtensilsCrossed className="w-4 h-4 text-amber-400" />
                  <span>Buka KOT Dapur</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIncomingOrderAlert(null)}
                  className="p-2 bg-neutral-950/20 hover:bg-neutral-950/30 text-neutral-950 rounded-xl transition-colors cursor-pointer"
                  title="Tutup Notifikasi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* POS Toast Notification */}
        <AnimatePresence>
          {posToast && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed bottom-6 right-6 z-50 max-w-sm px-4 py-3 rounded-2xl bg-neutral-950 border border-amber-500/50 text-amber-300 text-xs font-bold shadow-2xl flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{posToast}</span>
            </motion.div>
          )}
        </AnimatePresence>
        {/* KPI Banner Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm transition-colors ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              isDark ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' : 'bg-amber-100 text-amber-700 border-amber-300'
            }`}>
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Total Omzet
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                {formatRupiah(stats.totalOmzet)}
              </span>
            </div>
          </div>

          <div className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm transition-colors ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              isDark ? 'bg-rose-500/15 text-rose-400 border-rose-500/30' : 'bg-rose-100 text-rose-700 border-rose-300'
            }`}>
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Menunggu Dapur
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-rose-300' : 'text-rose-700'}`}>
                {stats.waitingCount} Tiket
              </span>
            </div>
          </div>

          <div className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm transition-colors ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              isDark ? 'bg-blue-500/15 text-blue-400 border-blue-500/30' : 'bg-blue-100 text-blue-700 border-blue-300'
            }`}>
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Pesanan Aktif
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-blue-300' : 'text-blue-700'}`}>
                {stats.activeCount} Pesanan
              </span>
            </div>
          </div>

          <div className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm transition-colors ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              isDark ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : 'bg-emerald-100 text-emerald-700 border-emerald-300'
            }`}>
              <Users className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                Meja Terisi
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                {stats.occupiedCount} / 13 Meja
              </span>
            </div>
          </div>
        </div>

        {/* Tab Switcher & Search Bar */}
        <div className={`flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-2 rounded-2xl border transition-colors ${
          isDark ? 'bg-neutral-900/80 border-neutral-800' : 'bg-white border-neutral-200 shadow-xs'
        }`}>
          {/* Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveTab('antrean')}
              className={`relative px-4 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'antrean'
                  ? 'text-neutral-950'
                  : isDark
                  ? 'text-neutral-400 hover:text-neutral-200'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {activeTab === 'antrean' && (
                <motion.div
                  layoutId="activePosTab"
                  transition={{ type: 'spring', damping: 26, stiffness: 360 }}
                  className="absolute inset-0 bg-amber-500 rounded-xl shadow-md"
                />
              )}
              <span className="relative z-10">
                Antrean Pesanan Dapur ({orders.length})
              </span>
            </button>

            <button
              onClick={() => setActiveTab('denah')}
              className={`relative px-4 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'denah'
                  ? 'text-neutral-950'
                  : isDark
                  ? 'text-neutral-400 hover:text-neutral-200'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {activeTab === 'denah' && (
                <motion.div
                  layoutId="activePosTab"
                  transition={{ type: 'spring', damping: 26, stiffness: 360 }}
                  className="absolute inset-0 bg-amber-500 rounded-xl shadow-md"
                />
              )}
              <span className="relative z-10">
                Denah 13 Meja
              </span>
            </button>

            <button
              onClick={() => setActiveTab('laporan')}
              className={`relative px-4 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'laporan'
                  ? 'text-neutral-950'
                  : isDark
                  ? 'text-neutral-400 hover:text-neutral-200'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {activeTab === 'laporan' && (
                <motion.div
                  layoutId="activePosTab"
                  transition={{ type: 'spring', damping: 26, stiffness: 360 }}
                  className="absolute inset-0 bg-amber-500 rounded-xl shadow-md"
                />
              )}
              <span className="relative z-10">
                Rekap Kasir
              </span>
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative flex items-center sm:w-64">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari meja, pemesan, menu..."
              className={`w-full pl-9 pr-3 py-1.5 text-xs border rounded-xl focus:outline-none focus:border-amber-500 transition-colors ${
                isDark
                  ? 'text-neutral-200 bg-neutral-800/90 border-neutral-700 placeholder:text-neutral-500'
                  : 'text-neutral-900 bg-neutral-100 focus:bg-white border-neutral-300 placeholder:text-neutral-400'
              }`}
            />
          </div>
        </div>

        {/* Tab 1: Antrean Pesanan (KDS) */}
        {activeTab === 'antrean' && (
          <div className="space-y-4">
            {/* Status Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar text-xs">
              <span className="text-neutral-500 font-semibold text-[11px] shrink-0">Filter:</span>
              {[
                { id: 'semua', label: 'Semua Status' },
                {
                  id: 'qris_pending',
                  label: `Menunggu Bayar QRIS${stats.qrisPendingCount > 0 ? ` (${stats.qrisPendingCount})` : ''}`,
                },
                { id: 'menunggu', label: 'Menunggu Dapur' },
                { id: 'dimasak', label: 'Sedang Dimasak' },
                { id: 'siap', label: 'Siap Disajikan' },
                { id: 'lunas', label: 'Selesai / Lunas' },
              ].map((st) => (
                <button
                  key={st.id}
                  onClick={() => setStatusFilter(st.id as any)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === st.id
                      ? 'bg-amber-500 text-neutral-950 font-bold'
                      : isDark
                      ? 'bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      : 'bg-white border border-neutral-300 text-neutral-700 hover:text-neutral-900 shadow-2xs'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* Orders Cards Grid */}
            {filteredOrders.length === 0 ? (
              <div className={`py-20 text-center text-neutral-500 rounded-3xl border space-y-2 ${
                isDark ? 'bg-neutral-900/40 border-neutral-800/60' : 'bg-white border-neutral-200 shadow-xs'
              }`}>
                <UtensilsCrossed className={`w-12 h-12 mx-auto stroke-1 ${isDark ? 'text-neutral-600' : 'text-neutral-400'}`} />
                <p className={`text-sm font-semibold ${isDark ? 'text-neutral-300' : 'text-neutral-800'}`}>Tidak ada tiket pesanan</p>
                <p className="text-xs text-neutral-500">
                  Pesanan yang dikirim pelanggan dari meja akan muncul otomatis di sini secara real-time.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <AnimatePresence>
                  {filteredOrders.map((ord) => {
                    const isCompleted = ord.status === 'lunas';
                    const isQrisOrder = isQrisPayment(ord.paymentMethod);
                    const isQrisAwaitingPayment =
                      isQrisOrder && !ord.isPaid && ord.status !== 'batal';
                    return (
                      <motion.div
                        key={ord.id}
                        initial={{ opacity: 0, scale: 0.95, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className={`border rounded-2xl p-4 flex flex-col justify-between shadow-md transition-all ${
                          isDark ? 'bg-neutral-900' : 'bg-white'
                        } ${
                          ord.status === 'menunggu'
                            ? 'border-rose-500/60 shadow-rose-500/5 ring-1 ring-rose-500/30'
                            : ord.status === 'dimasak'
                            ? 'border-amber-500/60 shadow-amber-500/5'
                            : ord.status === 'siap'
                            ? 'border-emerald-500/60 shadow-emerald-500/10'
                            : isDark
                            ? 'border-neutral-800 opacity-75'
                            : 'border-neutral-200 opacity-85'
                        }`}
                      >
                        {/* Header Tiket */}
                        <div className={`pb-3 border-b space-y-2 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className={`text-sm font-black border px-2.5 py-1 rounded-xl ${
                                isDark
                                  ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                                  : 'text-amber-900 bg-amber-100 border-amber-300'
                              }`}>
                                {ord.tableNumber}
                              </span>
                              <span className={`font-mono text-xs font-bold ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                {ord.orderNumber}
                              </span>
                            </div>
                            <span className={`text-[11px] flex items-center gap-1 font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              <Clock className="w-3 h-3 text-neutral-500" />
                              {ord.time}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs">
                            <div className="min-w-0 pr-2">
                              <span className={`font-semibold block truncate ${isDark ? 'text-neutral-300' : 'text-neutral-600'}`}>
                                Pemesan: <strong className={isDark ? 'text-white' : 'text-neutral-900'}>{ord.customerName}</strong>
                              </span>
                              {ord.customerEmail && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span className={`text-[10px] font-mono flex items-center gap-1 truncate max-w-[165px] ${
                                    isDark ? 'text-amber-400' : 'text-amber-700'
                                  }`}>
                                    <Mail className="w-3 h-3 text-amber-500 shrink-0" />
                                    <span className="truncate">{ord.customerEmail}</span>
                                  </span>
                                  {ord.receiptEmailSent ? (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                                      isDark
                                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                        : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    }`}>
                                      Struk Email Terkirim ✓
                                    </span>
                                  ) : ord.isPaid ? (
                                    <button
                                      type="button"
                                      disabled={sendingReceiptId === ord.id}
                                      onClick={() => void triggerAutoReceiptEmail(ord, undefined, true)}
                                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                                        isDark
                                          ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                                          : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800'
                                      }`}
                                    >
                                      {sendingReceiptId === ord.id ? 'Mengirim Struk...' : 'Kirim Struk Email'}
                                    </button>
                                  ) : (
                                    <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border ${
                                      isDark
                                        ? 'bg-neutral-800 border-neutral-700 text-neutral-400'
                                        : 'bg-neutral-100 border-neutral-300 text-neutral-500'
                                    }`}>
                                      Struk menunggu bayar
                                    </span>
                                  )}
                                </div>
                              )}
                              {ord.customerWhatsapp && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span className={`text-[10px] font-mono flex items-center gap-1 truncate max-w-[165px] ${
                                    isDark ? 'text-emerald-400' : 'text-emerald-700'
                                  }`}>
                                    <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                                    <span className="truncate">{formatWhatsappDisplay(ord.customerWhatsapp)}</span>
                                  </span>
                                  {ord.receiptWhatsappSent ? (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                                      isDark
                                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                        : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    }`}>
                                      Struk WA Terkirim ✓
                                    </span>
                                  ) : ord.isPaid ? (
                                    <div className="flex flex-wrap items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={sendingWhatsappId === ord.id}
                                        onClick={() => void triggerAutoReceiptWhatsapp(ord, undefined, true)}
                                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                                          isDark
                                            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                                            : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                                        }`}
                                        title="Kirim struk PDF resmi via Meta WhatsApp Cloud API"
                                      >
                                        {sendingWhatsappId === ord.id ? 'Mengirim WA...' : 'Kirim WA PDF'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          downloadReceiptPdf({
                                            orderNumber: ord.orderNumber,
                                            tableNumber: ord.tableNumber,
                                            customerName: ord.customerName,
                                            items: ord.items,
                                            total: ord.total,
                                            time: ord.time,
                                            paymentMethod: ord.paymentMethod,
                                            notes: ord.notes,
                                            isPaid: ord.isPaid,
                                            status: ord.status,
                                          });
                                          showPosToast(`File PDF struk ${ord.orderNumber} berhasil diunduh!`);
                                        }}
                                        className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border transition-colors flex items-center gap-0.5 cursor-pointer ${
                                          isDark
                                            ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-300'
                                            : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800'
                                        }`}
                                        title="Unduh file struk PDF untuk dikirim manual via WhatsApp"
                                      >
                                        <Download className="w-2.5 h-2.5" />
                                        <span>Unduh PDF</span>
                                      </button>
                                      {buildWhatsappClickToChatUrl(ord) && (
                                        <a
                                          href={buildWhatsappClickToChatUrl(ord) || '#'}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                                            isDark
                                              ? 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300'
                                              : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-700'
                                          }`}
                                          title="Buka chat WA manual ke pelanggan jika Cloud API belum diatur"
                                        >
                                          Buka WA
                                        </a>
                                      )}
                                    </div>
                                  ) : (
                                    <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border ${
                                      isDark
                                        ? 'bg-neutral-800 border-neutral-700 text-neutral-400'
                                        : 'bg-neutral-100 border-neutral-300 text-neutral-500'
                                    }`}>
                                      WA menunggu bayar
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Badge Metode & Toggle */}
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(ord.id)}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 transition-all cursor-pointer shrink-0 ${
                                ord.isPaid
                                  ? isDark
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                    : 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                  : isDark
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                  : 'bg-rose-100 border-rose-300 text-rose-800'
                              }`}
                              title="Klik untuk mengubah status pembayaran"
                            >
                              {ord.isPaid ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>{ord.paymentMethod}</span>
                                </>
                              ) : (
                                <>
                                  <Banknote className="w-3 h-3" />
                                  <span>{ord.paymentMethod}</span>
                                </>
                              )}
                            </button>
                          </div>

                          {/* Elemen UI Status Pembayaran (Anti-proses sebelum QRIS lunas) */}
                          <div
                            className={`px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${
                              isQrisOrder
                                ? ord.isPaid
                                  ? isDark
                                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                  : isDark
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                  : 'bg-rose-50 border-rose-300 text-rose-900'
                                : ord.isPaid
                                ? isDark
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : isDark
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                : 'bg-amber-50 border-amber-300 text-amber-900'
                            }`}
                          >
                            <span className="font-semibold opacity-85 shrink-0">
                              Status Pembayaran:
                            </span>
                            <span className="font-bold flex items-center gap-1 text-right">
                              {isQrisOrder ? (
                                ord.isPaid ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>QRIS Lunas (Dikonfirmasi Kasir)</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-3.5 h-3.5 shrink-0" />
                                    <span>Belum Lunas (Dapur Terkunci)</span>
                                  </>
                                )
                              ) : ord.isPaid ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>Lunas (Kasir)</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  <span>Belum Bayar (Bayar di Kasir)</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>

                        {/* List Menu Pesanan */}
                        <div className={`py-3 flex-1 space-y-2 text-xs divide-y ${isDark ? 'divide-neutral-800/60' : 'divide-neutral-200'}`}>
                          {ord.items.map((it, idx) => (
                            <div key={idx} className="pt-2 first:pt-0 flex justify-between items-start">
                              <div className="pr-2">
                                <div className="flex items-center gap-2">
                                  <span className={`w-5 h-5 rounded-md font-mono font-bold flex items-center justify-center text-[11px] ${
                                    isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-100 text-amber-900'
                                  }`}>
                                    {it.quantity}x
                                  </span>
                                  <span className={`font-bold ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                                    {it.menu.name}
                                  </span>
                                </div>
                                {it.selectedOption && (
                                  <span className={`text-[10px] font-medium ml-7 block ${isDark ? 'text-amber-400/90' : 'text-amber-700'}`}>
                                    Varian: {it.selectedOption}
                                  </span>
                                )}
                                {it.notes && (
                                  <span className={`text-[10px] italic ml-7 block px-1.5 py-0.5 rounded mt-0.5 ${
                                    isDark ? 'text-neutral-400 bg-neutral-800/80' : 'text-neutral-700 bg-neutral-100'
                                  }`}>
                                    Catatan: "{it.notes}"
                                  </span>
                                )}
                              </div>
                              <span className={`font-mono font-semibold shrink-0 ${isDark ? 'text-neutral-400' : 'text-neutral-700'}`}>
                                {formatRupiah(it.menu.price * it.quantity)}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Catatan / Request Khusus Seluruh Pesanan */}
                        {ord.notes && (
                          <div className={`my-2 p-2.5 rounded-xl border text-xs space-y-1 shadow-inner ${
                            isDark
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}>
                            <div className={`flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider ${
                              isDark ? 'text-amber-300' : 'text-amber-800'
                            }`}>
                              <MessageSquareQuote className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                              <span>Catatan Pengantaran / Request Meja:</span>
                            </div>
                            <p className={`text-xs font-semibold italic pl-5 leading-relaxed p-1.5 rounded-lg border ${
                              isDark
                                ? 'text-amber-100 bg-black/25 border-amber-500/20'
                                : 'text-amber-950 bg-white border-amber-300'
                            }`}>
                              "{ord.notes}"
                            </p>
                          </div>
                        )}

                        {/* Customer Satisfaction Review Badge if available */}
                        {ord.rating && (
                          <div className={`my-2 p-2.5 rounded-xl border text-xs space-y-1 ${
                            isDark ? 'bg-amber-500/10 border-amber-500/30' : 'bg-amber-50 border-amber-300'
                          }`}>
                            <div className="flex items-center justify-between">
                              <span className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${
                                isDark ? 'text-amber-300' : 'text-amber-800'
                              }`}>
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                <span>Rating Tamu</span>
                              </span>
                              <div className="flex items-center gap-1">
                                <div className="flex items-center text-amber-400">
                                  {[...Array(5)].map((_, i) => (
                                    <Star
                                      key={i}
                                      className={`w-2.5 h-2.5 ${
                                        i < ord.rating!.stars
                                          ? 'fill-amber-400 text-amber-500'
                                          : isDark
                                          ? 'text-neutral-700'
                                          : 'text-neutral-300'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span className={`text-[11px] font-bold font-mono ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                                  {ord.rating.stars}.0
                                </span>
                              </div>
                            </div>
                            {ord.rating.feedback && (
                              <p className={`text-[11px] italic ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                                "{ord.rating.feedback}"
                              </p>
                            )}
                            {ord.rating.aspects && ord.rating.aspects.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {ord.rating.aspects.map((asp, i) => (
                                  <span
                                    key={i}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                      isDark ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-100 text-amber-900'
                                    }`}
                                  >
                                    ✓ {asp}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Total & Status Flow Control */}
                        <div className={`pt-3 border-t space-y-3 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                          <div className="flex justify-between items-center text-xs">
                            <span className={`font-semibold ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>Total Pesanan:</span>
                            <span className={`font-mono text-base font-black tabular-nums ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                              {formatRupiah(ord.total)}
                            </span>
                          </div>

                          {/* QRIS Payment Gate Notice when awaiting payment */}
                          {isQrisAwaitingPayment && (
                            <div
                              className={`p-2.5 rounded-xl border text-[11px] space-y-2 ${
                                isDark
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                  : 'bg-rose-50 border-rose-300 text-rose-900'
                              }`}
                            >
                              <div className="flex items-start gap-1.5 leading-snug">
                                <Lock className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isDark ? 'text-rose-400' : 'text-rose-600'}`} />
                                <span>
                                  <strong>Pesanan QRIS Belum Terbayar:</strong> Cek bukti/mutasi masuk QRIS, lalu konfirmasi lunas sebelum pesanan dimasak dapur.
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleConfirmQrisPaid(ord.id, ord.orderNumber)}
                                className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Konfirmasi QRIS Sudah Dibayar</span>
                              </button>
                            </div>
                          )}

                          {/* Workflow Step Buttons */}
                          <div className="grid grid-cols-2 gap-1.5 text-xs font-bold">
                            {ord.status === 'menunggu' && (
                              isQrisAwaitingPayment ? (
                                <button
                                  type="button"
                                  disabled
                                  title="Konfirmasi pembayaran QRIS terlebih dahulu sebelum memasak"
                                  className={`col-span-2 py-2 rounded-xl flex items-center justify-center gap-1.5 border cursor-not-allowed ${
                                    isDark
                                      ? 'bg-neutral-800/80 border-neutral-700 text-neutral-500'
                                      : 'bg-neutral-100 border-neutral-300 text-neutral-400'
                                  }`}
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Menunggu Bayar QRIS (Terkunci)</span>
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleUpdateStatus(ord.id, 'dimasak')}
                                  className="col-span-2 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                                >
                                  <Flame className="w-3.5 h-3.5 fill-neutral-950" />
                                  <span>Terima &amp; Masak</span>
                                </button>
                              )
                            )}

                            {ord.status === 'dimasak' && (
                              <button
                                onClick={() => handleUpdateStatus(ord.id, 'siap')}
                                className="col-span-2 py-2 bg-emerald-500 hover:bg-emerald-400 text-neutral-950 rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Siap Diantar ke Meja</span>
                              </button>
                            )}

                            {ord.status === 'siap' && (
                              <button
                                onClick={() => handleUpdateStatus(ord.id, 'lunas')}
                                className="col-span-2 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Selesai & Tutup Meja</span>
                              </button>
                            )}

                            {isCompleted && (
                              <div className={`col-span-2 py-1.5 rounded-xl text-center text-[11px] font-semibold flex items-center justify-center gap-1 ${
                                isDark ? 'bg-neutral-800/80 text-emerald-400' : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Pesanan Selesai / Lunas</span>
                              </div>
                            )}

                            {/* Secondary Buttons: Cetak KOT Dapur, Cetak Struk Kasir & Hapus */}
                            <button
                              type="button"
                              disabled={isQrisAwaitingPayment}
                              onClick={() => setSelectedKotOrder(ord)}
                              className={`py-1.5 rounded-xl transition-colors flex items-center justify-center gap-1 text-[11px] font-bold border ${
                                isQrisAwaitingPayment
                                  ? isDark
                                    ? 'bg-neutral-800/60 text-neutral-500 border-neutral-800 cursor-not-allowed'
                                    : 'bg-neutral-100 text-neutral-400 border-neutral-200 cursor-not-allowed'
                                  : isDark
                                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40 cursor-pointer'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-400 cursor-pointer'
                              }`}
                              title={
                                isQrisAwaitingPayment
                                  ? 'KOT Dapur terkunci sampai pembayaran QRIS dikonfirmasi lunas'
                                  : 'Cetak Tiket Masak Dapur (KOT) khusus Koki'
                              }
                            >
                              {isQrisAwaitingPayment ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <UtensilsCrossed className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                              )}
                              <span>KOT Dapur</span>
                            </button>

                            <button
                              onClick={() => setSelectedReceiptOrder(ord)}
                              className={`py-1.5 rounded-xl transition-colors flex items-center justify-center gap-1 text-[11px] border cursor-pointer ${
                                isDark
                                  ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border-neutral-700'
                                  : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border-neutral-300'
                              }`}
                              title="Cetak Struk Pembayaran Kasir 58mm/80mm"
                            >
                              <Printer className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                              <span>Struk Kasir</span>
                            </button>

                            <button
                              onClick={() => handleDelete(ord.id)}
                              className={`col-span-2 py-1 rounded-xl transition-colors flex items-center justify-center gap-1 text-[10px] cursor-pointer ${
                                isDark
                                  ? 'bg-neutral-800/60 hover:bg-rose-900/30 text-neutral-400 hover:text-rose-300'
                                  : 'bg-neutral-100 hover:bg-rose-50 text-neutral-600 hover:text-rose-700'
                              }`}
                            >
                              <X className="w-3 h-3" />
                              <span>Batalkan / Hapus Tiket</span>
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Denah 13 Meja (Interactive Table Map) */}
        {activeTab === 'denah' && (
          <div className={`space-y-4 border rounded-3xl p-5 shadow-sm transition-colors ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}>
            <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b ${
              isDark ? 'border-neutral-800' : 'border-neutral-200'
            }`}>
              <div>
                <h3 className={`text-sm font-bold ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                  Denah Tata Letak Meja Legend Lounge
                </h3>
                <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Total 13 meja aktif. Klik kartu meja untuk melihat rincian pesanan berjalan.
                </p>
              </div>

              {/* Legend Status Meja */}
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className={`flex items-center gap-1.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Kosong
                </span>
                <span className={`flex items-center gap-1.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                  Ada Tamu
                </span>
              </div>
            </div>

            {/* Grid 13 Meja */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 pt-2">
              {ALL_TABLES.map((tbl) => {
                const tableOrders = orders.filter(
                  (o) => o.tableNumber === tbl && o.status !== 'lunas' && o.status !== 'batal'
                );
                const isOccupied = tableOrders.length > 0;
                const totalBill = tableOrders.reduce((sum, o) => sum + o.total, 0);

                return (
                  <div
                    key={tbl}
                    className={`p-4 rounded-2xl border transition-all flex flex-col justify-between h-36 ${
                      isOccupied
                        ? isDark
                          ? 'bg-amber-500/10 border-amber-500/50 shadow-md shadow-amber-500/10'
                          : 'bg-amber-50 border-amber-400 shadow-md shadow-amber-500/10'
                        : isDark
                        ? 'bg-neutral-800/40 border-neutral-800 hover:border-neutral-700'
                        : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <span className={`text-sm font-black font-mono ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                        {tbl}
                      </span>
                      <span
                        className={`w-2.5 h-2.5 rounded-full mt-1 ${
                          isOccupied ? 'bg-amber-500 animate-ping' : 'bg-emerald-500'
                        }`}
                      />
                    </div>

                    <div>
                      {isOccupied ? (
                        <div className="space-y-1">
                          <span className={`text-[11px] font-bold block truncate ${isDark ? 'text-amber-300' : 'text-amber-900'}`}>
                            {tableOrders[0].customerName}
                          </span>
                          <span className={`text-[10px] block font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                            {tableOrders[0].items.length} Menu dipesan
                          </span>
                          <span className={`text-xs font-black font-mono block ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                            {formatRupiah(totalBill)}
                          </span>
                          {tableOrders.some((o) => !!o.notes) && (
                            <span className={`text-[9px] font-bold border px-1.5 py-0.5 rounded flex items-center gap-1 w-fit mt-0.5 truncate ${
                              isDark
                                ? 'text-amber-300 bg-amber-500/20 border-amber-500/40'
                                : 'text-amber-900 bg-amber-100 border-amber-300'
                            }`}>
                              <MessageSquareQuote className={`w-2.5 h-2.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                              <span>Ada Catatan Khusus</span>
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-neutral-500 font-semibold block">
                          Tersedia (Kosong)
                        </span>
                      )}
                    </div>

                    {isOccupied && (
                      <button
                        onClick={() => {
                          setStatusFilter('semua');
                          setSearchQuery(tbl);
                          setActiveTab('antrean');
                        }}
                        className={`text-[10px] font-bold hover:underline text-left mt-1 cursor-pointer ${
                          isDark ? 'text-amber-400' : 'text-amber-700'
                        }`}
                      >
                        Lihat Tiket & Pesanan →
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Rekap Kasir & Laporan Omzet */}
        {activeTab === 'laporan' && (
          <div className="space-y-4">
            <div className={`border rounded-3xl p-5 shadow-sm space-y-4 transition-colors ${
              isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
            }`}>
              <h3 className={`text-sm font-bold ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                Ringkasan Transaksi Kasir Hari Ini
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={`p-4 rounded-2xl border ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700/60' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <span className={`text-xs font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Total Pembayaran QRIS
                  </span>
                  <span className={`text-lg font-black font-mono mt-1 block ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                    {formatRupiah(
                      orders
                        .filter((o) => o.paymentMethod.toLowerCase().includes('qris') && o.isPaid)
                        .reduce((sum, o) => sum + o.total, 0)
                    )}
                  </span>
                </div>

                <div className={`p-4 rounded-2xl border ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700/60' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <span className={`text-xs font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Total Pembayaran Tunai / Kasir
                  </span>
                  <span className={`text-lg font-black font-mono mt-1 block ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                    {formatRupiah(
                      orders
                        .filter((o) => o.paymentMethod.toLowerCase().includes('kasir') && o.isPaid)
                        .reduce((sum, o) => sum + o.total, 0)
                    )}
                  </span>
                </div>

                <div className={`p-4 rounded-2xl border ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700/60' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <span className={`text-xs font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Total Belum Lunas
                  </span>
                  <span className={`text-lg font-black font-mono mt-1 block ${isDark ? 'text-rose-300' : 'text-rose-700'}`}>
                    {formatRupiah(
                      orders.filter((o) => !o.isPaid).reduce((sum, o) => sum + o.total, 0)
                    )}
                  </span>
                </div>
              </div>

              {/* Tabel Singkat Transaksi */}
              <div className="pt-2">
                <span className={`text-xs font-bold block mb-2 ${isDark ? 'text-neutral-300' : 'text-neutral-800'}`}>
                  Daftar Transaksi Keseluruhan ({orders.length})
                </span>
                <div className={`overflow-x-auto rounded-xl border ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <table className="w-full text-left text-xs font-mono">
                    <thead className={`text-[11px] uppercase ${
                      isDark ? 'bg-neutral-800/80 text-neutral-300' : 'bg-neutral-100 text-neutral-700'
                    }`}>
                      <tr>
                        <th className="p-3">Tiket</th>
                        <th className="p-3">Meja</th>
                        <th className="p-3">Pemesan</th>
                        <th className="p-3">Waktu</th>
                        <th className="p-3">Metode</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${
                      isDark ? 'divide-neutral-800 text-neutral-200' : 'divide-neutral-200 text-neutral-800'
                    }`}>
                      {orders.map((o) => (
                        <tr key={o.id} className={isDark ? 'hover:bg-neutral-800/40' : 'hover:bg-neutral-50'}>
                          <td className={`p-3 font-bold ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>{o.orderNumber}</td>
                          <td className="p-3">{o.tableNumber}</td>
                          <td className="p-3">{o.customerName}</td>
                          <td className={`p-3 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>{o.time}</td>
                          <td className="p-3">{o.paymentMethod}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                o.status === 'lunas'
                                  ? isDark
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : 'bg-emerald-100 text-emerald-800'
                                  : isDark
                                  ? 'bg-amber-500/20 text-amber-400'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {o.status.toUpperCase()}
                            </span>
                          </td>
                          <td className={`p-3 text-right font-bold ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                            {formatRupiah(o.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Evaluasi Kepuasan Pelanggan (Rating & Ulasan Tamu) */}
              <div className={`pt-4 border-t space-y-4 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`p-1.5 rounded-lg ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-700'}`}>
                      <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                    </span>
                    <div>
                      <h4 className={`text-sm font-bold ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                        Evaluasi Kepuasan Pelanggan (Rating & Ulasan Layanan)
                      </h4>
                      <p className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Membantu manajemen mengevaluasi cita rasa makanan, kecepatan dapur, dan keramahan pelayanan
                      </p>
                    </div>
                  </div>

                  <span className={`px-2.5 py-1 rounded-xl border text-xs font-mono font-bold ${
                    isDark
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}>
                    {ratingStats.count} Ulasan Masuk
                  </span>
                </div>

                {/* Rating Analytics KPI Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Average Star Score */}
                  <div className={`p-4 border rounded-2xl flex flex-col justify-between ${
                    isDark ? 'bg-neutral-800/60 border-neutral-700/60' : 'bg-neutral-50 border-neutral-200'
                  }`}>
                    <span className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Rata-Rata Kepuasan
                    </span>
                    <div className="py-2 flex items-baseline gap-2">
                      <span className={`text-3xl font-black font-mono ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                        {ratingStats.avg > 0 ? ratingStats.avg.toFixed(1) : '-'}
                      </span>
                      <span className={`text-xs font-semibold font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>/ 5.0</span>
                    </div>
                    <div className="flex items-center gap-1 text-amber-400">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-4 h-4 ${
                            s <= Math.round(ratingStats.avg)
                              ? 'fill-amber-400 text-amber-500'
                              : isDark
                              ? 'text-neutral-700'
                              : 'text-neutral-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Star Distribution Breakdown */}
                  <div className={`p-4 border rounded-2xl space-y-1.5 md:col-span-2 ${
                    isDark ? 'bg-neutral-800/60 border-neutral-700/60' : 'bg-neutral-50 border-neutral-200'
                  }`}>
                    <span className={`text-xs font-semibold uppercase tracking-wider block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Distribusi Bintang Penilaian
                    </span>
                    {[5, 4, 3, 2, 1].map((star, idx) => {
                      const count = ratingStats.breakdown[idx];
                      const pct = ratingStats.count > 0 ? (count / ratingStats.count) * 100 : 0;
                      return (
                        <div key={star} className="flex items-center gap-2 text-xs font-mono">
                          <span className={`w-8 text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>{star} ★</span>
                          <div className={`flex-1 h-2 rounded-full overflow-hidden ${isDark ? 'bg-neutral-900' : 'bg-neutral-200'}`}>
                            <div
                              className="h-full bg-amber-500 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className={`w-8 text-right text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Customer Reviews Feed */}
                <div className="space-y-2 pt-2">
                  <span className={`text-xs font-bold block ${isDark ? 'text-neutral-300' : 'text-neutral-800'}`}>
                    Ulasan Langsung dari Meja Tamu:
                  </span>

                  {ratingsList.length === 0 ? (
                    <div className={`py-8 text-center rounded-2xl border text-neutral-500 text-xs ${
                      isDark ? 'bg-neutral-800/30 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                    }`}>
                      Belum ada ulasan yang masuk hari ini.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {ratingsList.map((r, i) => (
                        <div
                          key={i}
                          className={`p-3.5 border rounded-2xl space-y-2 ${
                            isDark ? 'bg-neutral-800/70 border-neutral-700/80' : 'bg-neutral-50 border-neutral-200'
                          }`}
                        >
                          <div className="flex items-start justify-between">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className={`text-xs font-black font-mono px-2 py-0.5 rounded border ${
                                  isDark
                                    ? 'text-amber-300 bg-amber-500/10 border-amber-500/20'
                                    : 'text-amber-900 bg-amber-100 border-amber-300'
                                }`}>
                                  {r.tableNumber}
                                </span>
                                <strong className={`text-xs ${isDark ? 'text-white' : 'text-neutral-900'}`}>{r.customerName}</strong>
                              </div>
                              <span className={`text-[10px] font-mono mt-0.5 block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                {r.orderNumber} · {r.time}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 text-amber-400">
                              {[...Array(5)].map((_, sIdx) => (
                                <Star
                                  key={sIdx}
                                  className={`w-3.5 h-3.5 ${
                                    sIdx < r.rating.stars
                                      ? 'fill-amber-400 text-amber-500'
                                      : isDark
                                      ? 'text-neutral-700'
                                      : 'text-neutral-300'
                                  }`}
                                />
                              ))}
                            </div>
                          </div>

                          {r.rating.feedback && (
                            <p className={`text-xs italic p-2.5 rounded-xl border leading-relaxed ${
                              isDark
                                ? 'text-neutral-200 bg-neutral-900/80 border-neutral-800'
                                : 'text-neutral-700 bg-white border-neutral-200'
                            }`}>
                              "{r.rating.feedback}"
                            </p>
                          )}

                          {r.rating.aspects && r.rating.aspects.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {r.rating.aspects.map((asp, aIdx) => (
                                <span
                                  key={aIdx}
                                  className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                                    isDark
                                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                      : 'bg-amber-50 border-amber-300 text-amber-800'
                                  }`}
                                >
                                  ✓ {asp}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Cetak Struk Kasir Thermal (58mm/80mm Receipt Preview) */}
      <AnimatePresence>
        {selectedReceiptOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedReceiptOrder(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className={`relative w-full max-w-sm border rounded-3xl p-5 shadow-2xl space-y-4 z-10 ${
                isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
              }`}
            >
              {/* Receipt Header Controls */}
              <div className={`flex justify-between items-center pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                <span className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                  <Printer className="w-4 h-4" />
                  Pratinjau Struk Kasir
                </span>
                <button
                  onClick={() => setSelectedReceiptOrder(null)}
                  className={`p-1 rounded-lg cursor-pointer ${
                    isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Thermal Paper Look */}
              <div className="bg-white text-neutral-950 p-4 rounded-xl font-mono text-xs shadow-inner space-y-2 select-all">
                {/* Brand */}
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

                {/* Metadata */}
                <div className="text-[11px] space-y-0.5 pb-2 border-b border-dashed border-neutral-400">
                  <div className="flex justify-between">
                    <span>Tiket:</span>
                    <strong className="font-bold">{selectedReceiptOrder.orderNumber}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Meja:</span>
                    <strong className="font-bold">{selectedReceiptOrder.tableNumber}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Pelanggan:</span>
                    <span>{selectedReceiptOrder.customerName}</span>
                  </div>
                  {selectedReceiptOrder.customerEmail && (
                    <div className="flex justify-between items-center text-[10px]">
                      <span>E-Receipt:</span>
                      <span className="truncate max-w-[170px] text-neutral-600 font-semibold">{selectedReceiptOrder.customerEmail}</span>
                    </div>
                  )}
                  {selectedReceiptOrder.customerWhatsapp && (
                    <div className="flex justify-between items-center text-[10px]">
                      <span>WhatsApp:</span>
                      <span className="truncate max-w-[170px] text-neutral-600 font-semibold">
                        {formatWhatsappDisplay(selectedReceiptOrder.customerWhatsapp)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Waktu:</span>
                    <span>{selectedReceiptOrder.time}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Metode:</span>
                    <span>{selectedReceiptOrder.paymentMethod}</span>
                  </div>
                </div>

                {/* Items */}
                <div className="py-2 space-y-1.5 border-b border-dashed border-neutral-400 text-[11px]">
                  {selectedReceiptOrder.items.map((it, i) => (
                    <div key={i} className="flex justify-between items-start">
                      <div className="pr-2 leading-tight">
                        <span className="font-bold">{it.quantity}x </span>
                        <span>{it.menu.name}</span>
                        {it.selectedOption && (
                          <span className="text-[10px] block text-neutral-600">
                            ({it.selectedOption})
                          </span>
                        )}
                      </div>
                      <span className="font-bold shrink-0">
                        {formatRupiah(it.menu.price * it.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Catatan Seluruh Pesanan pada Struk */}
                {selectedReceiptOrder.notes && (
                  <div className="py-1.5 border-b border-dashed border-neutral-400 text-[10px] space-y-0.5">
                    <span className="font-bold text-neutral-800">Catatan Khusus:</span>
                    <p className="italic text-neutral-700 bg-neutral-100 p-1 rounded">
                      "{selectedReceiptOrder.notes}"
                    </p>
                  </div>
                )}

                {/* Totals */}
                <div className="pt-1 space-y-1 text-[11px]">
                  <div className="flex justify-between font-black text-xs pt-1 border-t border-dashed border-neutral-400">
                    <span>TOTAL BAYAR:</span>
                    <span className="text-sm">{formatRupiah(selectedReceiptOrder.total)}</span>
                  </div>
                  <div className="flex justify-between text-[10px] text-neutral-600">
                    <span>Status Bayar:</span>
                    <span className="font-bold uppercase">
                      {selectedReceiptOrder.isPaid ? 'LUNAS' : 'MENUNGGU KASIR'}
                    </span>
                  </div>
                </div>

                {/* Footer Note */}
                <div className="text-center pt-3 text-[10px] text-neutral-600 border-t border-dashed border-neutral-400 space-y-0.5">
                  <p className="font-bold">Terima Kasih Atas Kunjungan Anda</p>
                  <p className="text-[9px]">Buka: {RESTO_INFO.hours}</p>
                  <p className="text-[9px]">Nikmati santapan &amp; alunan musik di Legend Lounge</p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintReceipt(selectedReceiptOrder)}
                  className="flex-1 py-2.5 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-neutral-950 font-black text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-95 transition-all cursor-pointer"
                >
                  <Printer className="w-4 h-4 stroke-[2.5]" />
                  <span>Cetak Thermal</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fname = downloadReceiptPdf(selectedReceiptOrder);
                    showPosToast(`File ${fname} berhasil diunduh!`);
                  }}
                  className={`py-2.5 px-4 border font-bold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer ${
                    isDark
                      ? 'bg-neutral-800 hover:bg-neutral-700 border-amber-500/40 text-amber-400'
                      : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                  }`}
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh PDF</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal Cetak Tiket KOT Dapur (Kitchen Order Ticket - Tanpa Harga) */}
      <AnimatePresence>
        {selectedKotOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedKotOrder(null)}
              className="fixed inset-0 bg-black/85 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className={`relative w-full max-w-sm border rounded-3xl p-5 shadow-2xl space-y-4 z-10 ${
                isDark ? 'bg-neutral-900 border-amber-500/60 text-neutral-100' : 'bg-white border-amber-400 text-neutral-900'
              }`}
            >
              {/* Header */}
              <div className={`flex justify-between items-center pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                <div className="flex items-center gap-2">
                  <span className={`p-1.5 rounded-lg ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-700'}`}>
                    <UtensilsCrossed className="w-4 h-4" />
                  </span>
                  <div>
                    <span className={`text-xs font-bold block ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                      Tiket Dapur (KOT - Khusus Koki)
                    </span>
                    <span className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>Tanpa harga · Khusus instruksi masak</span>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedKotOrder(null)}
                  className={`p-1 rounded-lg cursor-pointer ${
                    isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* KOT Paper View (Format Struk Khusus Koki) */}
              <div className="bg-white text-neutral-950 p-4 rounded-xl font-mono text-xs shadow-inner space-y-2 select-all border-2 border-dashed border-neutral-400">
                <div className="text-center pb-2 border-b-2 border-dashed border-neutral-900 space-y-1">
                  <span className="inline-block bg-neutral-950 text-white text-[11px] font-black px-2.5 py-0.5 rounded tracking-widest uppercase">
                    *** TIKET DAPUR (KOT) ***
                  </span>
                  <div className="py-1">
                    <span className="text-2xl font-black tracking-wider block bg-amber-200 text-neutral-950 py-1.5 px-3 border-2 border-neutral-950 rounded-lg font-sans shadow-xs">
                      {selectedKotOrder.tableNumber}
                    </span>
                  </div>
                  <div className="text-[11px] text-neutral-800 font-bold space-y-0.5 pt-1">
                    <p>No. Tiket : {selectedKotOrder.orderNumber}</p>
                    <p>Waktu : {selectedKotOrder.time}</p>
                    <p>Tamu : {selectedKotOrder.customerName}</p>
                  </div>
                </div>

                {/* Items with Bold Portions and Notes for Kitchen */}
                <div className="py-2 space-y-3 border-b-2 border-dashed border-neutral-900 text-[12px]">
                  {selectedKotOrder.items.map((it, idx) => (
                    <div key={idx} className="pb-1">
                      <div className="flex items-start gap-2">
                        <span className="font-black bg-neutral-950 text-white px-2 py-0.5 rounded text-xs">
                          {it.quantity}X
                        </span>
                        <span className="font-black text-neutral-950 uppercase text-[13px] leading-tight">
                          {it.menu.name}
                        </span>
                      </div>
                      {it.selectedOption && (
                        <div className="ml-8 mt-1 text-[11px] font-bold text-neutral-800 bg-neutral-100 px-1.5 py-0.5 rounded border border-neutral-300 inline-block">
                          ▶ Varian: {it.selectedOption}
                        </div>
                      )}
                      {it.notes && (
                        <div className="ml-8 mt-1 text-[11px] font-black text-rose-800 bg-rose-50 px-2 py-1 rounded border-l-4 border-rose-600">
                          KOKI NOTE: "{it.notes}"
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Catatan Khusus Pengantaran / Permintaan Meja untuk Koki & Runner */}
                {selectedKotOrder.notes && (
                  <div className="my-2 p-2.5 bg-amber-100 border-2 border-amber-600 rounded-lg text-neutral-950 space-y-1">
                    <div className="flex items-center gap-1.5 font-black text-amber-900 text-[11px] uppercase tracking-wider">
                      <span>INSTRUKSI MEJA / CATATAN KHUSUS:</span>
                    </div>
                    <p className="font-black text-xs text-neutral-950 leading-snug bg-white p-1.5 rounded border border-amber-300">
                      "{selectedKotOrder.notes}"
                    </p>
                  </div>
                )}

                {/* Footer KOT */}
                <div className="text-center pt-2 space-y-1 text-[10px] text-neutral-800 font-bold">
                  <p className="uppercase tracking-wider text-xs font-black">
                    JEPIT PADA NAMPAN PESANAN
                  </p>
                  <p className="text-[9px] text-neutral-600 font-normal">
                    Pelayan / Runner mengantar sesuai Nomor Meja di atas
                  </p>
                </div>
              </div>

              {/* Actions */}
              {(() => {
                const liveKotOrder =
                  orders.find((o) => o.id === selectedKotOrder.id) || selectedKotOrder;
                const kotBlockedByQris =
                  isQrisPayment(liveKotOrder.paymentMethod) && !liveKotOrder.isPaid;
                return (
                  <div className="space-y-2">
                    {kotBlockedByQris && (
                      <div
                        className={`p-2.5 rounded-xl border text-[11px] space-y-2 ${
                          isDark
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                            : 'bg-rose-50 border-rose-300 text-rose-900'
                        }`}
                      >
                        <div className="flex items-start gap-1.5">
                          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                          <span>
                            Pesanan QRIS ini belum dikonfirmasi lunas. Konfirmasi pembayaran dulu sebelum mengirim ke dapur.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleConfirmQrisPaid(liveKotOrder.id, liveKotOrder.orderNumber)
                          }
                          className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Konfirmasi QRIS Sudah Dibayar</span>
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={kotBlockedByQris}
                      onClick={() => {
                        if (liveKotOrder.status === 'menunggu') {
                          const ok = handleUpdateStatus(liveKotOrder.id, 'dimasak');
                          if (!ok) return;
                        }
                        handlePrintKOT(liveKotOrder);
                      }}
                      className={`w-full py-2.5 font-black text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 transition-all ${
                        kotBlockedByQris
                          ? isDark
                            ? 'bg-neutral-800 text-neutral-500 border border-neutral-700 cursor-not-allowed'
                            : 'bg-neutral-200 text-neutral-400 border border-neutral-300 cursor-not-allowed'
                          : 'bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-neutral-950 shadow-lg shadow-amber-500/20 active:scale-95 cursor-pointer'
                      }`}
                    >
                      {kotBlockedByQris ? (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>Terkunci — Menunggu Pembayaran QRIS</span>
                        </>
                      ) : (
                        <>
                          <Printer className="w-4 h-4 stroke-[2.5]" />
                          <span>Cetak Tiket KOT Dapur &amp; Masak</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
