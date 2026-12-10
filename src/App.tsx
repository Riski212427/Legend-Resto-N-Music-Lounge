import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  Clock,
  UtensilsCrossed,
  ArrowRight,
  Music,
  Check,
  ChevronRight,
  Lock,
  QrCode,
  Camera,
  LayoutDashboard,
  ShieldCheck,
  KeyRound,
  Bell,
  Volume2,
  VolumeX,
  Star,
  MessageSquare,
  MessageSquareQuote,
  Sun,
  Moon,
  Mail,
  Receipt,
  Printer,
  UserCheck,
  Download,
  Phone,
  MapPin,
  RefreshCw,
  Smartphone,
  ShieldAlert
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';

import { CATEGORIES, MenuItem, MenuStore } from './data/legendMenu';
import { RESTO_INFO, isQrisPayment } from './data/restoInfo';
import { CameraQRScanner } from './components/CameraQRScanner';
import { CashierPOS } from './components/CashierPOS';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { StaffLoginScreen, StaffRole } from './components/StaffLoginScreen';
import { PopularRecommendations } from './components/PopularRecommendations';
import { CustomerProfileModal } from './components/CustomerProfileModal';
import { CustomerReceiptModal } from './components/CustomerReceiptModal';
import { BrandLogo } from './components/BrandLogo';
import { OrderStore, StoreOrder } from './data/orderStore';
import { useTheme } from './utils/theme';
import { downloadStaticQrisPng } from './utils/qrisDownload';
import { formatWhatsappDisplay } from './utils/whatsappReceipt';
import {
  readCachedAccessSecurity,
  subscribeStoreConfig,
} from './utils/storeConfigSync';
import {
  AccessSecurityConfig,
  claimTableSession,
  GeofenceCheckResult,
  getOrCreateCustomerDeviceId,
  releaseTableSessionIfOwned,
  subscribeSingleTableSession,
  verifyCustomerGeofence,
} from './utils/tableAccessSecurity';
import { signOutStaff, subscribeToAuthRole } from './utils/firebaseAuth';

export interface CartItem {
  cartId: string;
  menu: MenuItem;
  quantity: number;
  selectedOption?: string;
  notes?: string;
}

export interface PlacedOrder {
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  customerEmail?: string;
  customerWhatsapp?: string;
  items: CartItem[];
  total: number;
  time: string;
  paymentMethod: string;
  notes?: string;
}

const formatRupiah = (val: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);

// Synthesized audio alert chime for customer when food is ready
export function playCustomerReadyChime(tableName?: string) {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    // 4-note ascending celebratory lounge chime: C5 (523.25), E5 (659.25), G5 (783.99), C6 (1046.50)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const startTime = ctx.currentTime + idx * 0.15;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(0.3, startTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.65);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + 0.7);
    });

    // Mobile haptic vibration if supported
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([200, 100, 200, 100, 350]);
    }

    // Friendly Text-To-Speech announcement
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const text = tableName
          ? `Pesanan ${tableName}, siap disajikan!`
          : 'Pesanan Anda telah siap disajikan!';
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'id-ID';
        utter.rate = 1.05;
        utter.pitch = 1.1;
        window.speechSynthesis.speak(utter);
      } catch {
        // speech error fallback
      }
    }
  } catch (err) {
    console.warn('Audio alert blocked:', err);
  }
}

export default function App() {
  const { theme, isDark, toggleTheme } = useTheme();
  const [selectedCategory, setSelectedCategory] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [tableNumber, setTableNumber] = useState('Meja 01');
  const [isTableLocked, setIsTableLocked] = useState(() => {
    try {
      const cachedSec = readCachedAccessSecurity();
      if (cachedSec.singleDeviceLockEnabled) return false;
      return !!sessionStorage.getItem('legend_scanned_table');
    } catch {
      return false;
    }
  });
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  
  // Registered customer identity for locked ordering & digital e-receipt
  const [customerName, setCustomerName] = useState(() => {
    try {
      return sessionStorage.getItem('legend_customer_name') || '';
    } catch {
      return '';
    }
  });
  const [customerEmail, setCustomerEmail] = useState(() => {
    try {
      return sessionStorage.getItem('legend_customer_email') || '';
    } catch {
      return '';
    }
  });
  const [customerWhatsapp, setCustomerWhatsapp] = useState(() => {
    try {
      return sessionStorage.getItem('legend_customer_whatsapp') || '';
    } catch {
      return '';
    }
  });
  const [isProfileLocked, setIsProfileLocked] = useState(() => {
    try {
      return sessionStorage.getItem('legend_profile_locked') === 'true';
    } catch {
      return false;
    }
  });
  const [customerSessionStartedAt, setCustomerSessionStartedAt] = useState<number>(() => {
    try {
      const saved = sessionStorage.getItem('legend_customer_session_started_at');
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });

  // Modal to prompt customer for Name and Email right after QR scan
  const [isCustomerProfileModalOpen, setIsCustomerProfileModalOpen] = useState(false);
  // Modal to view / print digital e-receipt
  const [isCustomerReceiptModalOpen, setIsCustomerReceiptModalOpen] = useState(false);
  const [receiptToView, setReceiptToView] = useState<PlacedOrder | null>(null);
  const [emailDeliveryStatus, setEmailDeliveryStatus] = useState<
    'idle' | 'waiting_payment' | 'sending' | 'sent' | 'not_configured' | 'error'
  >('idle');
  const [emailDeliveryMessage, setEmailDeliveryMessage] = useState('');

  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'kasir' | 'qris'>('kasir');
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [qrisModalOrder, setQrisModalOrder] = useState<StoreOrder | PlacedOrder | null>(null);
  const [isDownloadingQris, setIsDownloadingQris] = useState(false);
  const successQrisSvgWrapperRef = useRef<HTMLDivElement | null>(null);
  const modalQrisSvgWrapperRef = useRef<HTMLDivElement | null>(null);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Synchronized Sold Out items managed by Super Admin
  const [soldOutItems, setSoldOutItems] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('legend_sold_out_items');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Synchronized Custom QRIS image uploaded by Super Admin
  const [customQrisImage, setCustomQrisImage] = useState<string | null>(() => {
    try {
      return localStorage.getItem('legend_custom_qris_image');
    } catch {
      return null;
    }
  });

  // Live Menu Catalog synced from Firestore
  const [menuCatalog, setMenuCatalog] = useState<MenuItem[]>(() => MenuStore.getMenu());

  // Device Identity, Single-Device Table Lock & Restaurant Geofencing
  const myDeviceId = useMemo(() => getOrCreateCustomerDeviceId(), []);
  const [accessSecurity, setAccessSecurity] = useState<AccessSecurityConfig>(() =>
    readCachedAccessSecurity()
  );
  const [geofenceState, setGeofenceState] = useState<'idle' | 'checking' | 'ok' | 'blocked'>('idle');
  const [geofenceResult, setGeofenceResult] = useState<GeofenceCheckResult | null>(null);
  const [tableLockConflict, setTableLockConflict] = useState<{
    tableNumber: string;
    expiresAtMs?: number;
    errorMessage?: string;
    fallbackTable?: string | null;
  } | null>(null);
  const [isClaimingTable, setIsClaimingTable] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const isStaffUrl =
      path === '/kasir' ||
      path.startsWith('/kasir') ||
      path === '/pos' ||
      path.startsWith('/pos') ||
      hash === '#/kasir' ||
      hash === '#kasir' ||
      params.get('mode') === 'kasir' ||
      params.get('pos') === 'true';
    if (isStaffUrl) return false;
    if (!readCachedAccessSecurity().singleDeviceLockEnabled) return false;
    const meja = params.get('meja') || params.get('table');
    if (meja) {
      const num = parseInt(meja.replace(/[^0-9]/g, ''), 10);
      if (!isNaN(num) && num >= 1 && num <= 13) return true;
    }
    try {
      return !!sessionStorage.getItem('legend_scanned_table');
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const unsubMenu = MenuStore.subscribe((items) => {
      setMenuCatalog(items);
    });
    const unsubConfig = subscribeStoreConfig((cfg) => {
      setSoldOutItems(cfg.soldOutItemIds);
      setCustomQrisImage(cfg.customQrisImage);
      setAccessSecurity(cfg.accessSecurity);
    });
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'legend_sold_out_items') {
        try {
          setSoldOutItems(e.newValue ? JSON.parse(e.newValue) : []);
        } catch {
          // ignore
        }
      }
      if (e.key === 'legend_custom_qris_image') {
        setCustomQrisImage(e.newValue || null);
      }
    };
    const handleQrisUpdated = (e: Event) => {
      const customEvt = e as CustomEvent<string | null>;
      setCustomQrisImage(customEvt.detail ?? null);
    };
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('legend_qris_image_updated', handleQrisUpdated);
    return () => {
      unsubMenu();
      unsubConfig();
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('legend_qris_image_updated', handleQrisUpdated);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const handleDownloadStaticQris = async (
    wrapperEl: HTMLDivElement | null,
    orderMeta?: { total?: number; orderNumber?: string; tableNumber?: string } | null
  ) => {
    if (isDownloadingQris) return;
    setIsDownloadingQris(true);
    try {
      const svgEl = wrapperEl?.querySelector('svg') as SVGSVGElement | null;
      const ok = await downloadStaticQrisPng({
        svgElement: svgEl,
        customQrisImage,
        totalAmount: orderMeta?.total,
        orderNumber: orderMeta?.orderNumber,
        tableNumber: orderMeta?.tableNumber,
      });
      if (ok) {
        showToast('QRIS statis berhasil diunduh sebagai gambar PNG!');
      } else {
        showToast('Gagal mengunduh gambar QRIS. Silakan coba lagi.');
      }
    } finally {
      setIsDownloadingQris(false);
    }
  };

  const activeTableOrdersRef = useRef<StoreOrder[]>([]);
  const lastClaimedKeyRef = useRef<string>('');

  const attemptClaimTable = React.useCallback(
    async (
      targetTable: string,
      opts?: {
        openProfileModal?: boolean;
        toastOnSuccess?: string;
        previousTableIfSwitching?: string | null;
      }
    ): Promise<boolean> => {
      if (accessSecurity.singleDeviceLockEnabled) {
        setIsClaimingTable(true);
        const claimRes = await claimTableSession(
          targetTable,
          myDeviceId,
          accessSecurity.sessionTtlMinutes
        );
        setIsClaimingTable(false);

        if (!claimRes.ok) {
          setTableLockConflict({
            tableNumber: targetTable,
            expiresAtMs: claimRes.expiresAtMs,
            errorMessage: claimRes.errorMessage,
            fallbackTable: opts?.previousTableIfSwitching || null,
          });
          if (!opts?.previousTableIfSwitching) {
            setIsTableLocked(false);
            try {
              sessionStorage.removeItem('legend_scanned_table');
            } catch {
              // ignore
            }
          }
          setIsCustomerProfileModalOpen(false);
          return false;
        }
      }

      // Release old table lock if switching tables cleanly without unpaid active orders
      const currentActiveOrders = activeTableOrdersRef.current;
      const prevTbl = opts?.previousTableIfSwitching;
      if (prevTbl && prevTbl !== targetTable) {
        const hasActiveOnPrev = currentActiveOrders.some(
          (o) => o.tableNumber === prevTbl
        );
        if (!hasActiveOnPrev) {
          void releaseTableSessionIfOwned(prevTbl, myDeviceId);
        }
      }

      lastClaimedKeyRef.current = `${targetTable}:${accessSecurity.singleDeviceLockEnabled}:${myDeviceId}`;
      setTableLockConflict(null);
      setTableNumber(targetTable);
      setIsTableLocked(true);
      try {
        sessionStorage.setItem('legend_scanned_table', targetTable);
        if (currentActiveOrders.length === 0) {
          const now = Date.now();
          setCustomerSessionStartedAt(now);
          sessionStorage.setItem('legend_customer_session_started_at', String(now));
        }
      } catch {
        // ignore
      }

      if (typeof window !== 'undefined') {
        try {
          const url = new URL(window.location.href);
          const mejaNumMatch = targetTable.match(/\d+/);
          if (mejaNumMatch && url.searchParams.get('mode') !== 'kasir') {
            const code = mejaNumMatch[0].padStart(2, '0');
            if (url.searchParams.get('meja') !== code) {
              url.searchParams.set('meja', code);
              url.searchParams.delete('table');
              window.history.replaceState({}, '', url.pathname + url.search);
            }
          }
        } catch {
          // ignore
        }
      }

      if (opts?.openProfileModal) {
        setIsCustomerProfileModalOpen(true);
      }
      if (opts?.toastOnSuccess) {
        showToast(opts.toastOnSuccess);
      }
      return true;
    },
    [
      accessSecurity.singleDeviceLockEnabled,
      accessSecurity.sessionTtlMinutes,
      myDeviceId,
    ]
  );

  const handleScanSuccess = async (newTable: string) => {
    setIsScannerOpen(false);
    const prevLockedTable =
      tableLockConflict?.fallbackTable || (isTableLocked ? tableNumber : null);
    await attemptClaimTable(newTable, {
      openProfileModal: true,
      previousTableIfSwitching: prevLockedTable,
      toastOnSuccess: `Scan ${newTable} berhasil! Silakan lengkapi nama, email & no. WA untuk struk pembayaran.`,
    });
  };

  const handleSaveCustomerProfile = (savedName: string, savedEmail: string, savedWhatsapp: string) => {
    setCustomerName(savedName);
    setCustomerEmail(savedEmail);
    setCustomerWhatsapp(savedWhatsapp);
    setIsProfileLocked(true);
    setIsTableLocked(true);

    try {
      sessionStorage.setItem('legend_customer_name', savedName);
      sessionStorage.setItem('legend_customer_email', savedEmail);
      sessionStorage.setItem('legend_customer_whatsapp', savedWhatsapp);
      sessionStorage.setItem('legend_profile_locked', 'true');
      sessionStorage.setItem('legend_scanned_table', tableNumber);
      if (activeTableOrders.length === 0) {
        const now = Date.now();
        setCustomerSessionStartedAt(now);
        sessionStorage.setItem('legend_customer_session_started_at', String(now));
      }
    } catch {
      // ignore
    }

    setIsCustomerProfileModalOpen(false);
    showToast(`Data pemesan ${savedName} & ${tableNumber} tercatat! Data otomatis terkunci saat memesan.`);
  };

  // Helper to check if current URL is a dedicated Cashier / POS route
  const checkIsCashierURL = (): boolean => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return (
      path === '/kasir' ||
      path.startsWith('/kasir') ||
      path === '/pos' ||
      path.startsWith('/pos') ||
      hash === '#/kasir' ||
      hash === '#kasir' ||
      params.get('mode') === 'kasir' ||
      params.get('pos') === 'true'
    );
  };

  const [isCashierRoute, setIsCashierRoute] = useState<boolean>(() => checkIsCashierURL());
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);

  useEffect(() => {
    const unsubAuth = subscribeToAuthRole(({ ready, role }) => {
      setAuthReady(ready);
      setStaffRole(role);
    });
    return () => unsubAuth();
  }, []);

  const handleStaffLoginSuccess = (role: StaffRole) => {
    setStaffRole(role);
  };

  const handleStaffLogout = () => {
    void signOutStaff();
    setStaffRole(null);
  };

  const handleBackToCustomerFromStaff = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    url.searchParams.delete('pos');
    window.history.pushState({}, '', '/');
    setIsCashierRoute(false);
  };

  // Listen to browser navigation / history changes for dedicated routes
  useEffect(() => {
    const handleUrlChange = () => {
      setIsCashierRoute(checkIsCashierURL());
    };
    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  // Open Staff & Super Admin Login portal with 1 click on logo
  const handleOpenStaffLogin = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'kasir');
    window.history.pushState({}, '', url.toString());
    setIsCashierRoute(true);
  };

  // Live order tracker for this table (Firestore doc listeners for customer's own order IDs)
  const [allOrders, setAllOrders] = useState<StoreOrder[]>(() => OrderStore.getOrders());
  const [selectedActiveOrderDetails, setSelectedActiveOrderDetails] = useState<StoreOrder | null>(null);

  useEffect(() => {
    const unsub = OrderStore.subscribeCustomerOrders((orders) => {
      setAllOrders(orders);
    });
    return () => unsub();
  }, []);

  // Multiple active orders support for this table (e.g. repeat orders)
  const [activeOrderTabIdx, setActiveOrderTabIdx] = useState(0);

  const isOrderOwnedByCurrentCustomer = React.useCallback(
    (o: StoreOrder) => {
      if (!isTableLocked || !isProfileLocked) return false;
      const cleanCurrentName = customerName.trim().toLowerCase();
      if (!cleanCurrentName) return false;

      const myOrderIds = new Set(OrderStore.getMyOrderIds());
      if (!myOrderIds.has(o.id)) return false;

      if (o.tableNumber !== tableNumber) return false;

      const orderName = (o.customerName || '').trim().toLowerCase();
      if (!orderName || orderName !== cleanCurrentName) return false;

      const cleanCurrentEmail = customerEmail.trim().toLowerCase();
      const orderEmail = (o.customerEmail || '').trim().toLowerCase();
      if (cleanCurrentEmail && orderEmail && orderEmail !== cleanCurrentEmail) {
        return false;
      }

      const cleanCurrentWa = customerWhatsapp.trim();
      const orderWa = (o.customerWhatsapp || '').trim();
      if (cleanCurrentWa && orderWa && orderWa !== cleanCurrentWa) {
        return false;
      }

      return true;
    },
    [isTableLocked, isProfileLocked, tableNumber, customerName, customerEmail, customerWhatsapp]
  );

  const activeTableOrders = useMemo(() => {
    return allOrders
      .filter(
        (o) =>
          isOrderOwnedByCurrentCustomer(o) &&
          o.status !== 'lunas' &&
          o.status !== 'batal'
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [allOrders, isOrderOwnedByCurrentCustomer]);
  activeTableOrdersRef.current = activeTableOrders;

  const activeTableOrder = useMemo(() => {
    if (activeTableOrders.length === 0) return null;
    return activeTableOrders[activeOrderTabIdx] || activeTableOrders[0];
  }, [activeTableOrders, activeOrderTabIdx]);

  // Audio alert state & listener when status transitions to 'siap' (Siap Diantar)
  const [isSoundMuted, setIsSoundMuted] = useState(false);
  const [showReadyModal, setShowReadyModal] = useState<StoreOrder | null>(null);
  const prevStatusRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (isCashierRoute) return;
    if (activeTableOrder) {
      if (
        prevStatusRef.current &&
        prevStatusRef.current !== 'siap' &&
        activeTableOrder.status === 'siap'
      ) {
        if (!isSoundMuted) {
          playCustomerReadyChime(activeTableOrder.tableNumber);
        }
        setShowReadyModal(activeTableOrder);
      }
      prevStatusRef.current = activeTableOrder.status;
    } else {
      prevStatusRef.current = null;
    }
  }, [activeTableOrder, isSoundMuted, isCashierRoute]);

  // Find the latest unrated completed/lunas order for this session & customer identity
  const finishedTableOrder = useMemo(() => {
    if (isCashierRoute) return undefined;
    const matchedLunas = allOrders
      .filter(
        (o) =>
          isOrderOwnedByCurrentCustomer(o) &&
          o.status === 'lunas' &&
          !o.rating &&
          o.timestamp >= customerSessionStartedAt
      )
      .sort((a, b) => b.timestamp - a.timestamp);
    return matchedLunas[0];
  }, [allOrders, isCashierRoute, isOrderOwnedByCurrentCustomer, customerSessionStartedAt]);

  // Customer satisfaction rating state (Bintang 1-5)
  const [isRatingModalOpen, setIsRatingModalOpen] = useState(false);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingHoverStars, setRatingHoverStars] = useState(0);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [ratingAspects, setRatingAspects] = useState<string[]>([]);
  const [ratingSubmittedSuccess, setRatingSubmittedSuccess] = useState(false);
  const [lastRatedOrder, setLastRatedOrder] = useState<StoreOrder | null>(null);

  const ratingModalOrder = finishedTableOrder || (ratingSubmittedSuccess ? lastRatedOrder : null);

  // Sync or reset rating form inputs whenever the active finished order changes or modal opens
  useEffect(() => {
    if (finishedTableOrder?.rating) {
      setRatingStars(finishedTableOrder.rating.stars || 5);
      setRatingFeedback(finishedTableOrder.rating.feedback || '');
      setRatingAspects(finishedTableOrder.rating.aspects || []);
    } else if (!ratingSubmittedSuccess) {
      setRatingStars(5);
      setRatingFeedback('');
      setRatingAspects([]);
    }
    setRatingHoverStars(0);
  }, [finishedTableOrder?.id, isRatingModalOpen, ratingSubmittedSuccess]);

  // Auto-prompt rating modal once when order is marked 'lunas' and has no rating yet
  const hasAutoPromptedRatingRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (isCashierRoute) return;
    if (
      finishedTableOrder &&
      !finishedTableOrder.rating &&
      !activeTableOrder &&
      hasAutoPromptedRatingRef.current !== finishedTableOrder.id
    ) {
      hasAutoPromptedRatingRef.current = finishedTableOrder.id;
      const timer = setTimeout(() => {
        setIsRatingModalOpen(true);
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [finishedTableOrder, activeTableOrder, isCashierRoute]);

  const handleToggleAspect = (aspect: string) => {
    setRatingAspects((prev) =>
      prev.includes(aspect) ? prev.filter((a) => a !== aspect) : [...prev, aspect]
    );
  };

  const handleSubmitRating = (e: React.FormEvent) => {
    e.preventDefault();
    if (!finishedTableOrder) return;

    const targetOrder = finishedTableOrder;
    setLastRatedOrder(targetOrder);

    OrderStore.submitRating(targetOrder.id, {
      stars: ratingStars,
      feedback: ratingFeedback.trim() || undefined,
      aspects: ratingAspects.length > 0 ? ratingAspects : undefined,
      createdAt: Date.now(),
    });

    setRatingSubmittedSuccess(true);
    setTimeout(() => {
      setIsRatingModalOpen(false);
      setRatingSubmittedSuccess(false);
      setLastRatedOrder(null);
      showToast('Terima kasih atas ulasan bintang Anda!');
    }, 1500);
  };

  // Modal for configuring options before adding (e.g. Goreng vs Rebus)
  const [configuringItem, setConfiguringItem] = useState<MenuItem | null>(null);
  const [chosenOption, setChosenOption] = useState<string>('');
  const [itemNotes, setItemNotes] = useState<string>('');

  const runGeofenceVerification = React.useCallback(async () => {
    if (
      !accessSecurity.geofenceEnabled ||
      accessSecurity.geofenceLat === null ||
      accessSecurity.geofenceLng === null
    ) {
      setGeofenceResult({ status: 'ok', distanceMeters: 0 });
      setGeofenceState('ok');
      return;
    }

    setGeofenceState('checking');
    const res = await verifyCustomerGeofence(accessSecurity);
    setGeofenceResult(res);
    setGeofenceState(res.status === 'ok' ? 'ok' : 'blocked');
  }, [accessSecurity]);

  // Verify GPS Geofence automatically for customer view when geofencing is active
  useEffect(() => {
    if (isCashierRoute) return;
    if (
      !accessSecurity.geofenceEnabled ||
      accessSecurity.geofenceLat === null ||
      accessSecurity.geofenceLng === null
    ) {
      setGeofenceState('ok');
      setGeofenceResult(null);
      return;
    }
    void runGeofenceVerification();
  }, [
    isCashierRoute,
    accessSecurity.geofenceEnabled,
    accessSecurity.geofenceLat,
    accessSecurity.geofenceLng,
    accessSecurity.geofenceRadiusMeters,
    runGeofenceVerification,
  ]);

  // Watch live table session lock so Cashier unlock immediately resets customer session
  useEffect(() => {
    if (isCashierRoute || !isTableLocked || !accessSecurity.singleDeviceLockEnabled) {
      return;
    }
    let hasObservedOwnLock = false;
    const unsub = subscribeSingleTableSession(tableNumber, (session) => {
      if (!session) return;
      const isOwnedByMe =
        session.active &&
        session.deviceId === myDeviceId &&
        session.expiresAtMs > Date.now();
      if (isOwnedByMe) {
        hasObservedOwnLock = true;
        return;
      }
      if (
        hasObservedOwnLock ||
        (session.active && session.deviceId && session.deviceId !== myDeviceId && session.expiresAtMs > Date.now())
      ) {
        setIsTableLocked(false);
        setIsCustomerProfileModalOpen(false);
        try {
          sessionStorage.removeItem('legend_scanned_table');
        } catch {
          // ignore
        }
        if (session.active && session.deviceId !== myDeviceId && session.expiresAtMs > Date.now()) {
          setTableLockConflict({
            tableNumber,
            expiresAtMs: session.expiresAtMs,
          });
        } else {
          showToast(`Sesi ${tableNumber} telah diakhiri kasir. Scan ulang QR meja jika ingin memesan lagi.`);
        }
      }
    });
    return () => unsub();
  }, [isCashierRoute, isTableLocked, tableNumber, myDeviceId, accessSecurity.singleDeviceLockEnabled]);

  // Read URL param for table (e.g. ?meja=02 or ?meja=13) or validate saved session table
  useEffect(() => {
    if (isCashierRoute) return;
    if (typeof window === 'undefined') return;
    if (
      accessSecurity.geofenceEnabled &&
      accessSecurity.geofenceLat !== null &&
      accessSecurity.geofenceLng !== null &&
      geofenceState !== 'ok'
    ) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const mejaParam = params.get('meja') || params.get('table');
    if (mejaParam) {
      const num = parseInt(mejaParam.replace(/[^0-9]/g, ''), 10);
      if (!isNaN(num) && num >= 1 && num <= 13) {
        const formatted = `Meja ${String(num).padStart(2, '0')}`;
        const claimKey = `${formatted}:${accessSecurity.singleDeviceLockEnabled}:${myDeviceId}`;
        if (lastClaimedKeyRef.current === claimKey) return;
        lastClaimedKeyRef.current = claimKey;

        const savedName = sessionStorage.getItem('legend_customer_name');
        const savedEmail = sessionStorage.getItem('legend_customer_email');
        const savedWhatsapp = sessionStorage.getItem('legend_customer_whatsapp');
        const needsProfile = !savedName || !savedEmail || !savedWhatsapp;

        void attemptClaimTable(formatted, {
          openProfileModal: needsProfile,
        });
        return;
      }
    }

    // Validate previously scanned table in this session
    try {
      const savedTable = sessionStorage.getItem('legend_scanned_table');
      if (savedTable) {
        const claimKey = `${savedTable}:${accessSecurity.singleDeviceLockEnabled}:${myDeviceId}`;
        if (lastClaimedKeyRef.current === claimKey) return;
        lastClaimedKeyRef.current = claimKey;
        void attemptClaimTable(savedTable, { openProfileModal: false });
      }
    } catch {
      // ignore
    }
  }, [
    isCashierRoute,
    accessSecurity.singleDeviceLockEnabled,
    accessSecurity.geofenceEnabled,
    accessSecurity.geofenceLat,
    accessSecurity.geofenceLng,
    geofenceState,
    myDeviceId,
    attemptClaimTable,
  ]);

  // Filtered menu
  const filteredMenu = useMemo(() => {
    return menuCatalog.filter((item) => {
      const matchCat = selectedCategory === 'semua' || item.category === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.subCategory && item.subCategory.toLowerCase().includes(q));
      return matchCat && matchSearch;
    });
  }, [menuCatalog, selectedCategory, searchQuery]);

  // Cart summary
  const totalItems = cart.reduce((acc, c) => acc + c.quantity, 0);
  const totalPrice = cart.reduce((acc, c) => acc + c.menu.price * c.quantity, 0);

  // Trigger add item
  const handleInitiateAdd = (item: MenuItem) => {
    if (accessSecurity.singleDeviceLockEnabled && !isTableLocked) {
      setIsScannerOpen(true);
      showToast('Wajib scan QR Code meja yang tersedia terlebih dahulu.');
      return;
    }
    if (item.options && item.options.length > 0) {
      setConfiguringItem(item);
      setChosenOption(item.options[0]);
      setItemNotes('');
    } else {
      addToCartDirect(item);
    }
  };

  const addToCartDirect = (item: MenuItem, option?: string, notes?: string) => {
    const cartId = `${item.id}-${option || 'def'}-${notes || ''}`;
    setCart((prev) => {
      const existingIdx = prev.findIndex((c) => c.cartId === cartId);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx].quantity += 1;
        return next;
      }
      return [
        ...prev,
        {
          cartId,
          menu: item,
          quantity: 1,
          selectedOption: option,
          notes,
        },
      ];
    });
    showToast(`+1 ${item.name} ditambahkan`);
  };

  const handleConfirmConfiguredItem = () => {
    if (!configuringItem) return;
    addToCartDirect(configuringItem, chosenOption, itemNotes);
    setConfiguringItem(null);
  };

  // Decrement or remove
  const handleDecrementCart = (cartId: string) => {
    setCart((prev) => {
      const target = prev.find((c) => c.cartId === cartId);
      if (!target) return prev;
      if (target.quantity <= 1) {
        return prev.filter((c) => c.cartId !== cartId);
      }
      return prev.map((c) =>
        c.cartId === cartId ? { ...c, quantity: c.quantity - 1 } : c
      );
    });
  };

  // Increment
  const handleIncrementCart = (cartId: string) => {
    setCart((prev) =>
      prev.map((c) =>
        c.cartId === cartId ? { ...c, quantity: c.quantity + 1 } : c
      )
    );
  };

  // Remove
  const handleRemoveFromCart = (cartId: string) => {
    setCart((prev) => prev.filter((c) => c.cartId !== cartId));
  };

  // Submit Order
  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    if (
      accessSecurity.geofenceEnabled &&
      accessSecurity.geofenceLat !== null &&
      accessSecurity.geofenceLng !== null &&
      geofenceState !== 'ok'
    ) {
      void runGeofenceVerification();
      showToast('Pemesanan hanya dapat dilakukan saat berada di area restoran.');
      return;
    }

    if (!isTableLocked) {
      setIsCartOpen(false);
      setIsScannerOpen(true);
      showToast('Wajib memindai QR Code di meja Anda terlebih dahulu sebelum memesan.');
      return;
    }

    if (accessSecurity.singleDeviceLockEnabled) {
      const claimVerify = await claimTableSession(
        tableNumber,
        myDeviceId,
        accessSecurity.sessionTtlMinutes
      );
      if (!claimVerify.ok) {
        setIsCartOpen(false);
        setTableLockConflict({
          tableNumber,
          expiresAtMs: claimVerify.expiresAtMs,
          errorMessage: claimVerify.errorMessage,
        });
        showToast(`${tableNumber} sedang dikunci oleh perangkat lain.`);
        return;
      }
    }

    // Verify customer identity, email, and WhatsApp for receipt
    if (!customerName.trim() || !customerEmail.trim() || !customerWhatsapp.trim()) {
      setIsCustomerProfileModalOpen(true);
      showToast('Mohon lengkapi nama pemesan, email, dan nomor WhatsApp untuk struk pembayaran terlebih dahulu.');
      return;
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')} WIB`;

    const orderData: PlacedOrder = {
      orderNumber: `#LEGEND-${Math.floor(100 + Math.random() * 900)}`,
      tableNumber,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerWhatsapp: customerWhatsapp.trim(),
      items: [...cart],
      total: totalPrice,
      time: timeStr,
      paymentMethod: paymentMethod === 'qris' ? 'QRIS Online' : 'Bayar di Kasir',
      notes: orderNotes.trim() || undefined,
    };

    // Synchronize into centralized OrderStore for live Cashier POS & Kitchen Display
    const createdStoreOrder = OrderStore.addOrder({
      orderNumber: orderData.orderNumber,
      tableNumber: orderData.tableNumber,
      customerName: orderData.customerName,
      customerEmail: orderData.customerEmail,
      customerWhatsapp: orderData.customerWhatsapp,
      items: orderData.items,
      total: orderData.total,
      time: orderData.time,
      paymentMethod: orderData.paymentMethod,
      notes: orderData.notes,
    });

    setLastOrder(orderData);
    setReceiptToView(createdStoreOrder);
    setCart([]);
    setOrderNotes('');
    setIsCartOpen(false);
    setIsSuccessModalOpen(true);

    // E-Receipt & Struk WA baru dikirim setelah kasir menyatakan pesanan terbayar/lunas
    if (orderData.customerEmail || orderData.customerWhatsapp) {
      setEmailDeliveryStatus('waiting_payment');
      setEmailDeliveryMessage(
        `Struk resmi akan otomatis dikirim ke Email & WhatsApp Anda setelah pembayaran dinyatakan lunas oleh kasir.`
      );
    } else {
      setEmailDeliveryStatus('idle');
      setEmailDeliveryMessage('');
    }
  };

  // Dedicated Cashier & Kitchen POS Routing
  if (isCashierRoute) {
    if (!authReady) {
      return (
        <div
          className={`min-h-screen flex items-center justify-center p-4 ${
            isDark ? 'bg-neutral-950 text-neutral-300' : 'bg-neutral-100 text-neutral-700'
          }`}
        >
          <div className="text-center space-y-2">
            <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold">Memeriksa sesi akun staf...</p>
          </div>
        </div>
      );
    }

    if (!staffRole) {
      return (
        <StaffLoginScreen
          onLoginSuccess={handleStaffLoginSuccess}
          onBackToCustomer={handleBackToCustomerFromStaff}
        />
      );
    }

    if (staffRole === 'superadmin') {
      return (
        <SuperAdminDashboard
          onBackToCustomer={handleBackToCustomerFromStaff}
          onLogout={handleStaffLogout}
        />
      );
    }

    return (
      <CashierPOS
        onBackToCustomer={handleBackToCustomerFromStaff}
        onLogout={handleStaffLogout}
      />
    );
  }

  // Geofence Gate Screen: Blocks customer access when outside restaurant radius
  if (
    accessSecurity.geofenceEnabled &&
    accessSecurity.geofenceLat !== null &&
    accessSecurity.geofenceLng !== null &&
    geofenceState !== 'ok'
  ) {
    const isCheckingLoc = geofenceState === 'checking' || geofenceState === 'idle';
    const distanceLabel =
      typeof geofenceResult?.distanceMeters === 'number'
        ? geofenceResult.distanceMeters >= 1000
          ? `${(geofenceResult.distanceMeters / 1000).toFixed(2)} km`
          : `${geofenceResult.distanceMeters} meter`
        : null;

    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 font-sans ${
          isDark ? 'bg-[#0B0B0D] text-neutral-100' : 'bg-[#F6F6F4] text-neutral-900'
        }`}
      >
        <div
          className={`w-full max-w-md rounded-3xl border p-6 sm:p-8 shadow-2xl text-center space-y-5 ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}
        >
          <div className="flex justify-center">
            <BrandLogo size="sm" />
          </div>

          <div
            className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center border ${
              isCheckingLoc
                ? isDark
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                  : 'bg-amber-100 border-amber-300 text-amber-700'
                : isDark
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                : 'bg-rose-100 border-rose-300 text-rose-700'
            }`}
          >
            {isCheckingLoc ? (
              <RefreshCw className="w-7 h-7 animate-spin" />
            ) : (
              <MapPin className="w-7 h-7" />
            )}
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-serif font-semibold tracking-tight">
              {isCheckingLoc
                ? 'Memverifikasi Lokasi Restoran...'
                : geofenceResult?.status === 'permission_denied'
                ? 'Izin Lokasi (GPS) Diperlukan'
                : 'Khusus Pengunjung di Area Resto'}
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              {isCheckingLoc
                ? 'Sistem sedang memastikan perangkat Anda berada di dalam area Legend Resto \'N Music Lounge.'
                : geofenceResult?.message ||
                  'Menu & pemesanan QR meja hanya dapat diakses saat Anda berada langsung di lokasi restoran.'}
            </p>
          </div>

          {!isCheckingLoc && (
            <div
              className={`p-3.5 rounded-2xl border text-left text-xs space-y-1.5 ${
                isDark ? 'bg-neutral-950/70 border-neutral-800 text-neutral-300' : 'bg-neutral-50 border-neutral-200 text-neutral-700'
              }`}
            >
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block">{RESTO_INFO.name}</span>
                  <span className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    {RESTO_INFO.shortAddress}
                  </span>
                </div>
              </div>
              {distanceLabel && (
                <div className={`pt-1.5 border-t flex items-center justify-between text-[11px] font-mono ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <span>Jarak terdeteksi:</span>
                  <strong className={isDark ? 'text-rose-400' : 'text-rose-700'}>
                    {distanceLabel} (maks. {accessSecurity.geofenceRadiusMeters} m)
                  </strong>
                </div>
              )}
            </div>
          )}

          {!isCheckingLoc && (
            <button
              type="button"
              onClick={() => void runGeofenceVerification()}
              className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs sm:text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Cek Ulang Lokasi GPS</span>
            </button>
          )}

          <div className={`pt-3 border-t flex items-center justify-between text-[11px] ${isDark ? 'border-neutral-800 text-neutral-500' : 'border-neutral-200 text-neutral-500'}`}>
            <span>Anda kasir atau pemilik resto?</span>
            <button
              type="button"
              onClick={handleOpenStaffLogin}
              className={`font-semibold underline cursor-pointer ${isDark ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'}`}
            >
              Login Staf / Kasir
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full-Page Gate 1: Verifying table availability before entering menu (zero menu flash)
  if (isClaimingTable && accessSecurity.singleDeviceLockEnabled) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 font-sans ${
          isDark ? 'bg-[#0B0B0D] text-neutral-100' : 'bg-[#F6F6F4] text-neutral-900'
        }`}
      >
        <div
          className={`w-full max-w-md rounded-3xl border p-6 sm:p-8 shadow-2xl text-center space-y-5 ${
            isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
          }`}
        >
          <div className="flex justify-center">
            <BrandLogo size="sm" />
          </div>
          <div
            className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center border ${
              isDark
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                : 'bg-amber-100 border-amber-300 text-amber-700'
            }`}
          >
            <RefreshCw className="w-7 h-7 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-serif font-semibold tracking-tight">
              Memverifikasi Ketersediaan Meja...
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Sistem sedang memastikan meja kosong dan belum terkunci oleh perangkat lain.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Full-Page Gate 2: Rejected / Occupied Table Blocker (never allows entering menu!)
  if (tableLockConflict && accessSecurity.singleDeviceLockEnabled) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 font-sans ${
          isDark ? 'bg-[#0B0B0D] text-neutral-100' : 'bg-[#F6F6F4] text-neutral-900'
        }`}
      >
        <div
          className={`w-full max-w-md rounded-3xl border p-6 sm:p-8 shadow-2xl text-center space-y-5 ${
            isDark ? 'bg-neutral-900 border-rose-500/40 text-neutral-100' : 'bg-white border-rose-300 text-neutral-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <BrandLogo size="sm" />
            <button
              type="button"
              onClick={toggleTheme}
              className={`w-9 h-9 rounded-lg border transition-colors flex items-center justify-center cursor-pointer ${
                isDark
                  ? 'bg-neutral-800/80 hover:bg-neutral-800 text-amber-400 border-neutral-700/80'
                  : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border-neutral-200'
              }`}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-neutral-700" />}
            </button>
          </div>

          <div
            className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center border ${
              isDark
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                : 'bg-rose-100 border-rose-300 text-rose-700'
            }`}
          >
            <ShieldAlert className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <p className={`text-xs font-mono font-bold ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
              {tableLockConflict.tableNumber} · Akses Ditolak (1 Perangkat Aktif)
            </p>
            <h1 className="text-xl font-serif font-semibold tracking-tight">
              {tableLockConflict.errorMessage
                ? 'Gagal Memverifikasi Meja'
                : `${tableLockConflict.tableNumber} Sudah Terisi`}
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              {tableLockConflict.errorMessage ||
                `${tableLockConflict.tableNumber} saat ini sedang digunakan oleh perangkat lain. Untuk mencegah pesanan ganda di meja yang sama, pelanggan lain tidak dapat membuka menu dari QR meja ini.`}
            </p>
          </div>

          <div
            className={`p-3 rounded-2xl border text-left text-[11px] leading-relaxed flex items-start gap-2 ${
              isDark ? 'bg-neutral-950/70 border-neutral-800 text-neutral-300' : 'bg-neutral-50 border-neutral-200 text-neutral-700'
            }`}
          >
            <Smartphone className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>
              Jika meja ini sebenarnya sudah kosong atau Anda baru berganti HP, silakan minta kasir menekan{' '}
              <strong>Buka Kunci HP</strong> di Denah Meja kasir lalu coba akses lagi.
            </span>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isClaimingTable}
              onClick={() =>
                void attemptClaimTable(tableLockConflict.tableNumber, {
                  openProfileModal: !customerName || !customerEmail || !customerWhatsapp,
                  previousTableIfSwitching: tableLockConflict.fallbackTable || null,
                  toastOnSuccess: `${tableLockConflict.tableNumber} berhasil diklaim oleh perangkat Anda!`,
                })
              }
              className="w-full py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-neutral-950 font-semibold text-xs sm:text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isClaimingTable ? 'animate-spin' : ''}`} />
              <span>{isClaimingTable ? 'Memeriksa...' : 'Coba Akses Meja Ini Lagi'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className={`w-full py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                isDark
                  ? 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200'
                  : 'bg-neutral-100 hover:bg-neutral-200 border-neutral-300 text-neutral-800'
              }`}
            >
              <Camera className="w-4 h-4 text-amber-500" />
              <span>Scan QR Meja Lain</span>
            </button>

            {tableLockConflict.fallbackTable && (
              <button
                type="button"
                onClick={() => {
                  const backTable = tableLockConflict.fallbackTable!;
                  setTableLockConflict(null);
                  setTableNumber(backTable);
                  setIsTableLocked(true);
                }}
                className={`w-full py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                }`}
              >
                <ArrowRight className="w-4 h-4 rotate-180" />
                <span>Kembali ke {tableLockConflict.fallbackTable} (Meja Anda)</span>
              </button>
            )}
          </div>

          <div className={`pt-3 border-t flex items-center justify-between text-[11px] ${isDark ? 'border-neutral-800 text-neutral-500' : 'border-neutral-200 text-neutral-500'}`}>
            <span>Anda kasir atau pemilik resto?</span>
            <button
              type="button"
              onClick={handleOpenStaffLogin}
              className={`font-semibold underline cursor-pointer ${isDark ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'}`}
            >
              Login Staf / Kasir
            </button>
          </div>
        </div>

        <CameraQRScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleScanSuccess}
          currentTable={tableLockConflict.fallbackTable || 'Belum dapat meja'}
        />
      </div>
    );
  }

  // Full-Page Gate 3: Require valid QR table scan before entering menu when Single-Device Lock is active
  if (
    accessSecurity.singleDeviceLockEnabled &&
    !isTableLocked &&
    !isSuccessModalOpen &&
    !isRatingModalOpen &&
    !isCustomerReceiptModalOpen
  ) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 font-sans ${
          isDark ? 'bg-[#0B0B0D] text-neutral-100' : 'bg-[#F6F6F4] text-neutral-900'
        }`}
      >
        <div
          className={`w-full max-w-md rounded-3xl border p-6 sm:p-8 shadow-2xl text-center space-y-5 ${
            isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <BrandLogo size="sm" />
            <button
              type="button"
              onClick={toggleTheme}
              className={`w-9 h-9 rounded-lg border transition-colors flex items-center justify-center cursor-pointer ${
                isDark
                  ? 'bg-neutral-800/80 hover:bg-neutral-800 text-amber-400 border-neutral-700/80'
                  : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border-neutral-200'
              }`}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-neutral-700" />}
            </button>
          </div>

          <div
            className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center border ${
              isDark
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                : 'bg-amber-100 border-amber-300 text-amber-700'
            }`}
          >
            <QrCode className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-serif font-semibold tracking-tight">
              Scan QR Meja untuk Membuka Menu
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              Silakan pindai QR Code yang tertera di meja Anda. Setiap meja dikunci khusus untuk 1 perangkat aktif agar tidak terjadi pesanan ganda.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs sm:text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>Scan QR Code Meja Sekarang</span>
          </button>

          <div className={`pt-3 border-t flex items-center justify-between text-[11px] ${isDark ? 'border-neutral-800 text-neutral-500' : 'border-neutral-200 text-neutral-500'}`}>
            <span>Anda kasir atau pemilik resto?</span>
            <button
              type="button"
              onClick={handleOpenStaffLogin}
              className={`font-semibold underline cursor-pointer ${isDark ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'}`}
            >
              Login Staf / Kasir
            </button>
          </div>
        </div>

        <CameraQRScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleScanSuccess}
          currentTable="Belum scan meja"
        />

        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -20, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: -20, x: '-50%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className={`fixed top-4 left-1/2 z-50 border text-xs font-bold px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 backdrop-blur-md ${
                isDark
                  ? 'bg-neutral-900/95 border-amber-500/50 text-neutral-100'
                  : 'bg-white/95 border-amber-400 text-neutral-900'
              }`}
            >
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen ${
        isDark ? 'bg-[#0B0B0D] text-neutral-100' : 'bg-[#F6F6F4] text-neutral-900'
      } flex justify-center selection:bg-amber-500 selection:text-neutral-950 font-sans transition-colors duration-200`}
    >
      {/* App Container - Responsive Editorial Frame */}
      <div
        className={`w-full max-w-5xl ${
          isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200 text-neutral-900'
        } lg:border-x min-h-screen flex flex-col pb-24 relative transition-colors duration-200`}
      >
        {/* Top Header — Clean Single-Row Navigation */}
        <header
          className={`sticky top-0 z-30 ${
            isDark ? 'bg-neutral-900/95 border-neutral-800' : 'bg-white/95 border-neutral-200'
          } backdrop-blur-md border-b px-4 sm:px-6 py-3 flex items-center justify-between gap-4 transition-colors duration-200`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleOpenStaffLogin}
              className="flex items-center cursor-pointer select-none active:opacity-80 transition-opacity text-left bg-transparent border-none p-0 shrink-0"
              title="Klik untuk membuka Login Kasir / Super Admin"
            >
              <BrandLogo size="sm" />
            </button>
            {isTableLocked && (
              <div
                className={`hidden sm:flex items-center gap-1.5 text-xs pl-3 border-l min-w-0 ${
                  isDark ? 'border-neutral-800 text-neutral-400' : 'border-neutral-200 text-neutral-600'
                }`}
                title="Nomor meja dan nama pemesan terkunci otomatis dari hasil scan QR"
              >
                <Lock className={`w-3 h-3 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                <span className={`font-semibold whitespace-nowrap ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                  {tableNumber}
                </span>
                {customerName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[160px]">{customerName}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              className={`w-9 h-9 rounded-lg border transition-colors duration-150 flex items-center justify-center cursor-pointer active:scale-[0.98] ${
                isDark
                  ? 'bg-neutral-800/80 hover:bg-neutral-800 text-amber-400 border-neutral-700/80'
                  : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border-neutral-200'
              }`}
              title={isDark ? 'Beralih ke Mode Terang (Light Mode)' : 'Beralih ke Mode Gelap (Dark Mode)'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-neutral-700" />}
            </button>

            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className={`h-9 px-2.5 sm:px-3 rounded-lg border transition-colors duration-150 flex items-center gap-1.5 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-neutral-800/80 hover:bg-neutral-800 text-neutral-200 border-neutral-700/80'
                  : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-800 border-neutral-200'
              }`}
              title={isTableLocked ? 'Pindai QR meja baru dengan kamera ponsel' : 'Wajib pindai QR Code meja dengan kamera ponsel'}
            >
              <Camera className={`w-4 h-4 stroke-[1.75] ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
              <span className="text-xs font-medium hidden sm:inline">
                {isTableLocked ? 'Pindah Meja' : 'Scan Meja'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="relative h-9 px-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 transition-colors duration-150 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
              aria-label="Lihat Keranjang"
            >
              <ShoppingBag className="w-4 h-4 stroke-[2]" />
              <span className="hidden sm:inline">Keranjang</span>
              <AnimatePresence>
                {totalItems > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="ml-0.5 bg-neutral-950 text-amber-400 text-[10px] font-bold font-mono tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center"
                  >
                    {totalItems}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </div>
        </header>

        {/* Editorial Welcome Hero */}
        <section
          className={`px-4 sm:px-6 pt-6 sm:pt-8 pb-5 border-b transition-colors duration-200 ${
            isDark ? 'border-neutral-800' : 'border-neutral-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-1.5">
              {isTableLocked ? (
                <div
                  className={`flex items-center gap-1.5 text-xs ${
                    isDark ? 'text-amber-400' : 'text-amber-700'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-medium">{tableNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>Terkunci otomatis via QR</span>
                </div>
              ) : (
                <p className={`text-xs font-medium ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                  Legend Resto &apos;N Music Lounge · Pemesanan Meja
                </p>
              )}

              <h1
                className={`text-2xl sm:text-4xl font-serif font-semibold tracking-tight leading-tight ${
                  isDark ? 'text-neutral-50' : 'text-neutral-900'
                }`}
              >
                {isTableLocked && customerName
                  ? `Selamat datang, ${customerName}`
                  : isTableLocked
                  ? `Pesanan untuk ${tableNumber}`
                  : 'Kuliner Hangat & Musik Live'}
              </h1>

              <p
                className={`text-xs sm:text-sm leading-relaxed ${
                  isDark ? 'text-neutral-400' : 'text-neutral-600'
                }`}
              >
                {isTableLocked && customerEmail
                  ? `Struk digital dikirim ke ${customerEmail}${customerWhatsapp ? ` · WA ${formatWhatsappDisplay(customerWhatsapp)}` : ''}.`
                  : isTableLocked
                  ? 'Nomor meja terkunci sesuai QR di meja Anda. Pilih hidangan lalu lengkapi data pemesan saat checkout.'
                  : 'Olahan kambing pilihan, iga sapi slow-cooked, nasi & mie wok-hei, snack lounge, dan minuman segar.'}
              </p>
            </div>

            {isTableLocked && (
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                className={`self-start sm:self-end inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer border whitespace-nowrap shrink-0 ${
                  isDark
                    ? 'bg-neutral-800/80 hover:bg-neutral-800 text-neutral-200 border-neutral-700'
                    : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-800 border-neutral-200'
                }`}
              >
                <Camera className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                <span>Pindah Meja</span>
              </button>
            )}
          </div>
        </section>

        {/* Live Order Tracker for This Table (Pelacak Status Pesanan Meja) */}
        <AnimatePresence>
          {activeTableOrder && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className={`mx-4 sm:mx-6 mt-5 rounded-xl p-4 space-y-3 border transition-colors ${
                isDark
                  ? 'bg-neutral-950/60 border-neutral-800'
                  : 'bg-neutral-50/90 border-neutral-200 text-neutral-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2.5 border-b gap-2 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                <div className="flex items-center gap-2 min-w-0 text-xs">
                  <span className={`font-semibold truncate ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                    Pesanan {activeTableOrder.tableNumber}
                  </span>
                  <span aria-hidden="true" className={isDark ? 'text-neutral-600' : 'text-neutral-400'}>·</span>
                  <span className={`font-mono text-[11px] tabular-nums hidden xs:inline ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    {activeTableOrder.orderNumber}
                  </span>
                  {activeTableOrders.length > 1 && (
                    <>
                      <span aria-hidden="true" className={isDark ? 'text-neutral-600' : 'text-neutral-400'}>·</span>
                      <span className={`text-[11px] font-medium whitespace-nowrap ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                        {activeTableOrders.length} tiket aktif
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Sound mute toggle button */}
                  <button
                    type="button"
                    onClick={() => setIsSoundMuted(!isSoundMuted)}
                    className={`p-1 rounded-lg border text-[10px] flex items-center transition-colors cursor-pointer ${
                      !isSoundMuted
                        ? isDark
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-amber-100 border-amber-300 text-amber-800'
                        : isDark
                        ? 'bg-neutral-800 border-neutral-700 text-neutral-500'
                        : 'bg-neutral-100 border-neutral-300 text-neutral-500'
                    }`}
                    title={!isSoundMuted ? 'Notifikasi suara aktif' : 'Notifikasi suara dimatikan'}
                  >
                    {!isSoundMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedActiveOrderDetails(activeTableOrder)}
                    className={`text-[11px] font-bold underline ml-1 cursor-pointer ${
                      isDark ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'
                    }`}
                  >
                    Menu ({activeTableOrder.items.length})
                  </button>
                </div>
              </div>

              {/* Multi-Order Ticket Tabs for this Table */}
              {activeTableOrders.length > 1 && (
                <div className={`p-1.5 rounded-xl flex items-center gap-1.5 overflow-x-auto no-scrollbar border ${
                  isDark ? 'bg-neutral-950/70 border-neutral-800' : 'bg-neutral-100 border-neutral-200'
                }`}>
                  <span className={`text-[10px] font-bold shrink-0 px-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Pilih Tiket:
                  </span>
                  {activeTableOrders.map((ord, idx) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setActiveOrderTabIdx(idx)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border transition-all cursor-pointer ${
                        ord.id === activeTableOrder.id
                          ? 'bg-amber-500 text-neutral-950 border-amber-400 shadow-sm font-black'
                          : isDark
                          ? 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:text-neutral-200'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:text-neutral-900 shadow-2xs'
                      }`}
                    >
                      {ord.orderNumber} ({ord.status === 'menunggu' ? 'Diterima' : ord.status === 'dimasak' ? 'Dimasak' : 'Siap Saji'})
                    </button>
                  ))}
                </div>
              )}

              {/* Ready Banner when Status is 'Siap Diantar' */}
              {activeTableOrder.status === 'siap' && (
                <div
                  className={`p-3 border rounded-xl flex items-center justify-between gap-3 ${
                    isDark
                      ? 'bg-emerald-950/60 border-emerald-500/50'
                      : 'bg-emerald-50 border-emerald-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className={`text-xs font-semibold block truncate ${isDark ? 'text-emerald-300' : 'text-emerald-900'}`}>
                        Pesanan Siap Disajikan
                      </span>
                      <span className={`text-[11px] block leading-tight ${isDark ? 'text-emerald-200/80' : 'text-emerald-700'}`}>
                        Pelayan sedang membawa hidangan ke meja Anda.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => playCustomerReadyChime(activeTableOrder.tableNumber)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Bunyikan
                  </button>
                </div>
              )}

              {/* 3-Step Stepper Progress Bar */}
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-3 gap-1.5 relative">
                  {/* Step 1 */}
                  <div
                    className={`text-center space-y-1 p-2 rounded-xl transition-all border ${
                      activeTableOrder.status === 'menunggu'
                        ? isDark
                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 ring-1 ring-amber-500/30'
                          : 'bg-amber-50 border-amber-400 text-amber-900 ring-1 ring-amber-400/40'
                        : isDark
                        ? 'bg-neutral-800/80 border-neutral-700/60 text-emerald-400'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 mx-auto rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                        activeTableOrder.status !== 'menunggu'
                          ? isDark
                            ? 'bg-neutral-900 text-emerald-400'
                            : 'bg-emerald-600 text-white'
                          : isDark
                          ? 'bg-neutral-900 text-amber-300'
                          : 'bg-amber-500 text-neutral-950'
                      }`}
                    >
                      {activeTableOrder.status !== 'menunggu' ? '✓' : '1'}
                    </div>
                    <span className="text-[10px] font-bold block leading-tight">
                      {activeTableOrder.status === 'menunggu' &&
                      isQrisPayment(activeTableOrder.paymentMethod) &&
                      !activeTableOrder.isPaid
                        ? 'Menunggu QRIS'
                        : 'Diterima Kasir'}
                    </span>
                    <span
                      className={`text-[9px] block leading-tight ${
                        activeTableOrder.status !== 'menunggu'
                          ? isDark
                            ? 'text-neutral-400'
                            : 'text-emerald-700'
                          : isDark
                          ? 'text-amber-200/80'
                          : 'text-amber-700'
                      }`}
                    >
                      {activeTableOrder.status === 'menunggu' &&
                      isQrisPayment(activeTableOrder.paymentMethod) &&
                      !activeTableOrder.isPaid
                        ? 'Belum bayar'
                        : 'KOT dicetak'}
                    </span>
                  </div>

                  {/* Step 2 */}
                  <div
                    className={`text-center space-y-1 p-2 rounded-xl transition-all border ${
                      activeTableOrder.status === 'dimasak'
                        ? isDark
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-sm ring-1 ring-amber-500/30'
                          : 'bg-amber-50 border-amber-400 text-amber-900 shadow-sm ring-1 ring-amber-400/40'
                        : activeTableOrder.status === 'siap'
                        ? isDark
                          ? 'bg-neutral-800/80 border-neutral-700/60 text-emerald-400'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : isDark
                        ? 'bg-neutral-900/60 text-neutral-500 border-neutral-800'
                        : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 mx-auto rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                        activeTableOrder.status === 'dimasak'
                          ? isDark
                            ? 'bg-neutral-900 text-amber-300'
                            : 'bg-amber-500 text-neutral-950'
                          : activeTableOrder.status === 'siap'
                          ? isDark
                            ? 'bg-neutral-900 text-emerald-400'
                            : 'bg-emerald-600 text-white'
                          : isDark
                          ? 'bg-neutral-900 text-neutral-400'
                          : 'bg-neutral-200 text-neutral-600'
                      }`}
                    >
                      {activeTableOrder.status === 'siap' ? '✓' : '2'}
                    </div>
                    <span className="text-[10px] font-bold block leading-tight">
                      Dimasak Koki
                    </span>
                    <span
                      className={`text-[9px] block leading-tight ${
                        activeTableOrder.status === 'dimasak'
                          ? isDark
                            ? 'text-amber-200/80'
                            : 'text-amber-700'
                          : activeTableOrder.status === 'siap'
                          ? isDark
                            ? 'text-neutral-400'
                            : 'text-emerald-700'
                          : 'text-neutral-500'
                      }`}
                    >
                      Di dapur
                    </span>
                  </div>

                  {/* Step 3 */}
                  <div
                    className={`text-center space-y-1 p-2 rounded-xl transition-colors border ${
                      activeTableOrder.status === 'siap'
                        ? isDark
                          ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-400 text-emerald-900'
                        : isDark
                        ? 'bg-neutral-900/60 text-neutral-500 border-neutral-800'
                        : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 mx-auto rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                        activeTableOrder.status === 'siap'
                          ? isDark
                            ? 'bg-neutral-900 text-emerald-300'
                            : 'bg-emerald-600 text-white'
                          : isDark
                          ? 'bg-neutral-900 text-neutral-400'
                          : 'bg-neutral-200 text-neutral-600'
                      }`}
                    >
                      {activeTableOrder.status === 'siap' ? '✓' : '3'}
                    </div>
                    <span className="text-[10px] font-black block leading-tight">
                      Siap Diantar
                    </span>
                    <span
                      className={`text-[9px] block leading-tight ${
                        activeTableOrder.status === 'siap'
                          ? isDark
                            ? 'text-emerald-200'
                            : 'text-emerald-700'
                          : 'text-neutral-500'
                      }`}
                    >
                      Ke meja Anda
                    </span>
                  </div>
                </div>

                <div
                  className={`p-2.5 rounded-xl border text-[11px] flex flex-col gap-2 ${
                    activeTableOrder.status === 'menunggu' &&
                    isQrisPayment(activeTableOrder.paymentMethod) &&
                    !activeTableOrder.isPaid
                      ? isDark
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-100'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                      : isDark
                      ? 'bg-neutral-950/70 border-neutral-800 text-neutral-300'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-700'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <UtensilsCrossed className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isDark ? 'text-amber-400' : 'text-amber-600'}`} />
                    <p className="leading-relaxed">
                      {activeTableOrder.status === 'menunggu' &&
                        isQrisPayment(activeTableOrder.paymentMethod) &&
                        !activeTableOrder.isPaid &&
                        'Menunggu pembayaran QRIS & verifikasi kasir. Pesanan baru akan diproses dan dimasak setelah kasir mengonfirmasi pembayaran Anda.'}
                      {activeTableOrder.status === 'menunggu' &&
                        (!isQrisPayment(activeTableOrder.paymentMethod) || activeTableOrder.isPaid) &&
                        'Kasir telah menerima pesanan dan mencetak lembar tiket KOT. Koki sedang menyiapkan bahan.'}
                      {activeTableOrder.status === 'dimasak' &&
                        'Koki sedang meracik pesanan Anda di dapur. Pelayan akan mengantar begitu matang.'}
                      {activeTableOrder.status === 'siap' &&
                        'Makanan telah selesai dimasak! Pelayan sedang membawa nampan hidangan menuju meja Anda.'}
                    </p>
                  </div>
                  {activeTableOrder.status === 'menunggu' &&
                    isQrisPayment(activeTableOrder.paymentMethod) &&
                    !activeTableOrder.isPaid && (
                      <button
                        type="button"
                        onClick={() => setQrisModalOrder(activeTableOrder)}
                        className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-[11px] rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Lihat &amp; Unduh QRIS Statis Resto</span>
                      </button>
                    )}
                </div>

                {activeTableOrder.notes && (
                  <div
                    className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                      isDark
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-amber-50 border-amber-300'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-1.5 font-bold text-[11px] ${
                        isDark ? 'text-amber-300' : 'text-amber-800'
                      }`}
                    >
                      <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                      <span>Catatan / Request Khusus Seluruh Pesanan:</span>
                    </div>
                    <p
                      className={`italic pl-5 text-[11px] leading-relaxed ${
                        isDark ? 'text-amber-100' : 'text-amber-950'
                      }`}
                    >
                      "{activeTableOrder.notes}"
                    </p>
                  </div>
                )}

              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Customer Rating Prompt Card (Saat pesanan selesai & lunas) */}
        <AnimatePresence>
          {!activeTableOrder && finishedTableOrder && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className={`mx-4 sm:mx-6 mt-5 border rounded-xl p-4 space-y-2 transition-colors ${
                isDark
                  ? 'bg-neutral-950/60 border-neutral-800 text-neutral-100'
                  : 'bg-neutral-50/90 border-neutral-200 text-neutral-900'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                    isDark
                      ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                      : 'bg-amber-100 text-amber-600 border-amber-300'
                  }`}>
                    <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
                  </div>
                  <div>
                    <span className={`text-xs font-black block ${isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                      {finishedTableOrder.rating
                        ? `Ulasan Anda (${finishedTableOrder.tableNumber})`
                        : `Pesanan Selesai · ${finishedTableOrder.tableNumber}`}
                    </span>
                    <span className={`text-[10px] font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      {finishedTableOrder.orderNumber} · Lunas ({finishedTableOrder.paymentMethod})
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsRatingModalOpen(true)}
                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-neutral-950 text-[11px] font-black rounded-xl transition-all shadow-xs shrink-0 cursor-pointer"
                >
                  {finishedTableOrder.rating ? 'Ubah Rating' : 'Beri Ulasan'}
                </button>
              </div>

              {finishedTableOrder.rating ? (
                <div className={`pt-1.5 border-t space-y-1 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center text-amber-500">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < finishedTableOrder.rating!.stars
                              ? 'fill-amber-400 text-amber-500'
                              : isDark
                              ? 'text-neutral-600'
                              : 'text-neutral-300'
                          }`}
                        />
                      ))}
                    </div>
                    <span className={`text-[11px] font-bold ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                      {finishedTableOrder.rating.stars}.0 / 5.0
                    </span>
                  </div>
                  {finishedTableOrder.rating.feedback && (
                    <p
                      className={`text-[11px] italic p-2 rounded-xl border ${
                        isDark
                          ? 'text-neutral-300 bg-neutral-950/70 border-neutral-800/80'
                          : 'text-neutral-700 bg-neutral-50 border-neutral-200'
                      }`}
                    >
                      "{finishedTableOrder.rating.feedback}"
                    </p>
                  )}
                  {finishedTableOrder.rating.aspects && finishedTableOrder.rating.aspects.length > 0 && (
                    <p className={`text-[11px] pt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      {finishedTableOrder.rating.aspects.join(' · ')}
                    </p>
                  )}
                </div>
              ) : (
                <p className={`text-[11px] pt-1 leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Bagikan kepuasan kuliner & suasana musik Anda di Legend Lounge. Ulasan Anda membantu kami mengevaluasi layanan resto.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Dynamic Popular & Most Ordered Recommendations */}
        <PopularRecommendations
          allOrders={allOrders}
          menuCatalog={menuCatalog}
          cart={cart}
          onAddToCart={handleInitiateAdd}
          formatRupiah={formatRupiah}
        />

        {/* Menu Catalog Section */}
        <main className="px-4 sm:px-6 pt-6 flex-1 space-y-5">
          {/* Section Heading + Search */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div>
              <h2
                className={`text-xl sm:text-2xl font-serif font-semibold tracking-tight ${
                  isDark ? 'text-neutral-100' : 'text-neutral-900'
                }`}
              >
                Daftar Menu
              </h2>
              <p className={`text-xs mt-0.5 tabular-nums ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                {filteredMenu.length} pilihan tersedia
                {searchQuery && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className={`underline cursor-pointer ${
                        isDark ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'
                      }`}
                    >
                      Reset pencarian
                    </button>
                  </>
                )}
              </p>
            </div>

            <div className="relative flex items-center w-full md:w-72">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari sate, iga bakar, jus..."
                className={`w-full pl-9 pr-3.5 py-2 text-xs rounded-lg focus:outline-none transition-colors ${
                  isDark
                    ? 'text-neutral-100 bg-neutral-800/70 focus:bg-neutral-800 border border-neutral-700/80 focus:border-amber-500 placeholder:text-neutral-500'
                    : 'text-neutral-900 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-amber-600 placeholder:text-neutral-400'
                }`}
              />
            </div>
          </div>

          {/* Category Horizontal Interactive Filter */}
          <div
            className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-3 border-b ${
              isDark ? 'border-neutral-800' : 'border-neutral-200'
            }`}
          >
            {CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`relative px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? 'text-neutral-950 font-semibold'
                      : isDark
                      ? 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800/80'
                      : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeCategoryPill"
                      transition={{ type: 'spring', damping: 28, stiffness: 380 }}
                      className="absolute inset-0 bg-amber-500 rounded-lg"
                    />
                  )}
                  <span className="relative z-10">{cat.label}</span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${selectedCategory}-${searchQuery}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {filteredMenu.length === 0 ? (
                <div className="py-16 text-center text-neutral-500 space-y-2">
                  <UtensilsCrossed className="w-9 h-9 mx-auto stroke-[1.25] text-neutral-500" />
                  <p className={`text-sm font-semibold ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>
                    Menu tidak ditemukan
                  </p>
                  <p className="text-xs text-neutral-500">
                    Coba kata kunci lain atau pilih kategori Semua Menu.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                  {filteredMenu.map((item) => {
                    const totalInCartForThisItem = cart
                      .filter((c) => c.menu.id === item.id)
                      .reduce((sum, c) => sum + c.quantity, 0);
                    const isSoldOut = soldOutItems.includes(item.id);

                    return (
                      <article
                        key={item.id}
                        className={`p-3.5 rounded-xl border flex gap-3.5 items-start transition-colors duration-150 ${
                          isDark
                            ? 'bg-neutral-900 border-neutral-800 hover:border-neutral-700'
                            : 'bg-white border-neutral-200 hover:border-neutral-300 text-neutral-900'
                        }`}
                      >
                        {/* Media Thumbnail with Built-In Resilient Fallback */}
                        <div
                          className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-lg overflow-hidden shrink-0 flex items-center justify-center ${
                            isDark ? 'bg-neutral-800' : 'bg-neutral-100'
                          }`}
                        >
                          <div className="text-center p-2 pointer-events-none select-none">
                            <Music className={`w-5 h-5 mx-auto mb-1 stroke-[1.25] ${isDark ? 'text-neutral-600' : 'text-neutral-400'}`} />
                            <span className={`text-[10px] block truncate max-w-[72px] ${isDark ? 'text-neutral-500' : 'text-neutral-500'}`}>
                              {item.category.replace('_', ' ')}
                            </span>
                          </div>

                          {item.image && (
                            <img
                              src={item.image}
                              alt={item.name}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = 'none';
                              }}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          )}

                          {isSoldOut && (
                            <span className="absolute inset-0 bg-neutral-950/75 flex items-center justify-center text-[11px] font-semibold text-neutral-100">
                              Habis
                            </span>
                          )}
                        </div>

                        {/* Details */}
                        <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch gap-2">
                          <div>
                            {(item.subCategory || item.isPopular) && (
                              <div className={`flex items-center gap-1.5 text-[11px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                                {item.subCategory && <span className="truncate">{item.subCategory}</span>}
                                {item.subCategory && item.isPopular && <span aria-hidden="true">·</span>}
                                {item.isPopular && (
                                  <span className={isDark ? 'text-amber-400 font-medium' : 'text-amber-700 font-medium'}>
                                    Favorit
                                  </span>
                                )}
                              </div>
                            )}
                            <h3 className={`text-sm sm:text-[15px] font-semibold line-clamp-1 mt-0.5 ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                              {item.name}
                            </h3>
                            <p className={`text-xs line-clamp-2 mt-1 leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              {item.description}
                            </p>
                          </div>

                          {/* Price & Action */}
                          <div className="flex items-center justify-between gap-2 pt-1 mt-auto">
                            <span className={`text-sm font-semibold font-mono tabular-nums ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                              {formatRupiah(item.price)}
                            </span>

                            {isSoldOut ? (
                              <span className={`text-xs font-medium ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>
                                Stok habis
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleInitiateAdd(item)}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors duration-150 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 ${
                                  totalInCartForThisItem > 0
                                    ? 'bg-amber-500 hover:bg-amber-400 text-neutral-950'
                                    : isDark
                                    ? 'bg-neutral-800 hover:bg-amber-500 text-neutral-100 hover:text-neutral-950'
                                    : 'bg-neutral-900 hover:bg-amber-500 text-white hover:text-neutral-950'
                                }`}
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
                                <span>Pesan</span>
                                {totalInCartForThisItem > 0 && (
                                  <span className="ml-0.5 px-1.5 bg-neutral-950 text-amber-400 rounded-full text-[10px] font-mono tabular-nums">
                                    {totalInCartForThisItem}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Quiet Editorial Footer */}
        <footer
          className={`mx-4 sm:mx-6 mt-12 pt-6 pb-16 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs transition-colors ${
            isDark ? 'border-neutral-800 text-neutral-500' : 'border-neutral-200 text-neutral-500'
          }`}
        >
          <BrandLogo size="xs" />
          <p className="text-[11px] text-center sm:text-right">
            Pemesanan Meja Mandiri · Legend Resto &apos;N Music Lounge
          </p>
        </footer>

        {/* Compact Floating Cart Bar */}
        <AnimatePresence>
          {totalItems > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="fixed bottom-3 left-0 right-0 px-4 flex justify-center z-40 pointer-events-none"
            >
              <div className="w-full max-w-xl pointer-events-auto">
                <button
                  type="button"
                  onClick={() => setIsCartOpen(true)}
                  className="w-full px-4 py-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl shadow-lg flex items-center justify-between gap-3 active:scale-[0.99] transition-colors duration-150 font-semibold cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-md bg-neutral-950 text-amber-400 text-xs font-bold font-mono tabular-nums flex items-center justify-center shrink-0">
                      {totalItems}
                    </span>
                    <span className="text-xs font-semibold truncate">
                      Pesanan · {tableNumber}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-xs font-bold font-mono tabular-nums">
                      {formatRupiah(totalPrice)}
                    </span>
                    <span className="text-xs bg-neutral-950 text-amber-400 px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 whitespace-nowrap">
                      <span>Lihat</span>
                      <ArrowRight className="w-3.5 h-3.5 stroke-[2]" />
                    </span>
                  </div>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Option Configuration Modal Animated */}
        <AnimatePresence>
          {configuringItem && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setConfiguringItem(null)}
                className="fixed inset-0 bg-black/75 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, y: 60, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 50, scale: 0.95 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className={`relative w-full max-w-md ${
                  isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900 shadow-2xl'
                } border rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4 z-10 transition-colors`}
              >
                <div className={`flex items-start justify-between pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div>
                    <h3 className={`text-sm font-bold ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                      {configuringItem.name}
                    </h3>
                    <span className="text-xs text-amber-500 font-mono font-bold">
                      {formatRupiah(configuringItem.price)}
                    </span>
                  </div>
                  <button
                    onClick={() => setConfiguringItem(null)}
                    className="p-1 text-neutral-400 hover:text-neutral-200 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Options */}
                {configuringItem.options && (
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-amber-500">
                      Pilihan Variasi / Masakan:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {configuringItem.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setChosenOption(opt)}
                          className={`p-2.5 rounded-xl text-xs font-semibold text-center border transition-all cursor-pointer ${
                            chosenOption === opt
                              ? 'bg-amber-500 text-neutral-950 border-amber-500 font-bold'
                              : isDark
                              ? 'bg-neutral-800/80 text-neutral-300 border-neutral-700 hover:bg-neutral-800'
                              : 'bg-neutral-100 text-neutral-700 border-neutral-300 hover:bg-neutral-200'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Notes */}
                <div className="space-y-1">
                  <label className={`block text-xs font-semibold ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Catatan Khusus (Opsional):
                  </label>
                  <input
                    type="text"
                    value={itemNotes}
                    onChange={(e) => setItemNotes(e.target.value)}
                    placeholder="Contoh: Jangan terlalu pedas, kuah banyak, dll."
                    className={`w-full px-3 py-2 text-xs border rounded-xl focus:outline-none focus:border-amber-500 ${
                      isDark
                        ? 'bg-neutral-800 border-neutral-700 text-neutral-200 placeholder:text-neutral-500'
                        : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                    }`}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleConfirmConfiguredItem}
                  className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-xs rounded-xl shadow-md transition-colors cursor-pointer"
                >
                  Tambahkan ke Pesanan
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Cart Drawer / Bottom Sheet Animated */}
        <AnimatePresence>
          {isCartOpen && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsCartOpen(false)}
                className="fixed inset-0 bg-black/75 backdrop-blur-xs"
              />
              <motion.div
                initial={{ y: '100%', opacity: 0.8 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0.8 }}
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                className={`relative w-full max-w-lg ${
                  isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900 shadow-2xl'
                } border-t sm:border rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden z-10 transition-colors`}
              >
                {/* Header */}
                <div
                  className={`p-4 border-b flex items-center justify-between transition-colors ${
                    isDark ? 'border-neutral-800 bg-neutral-900/90' : 'border-neutral-200 bg-white/95 text-neutral-900'
                  }`}
                >
                  <div>
                    <h3 className="text-sm font-bold text-amber-500">
                      Rincian Pesanan
                    </h3>
                    <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      {tableNumber} · {totalItems} Menu Dipilih
                    </p>
                  </div>
                  <button
                    onClick={() => setIsCartOpen(false)}
                    className="p-1.5 text-neutral-400 hover:text-neutral-200 rounded-lg hover:bg-neutral-800/40 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Items List */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {cart.length === 0 ? (
                    <div className="py-12 text-center text-neutral-500 space-y-2">
                      <ShoppingBag className="w-10 h-10 mx-auto stroke-1 text-neutral-600" />
                      <p className={`text-xs font-semibold ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        Keranjang masih kosong
                      </p>
                    </div>
                  ) : (
                    <AnimatePresence initial={false}>
                      {cart.map((ci) => (
                        <motion.div
                          key={ci.cartId}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                          transition={{ duration: 0.2 }}
                          className={`p-3 border rounded-xl space-y-2 transition-colors ${
                            isDark ? 'border-neutral-800 bg-neutral-800/40' : 'border-neutral-200 bg-neutral-50'
                          }`}
                        >
                          <div className="flex justify-between items-start">
                            <div>
                              <h4 className={`text-xs font-bold ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                                {ci.menu.name}
                              </h4>
                              {ci.selectedOption && (
                                <span className="text-[10px] text-amber-500 font-semibold block">
                                  Varian: {ci.selectedOption}
                                </span>
                              )}
                              <span className={`text-[11px] font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                                {formatRupiah(ci.menu.price)}
                              </span>
                            </div>
                            <span className="text-xs font-bold font-mono text-amber-500">
                              {formatRupiah(ci.menu.price * ci.quantity)}
                            </span>
                          </div>

                          {ci.notes && (
                            <p
                              className={`text-[10px] italic px-2 py-1 rounded ${
                                isDark ? 'text-neutral-400 bg-neutral-800/80' : 'text-neutral-600 bg-neutral-200/60'
                              }`}
                            >
                              Catatan: {ci.notes}
                            </p>
                          )}

                          {/* Stepper */}
                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              onClick={() => handleRemoveFromCart(ci.cartId)}
                              className="text-[11px] text-rose-500 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDecrementCart(ci.cartId)}
                                className={`w-6 h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                                  isDark
                                    ? 'bg-neutral-800 text-neutral-200 hover:bg-neutral-700'
                                    : 'bg-neutral-200 text-neutral-800 hover:bg-neutral-300'
                                }`}
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span
                                className={`text-xs font-bold w-4 text-center tabular-nums ${
                                  isDark ? 'text-neutral-100' : 'text-neutral-900'
                                }`}
                              >
                                {ci.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleIncrementCart(ci.cartId)}
                                className="w-6 h-6 rounded bg-amber-500 text-neutral-950 font-bold flex items-center justify-center hover:bg-amber-400 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  )}

                  {/* Data Pemesan & Nomor Meja (Tercatat Otomatis & Terkunci Saat Memesan) */}
                  {cart.length > 0 && (
                    <div className="pt-2 space-y-3">
                      <div className={`p-3.5 rounded-2xl border space-y-2.5 transition-colors ${
                        isDark ? 'bg-neutral-800/60 border-amber-500/30' : 'bg-amber-50/80 border-amber-300'
                      }`}>
                        <div className="flex items-center justify-between">
                          <span className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${isDark ? 'text-amber-500' : 'text-amber-800'}`}>
                            <Lock className={`w-3.5 h-3.5 ${isDark ? 'text-amber-500' : 'text-amber-700'}`} />
                            <span>Data Pemesan Terkunci</span>
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border flex items-center gap-1 ${
                            isDark
                              ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}>
                            <CheckCircle2 className={`w-3 h-3 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
                            <span>Otomatis Tercatat</span>
                          </span>
                        </div>

                        {/* Nomor Meja & Nama Pemesan (Readonly & Locked) */}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Nomor Meja
                            </label>
                            {isTableLocked ? (
                              <div
                                title="Nomor meja terkunci otomatis dari scan"
                                className={`px-3 py-2 rounded-xl border font-bold flex items-center justify-between select-none ${
                                  isDark ? 'bg-neutral-900 border-neutral-700 text-amber-400' : 'bg-white border-neutral-300 text-neutral-900'
                                }`}
                              >
                                <span>{tableNumber}</span>
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setIsCartOpen(false);
                                  setIsScannerOpen(true);
                                }}
                                className={`w-full px-3 py-2 rounded-xl border border-dashed font-bold text-xs text-left cursor-pointer flex items-center justify-between ${
                                  isDark
                                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                    : 'border-amber-500 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                <span>Scan QR Meja</span>
                                <Camera className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            )}
                          </div>

                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Nama Pemesan
                            </label>
                            {customerName ? (
                              <div
                                title="Nama pemesan terkunci dari hasil scan"
                                className={`px-3 py-2 rounded-xl border font-bold flex items-center justify-between select-none ${
                                  isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                                }`}
                              >
                                <span className="truncate">{customerName}</span>
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setIsCustomerProfileModalOpen(true)}
                                className={`w-full px-3 py-2 rounded-xl border border-dashed font-bold text-xs text-left cursor-pointer flex items-center justify-between ${
                                  isDark
                                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                    : 'border-amber-500 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                <span>+ Lengkapi Nama</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Email & WhatsApp Penerima Struk Digital */}
                        <div className="grid grid-cols-1 gap-2">
                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Email Penerima Struk Digital
                            </label>
                            {customerEmail ? (
                              <div
                                title="Email struk terkunci"
                                className={`px-3 py-2 rounded-xl border text-xs font-mono flex items-center justify-between select-none ${
                                  isDark ? 'bg-neutral-900 border-neutral-700 text-amber-300' : 'bg-white border-neutral-300 text-neutral-800'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 truncate">
                                  <Mail className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  <span className="truncate">{customerEmail}</span>
                                </div>
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setIsCustomerProfileModalOpen(true)}
                                className={`w-full px-3 py-2 rounded-xl border border-dashed font-bold text-xs text-left cursor-pointer flex items-center justify-between ${
                                  isDark
                                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                    : 'border-amber-500 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                <span>+ Lengkapi Email Struk</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div>
                            <label className={`block text-[11px] font-medium mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Nomor WhatsApp Penerima Struk
                            </label>
                            {customerWhatsapp ? (
                              <div
                                title="Nomor WhatsApp struk terkunci"
                                className={`px-3 py-2 rounded-xl border text-xs font-mono flex items-center justify-between select-none ${
                                  isDark ? 'bg-neutral-900 border-neutral-700 text-emerald-300' : 'bg-white border-neutral-300 text-neutral-800'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 truncate">
                                  <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  <span className="truncate">{formatWhatsappDisplay(customerWhatsapp)}</span>
                                </div>
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setIsCustomerProfileModalOpen(true)}
                                className={`w-full px-3 py-2 rounded-xl border border-dashed font-bold text-xs text-left cursor-pointer flex items-center justify-between ${
                                  isDark
                                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                    : 'border-amber-500 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                <span>+ Lengkapi Nomor WhatsApp</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Catatan / Request Khusus Seluruh Pesanan (Global Delivery Notes) */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className={`text-xs font-semibold flex items-center gap-1.5 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                            <MessageSquare className="w-3.5 h-3.5 text-amber-500" />
                            <span>Catatan & Permintaan Seluruh Pesanan:</span>
                          </label>
                          <span className="text-[10px] text-amber-500 font-medium">Opsional</span>
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Contoh: Tolong antar bersamaan, sambal dipisah, minta piring sendok ekstra, es batu dibelakangkan..."
                          value={orderNotes}
                          onChange={(e) => setOrderNotes(e.target.value)}
                          className={`w-full px-3 py-2 text-xs border rounded-xl focus:outline-none focus:border-amber-500 resize-none transition-colors ${
                            isDark
                              ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                              : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                          }`}
                        />
                        {/* Preset tags for fast tapping */}
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {[
                            'Antar bersamaan',
                            'Sambal dipisah',
                            'Minta piring & sendok ekstra',
                            'Sedikit es batu',
                            'Jangan terlalu asin',
                          ].map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => {
                                setOrderNotes((prev) => {
                                  if (!prev.trim()) return chip;
                                  if (prev.includes(chip)) return prev;
                                  return `${prev}, ${chip}`;
                                });
                              }}
                              className={`text-[10px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                                isDark
                                  ? 'bg-neutral-800/90 hover:bg-neutral-700 border-neutral-700 text-neutral-400 hover:text-amber-300'
                                  : 'bg-neutral-100 hover:bg-neutral-200 border-neutral-300 text-neutral-600 hover:text-amber-600'
                              }`}
                            >
                              + {chip}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                          Metode Pembayaran
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('kasir')}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-center transition-all cursor-pointer ${
                              paymentMethod === 'kasir'
                                ? 'border-amber-500 bg-amber-500/20 text-amber-500 font-bold shadow-xs'
                                : isDark
                                ? 'border-neutral-800 bg-neutral-800 text-neutral-400 hover:bg-neutral-750'
                                : 'border-neutral-300 bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                            }`}
                          >
                            Bayar di Kasir
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('qris')}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-center transition-all cursor-pointer ${
                              paymentMethod === 'qris'
                                ? 'border-amber-500 bg-amber-500/20 text-amber-500 font-bold shadow-xs'
                                : isDark
                                ? 'border-neutral-800 bg-neutral-800 text-neutral-400 hover:bg-neutral-750'
                                : 'border-neutral-300 bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                            }`}
                          >
                            QRIS (Online)
                          </button>
                        </div>
                        {paymentMethod === 'qris' && (
                          <p className={`text-[10px] mt-1.5 leading-relaxed px-2.5 py-1.5 rounded-lg border ${
                            isDark
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}>
                            Kode QRIS statis dapat langsung di-scan atau diunduh PNG setelah kirim pesanan. Pesanan mulai dimasak setelah kasir mengonfirmasi pembayaran QRIS.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Checkout */}
                {cart.length > 0 && (
                  <div
                    className={`p-4 border-t space-y-2 transition-colors ${
                      isDark ? 'border-neutral-800 bg-neutral-900/90' : 'border-neutral-200 bg-white/95'
                    }`}
                  >
                    <div className="flex justify-between items-center text-xs">
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-600'}>Total Pembayaran:</span>
                      <span className="text-base font-bold font-mono text-amber-500 tabular-nums">
                        {formatRupiah(totalPrice)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCheckout}
                      className="w-full py-3 bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-neutral-950 text-xs font-bold rounded-xl shadow-md transition-all uppercase tracking-wide cursor-pointer"
                    >
                      Kirim Pesanan ke Dapur
                    </button>
                  </div>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Success Modal Animated */}
        <AnimatePresence>
          {isSuccessModalOpen && lastOrder && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/80 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.88, y: 25 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                transition={{ type: 'spring', damping: 24, stiffness: 340 }}
                className={`relative w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-3xl p-6 shadow-2xl text-center space-y-4 z-10 border transition-colors ${
                  isDark ? 'bg-neutral-900 border-amber-500/40 text-neutral-100' : 'bg-white border-amber-500/50 text-neutral-900'
                }`}
              >
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', damping: 15, delay: 0.1 }}
                  className="w-14 h-14 bg-amber-500/20 text-amber-500 border border-amber-500/40 rounded-full flex items-center justify-center mx-auto"
                >
                  <CheckCircle2 className="w-8 h-8" />
                </motion.div>

                {(() => {
                  const liveSuccessOrder = allOrders.find(
                    (o) => o.orderNumber === lastOrder.orderNumber
                  );
                  const isSuccessQris = isQrisPayment(lastOrder.paymentMethod);
                  const isSuccessPaid = liveSuccessOrder ? liveSuccessOrder.isPaid : false;

                  return (
                    <>
                      <div>
                        <h3 className="text-base font-bold text-amber-500">
                          {isSuccessQris && !isSuccessPaid
                            ? 'Pesanan Terkirim! Selesaikan QRIS'
                            : 'Pesanan Berhasil Dikirim!'}
                        </h3>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          {isSuccessQris && !isSuccessPaid ? (
                            <>
                              Pesanan <strong className={isDark ? 'text-neutral-200' : 'text-neutral-900'}>{lastOrder.tableNumber}</strong> akan langsung dimasak setelah pembayaran QRIS dikonfirmasi kasir.
                            </>
                          ) : (
                            <>
                              Dapur Legend Resto sedang menyiapkan pesanan untuk{' '}
                              <strong className={isDark ? 'text-neutral-200' : 'text-neutral-900'}>{lastOrder.tableNumber}</strong>.
                            </>
                          )}
                        </p>
                      </div>

                      {/* Rincian Ringkas */}
                      <div
                        className={`p-3.5 rounded-2xl text-left font-mono text-xs space-y-1.5 border transition-colors ${
                          isDark ? 'bg-neutral-800/80 border-neutral-700/80' : 'bg-neutral-50 border-neutral-200'
                        }`}
                      >
                        <div className={`flex justify-between ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          <span>No. Pesanan:</span>
                          <span className="font-bold text-amber-500">{lastOrder.orderNumber}</span>
                        </div>
                        <div className={`flex justify-between ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          <span>Pemesan:</span>
                          <span className={isDark ? 'text-neutral-200' : 'text-neutral-900'}>{lastOrder.customerName}</span>
                        </div>
                        {lastOrder.customerEmail && (
                          <div className={`flex justify-between items-center text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                            <span>Email Struk:</span>
                            <span className={`font-semibold font-mono truncate max-w-[170px] flex items-center gap-1 ${
                              isDark ? 'text-amber-400' : 'text-amber-700'
                            }`}>
                              <Mail className="w-3 h-3 text-amber-500 shrink-0" />
                              <span className="truncate">{lastOrder.customerEmail}</span>
                            </span>
                          </div>
                        )}
                        {lastOrder.customerWhatsapp && (
                          <div className={`flex justify-between items-center text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                            <span>WhatsApp:</span>
                            <span className={`font-semibold font-mono truncate max-w-[170px] flex items-center gap-1 ${
                              isDark ? 'text-emerald-400' : 'text-emerald-700'
                            }`}>
                              <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                              <span className="truncate">{formatWhatsappDisplay(lastOrder.customerWhatsapp)}</span>
                            </span>
                          </div>
                        )}
                        <div className={`flex justify-between ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          <span>Metode:</span>
                          <span className={isDark ? 'text-neutral-200' : 'text-neutral-900'}>{lastOrder.paymentMethod}</span>
                        </div>
                        <div className={`border-t border-dashed pt-1.5 flex justify-between font-bold ${
                          isDark ? 'border-neutral-600 text-neutral-100' : 'border-neutral-300 text-neutral-900'
                        }`}>
                          <span>Total:</span>
                          <span className="tabular-nums font-mono text-amber-500">
                            {formatRupiah(lastOrder.total)}
                          </span>
                        </div>
                      </div>

                      {/* QRIS Statis Resto (QRIS Placeholder) jika metode bayar QRIS */}
                      {isSuccessQris && (
                        <div
                          className={`p-3.5 rounded-2xl border space-y-2.5 text-center ${
                            isDark
                              ? 'bg-neutral-800/70 border-amber-500/40'
                              : 'bg-amber-50/70 border-amber-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[11px] font-bold flex items-center gap-1.5 ${
                              isDark ? 'text-amber-300' : 'text-amber-900'
                            }`}>
                              <QrCode className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                              <span>QRIS Statis Resto</span>
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              isSuccessPaid
                                ? isDark
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : isDark
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : 'bg-amber-100 text-amber-900 border-amber-300'
                            }`}>
                              {isSuccessPaid ? 'Sudah Dibayar ✓' : 'Menunggu Bayar'}
                            </span>
                          </div>

                          {/* White QRIS Standee Frame */}
                          <div className="bg-white text-neutral-950 rounded-2xl p-3 border border-neutral-200 shadow-sm space-y-2 mx-auto">
                            <div className="border-b border-neutral-200 pb-1.5">
                              <div className="flex items-center justify-between text-[10px] font-black tracking-wider text-neutral-900">
                                <span>QRIS</span>
                                <span className="text-[9px] font-semibold text-neutral-500">Standar Nasional</span>
                              </div>
                              <p className="text-[11px] font-extrabold text-neutral-900 mt-0.5 uppercase">
                                {RESTO_INFO.name}
                              </p>
                              <p className="text-[9px] text-neutral-500">
                                Kota Tangerang · NMID: {RESTO_INFO.qrisNmid}
                              </p>
                            </div>

                            <div className="flex justify-center py-1" ref={successQrisSvgWrapperRef}>
                              {customQrisImage ? (
                                <img
                                  src={customQrisImage}
                                  alt={`QRIS ${RESTO_INFO.name}`}
                                  className="w-40 h-40 object-contain rounded-lg border border-neutral-200"
                                />
                              ) : (
                                <div className="p-2 bg-white rounded-xl border-2 border-neutral-900 inline-flex items-center justify-center">
                                  <QRCodeSVG
                                    value={RESTO_INFO.staticQrisPayload}
                                    size={144}
                                    level="M"
                                    includeMargin={false}
                                    bgColor="#ffffff"
                                    fgColor="#000000"
                                  />
                                </div>
                              )}
                            </div>

                            <div className="pt-1 border-t border-dashed border-neutral-300 flex items-center justify-between text-[11px]">
                              <span className="text-neutral-600 font-semibold">Nominal Bayar:</span>
                              <strong className="font-mono font-black text-amber-700">
                                {formatRupiah(lastOrder.total)}
                              </strong>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isDownloadingQris}
                            onClick={() => handleDownloadStaticQris(successQrisSvgWrapperRef.current, lastOrder)}
                            className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-neutral-950 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isDownloadingQris ? 'Menyiapkan PNG...' : 'Unduh QRIS Statis (PNG)'}</span>
                          </button>

                          <p className={`text-[10px] leading-relaxed ${
                            isDark ? 'text-neutral-400' : 'text-neutral-600'
                          }`}>
                            Pindai langsung atau unduh QRIS ke galeri HP untuk bayar lewat BCA mobile, GoPay, OVO, DANA, atau ShopeePay. Tunjukkan bukti transfer ke kasir agar pesanan segera dimasak.
                          </p>
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* E-Receipt Delivery Notice (hanya terkirim setelah kasir konfirmasi lunas) */}
                {lastOrder.customerEmail &&
                  (() => {
                    const liveSuccessOrder = allOrders.find(
                      (o) => o.orderNumber === lastOrder.orderNumber
                    );
                    const isPaidLive = liveSuccessOrder ? liveSuccessOrder.isPaid : false;
                    const isReceiptSentLive = liveSuccessOrder
                      ? Boolean(liveSuccessOrder.receiptEmailSent)
                      : false;

                    const effectiveStatus = isReceiptSentLive
                      ? 'sent'
                      : !isPaidLive
                      ? 'waiting_payment'
                      : emailDeliveryStatus === 'error' ||
                        emailDeliveryStatus === 'not_configured'
                      ? emailDeliveryStatus
                      : 'paid_ready';

                    return (
                      <div
                        className={`p-3 rounded-2xl border text-left text-xs space-y-1 ${
                          effectiveStatus === 'error'
                            ? isDark
                              ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                              : 'bg-rose-50 border-rose-300 text-rose-900'
                            : effectiveStatus === 'waiting_payment' ||
                              effectiveStatus === 'not_configured'
                            ? isDark
                              ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                            : isDark
                            ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[11px]">
                          {effectiveStatus === 'waiting_payment' ? (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {effectiveStatus === 'sent'
                              ? 'Struk Pembayaran Digital Terkirim ✓'
                              : effectiveStatus === 'paid_ready'
                              ? 'Pembayaran Lunas — Struk Resmi Siap'
                              : effectiveStatus === 'waiting_payment'
                              ? 'Struk Email Menunggu Konfirmasi Bayar'
                              : effectiveStatus === 'not_configured'
                              ? 'Struk Digital Siap Disimpan / Dicetak'
                              : 'Pengiriman Email Gagal (Silakan Coba Lagi)'}
                          </span>
                        </div>
                        <p className="text-[10px] leading-relaxed">
                          {effectiveStatus === 'sent' ? (
                            <>
                              Pembayaran telah dinyatakan lunas oleh kasir dan e-receipt resmi telah dikirim ke{' '}
                              <strong>{lastOrder.customerEmail}</strong>
                              {lastOrder.customerWhatsapp
                                ? ` serta WhatsApp ${formatWhatsappDisplay(lastOrder.customerWhatsapp)}`
                                : ''}
                              .
                            </>
                          ) : effectiveStatus === 'paid_ready' ? (
                            <>
                              Pembayaran Anda telah dikonfirmasi lunas oleh kasir. Struk resmi dikirim ke{' '}
                              <strong>{lastOrder.customerEmail}</strong>
                              {lastOrder.customerWhatsapp
                                ? ` & WA ${formatWhatsappDisplay(lastOrder.customerWhatsapp)}`
                                : ''}.
                            </>
                          ) : effectiveStatus === 'waiting_payment' ? (
                            <>
                              Struk pembayaran resmi belum dikirim dan baru akan otomatis dikirim ke{' '}
                              <strong>{lastOrder.customerEmail}</strong>
                              {lastOrder.customerWhatsapp
                                ? ` & WA ${formatWhatsappDisplay(lastOrder.customerWhatsapp)}`
                                : ''}{' '}
                              setelah kasir menyatakan pesanan sudah terbayar.
                            </>
                          ) : effectiveStatus === 'not_configured' ? (
                            <>
                              Struk untuk <strong>{lastOrder.customerEmail}</strong> siap dicetak/disimpan. (Endpoint email SMTP/Brevo belum dipasang di Super Admin).
                            </>
                          ) : (
                            <>{emailDeliveryMessage}</>
                          )}
                        </p>
                      </div>
                    );
                  })()}

                {lastOrder.notes && (
                  <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-left text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-amber-500 text-[11px]">
                      <MessageSquare className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>Catatan Khusus Pesanan:</span>
                    </div>
                    <p className={`italic pl-5 text-[11px] leading-relaxed ${isDark ? 'text-amber-100' : 'text-neutral-800'}`}>
                      "{lastOrder.notes}"
                    </p>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptToView(lastOrder);
                      setIsCustomerReceiptModalOpen(true);
                    }}
                    className={`w-full py-2.5 border text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-95 ${
                      isDark
                        ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-400'
                    }`}
                  >
                    <Receipt className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                    <span>Lihat & Cetak E-Receipt Struk</span>
                  </button>

                  <button
                    onClick={() => setIsSuccessModalOpen(false)}
                    className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    Pesan Menu Lainnya
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Active Order Details Modal for Customer */}
        <AnimatePresence>
          {selectedActiveOrderDetails && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedActiveOrderDetails(null)}
                className="fixed inset-0 bg-black/80 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className={`relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4 z-10 border transition-colors ${
                  isDark ? 'bg-neutral-900 border-amber-500/50 text-neutral-100' : 'bg-white border-amber-500/50 text-neutral-900 shadow-2xl'
                }`}
              >
                <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div>
                    <h3 className="text-xs font-bold text-amber-500">
                      Rincian Pesanan {selectedActiveOrderDetails.tableNumber}
                    </h3>
                    <p className={`text-[10px] font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      {selectedActiveOrderDetails.orderNumber} · {selectedActiveOrderDetails.time}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedActiveOrderDetails(null)}
                    className="p-1 text-neutral-400 hover:text-neutral-200 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Items List */}
                <div className={`max-h-60 overflow-y-auto space-y-2 divide-y text-xs ${
                  isDark ? 'divide-neutral-800' : 'divide-neutral-200'
                }`}>
                  {selectedActiveOrderDetails.items.map((it, idx) => (
                    <div key={idx} className="pt-2 first:pt-0 flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded bg-amber-500/20 text-amber-500 font-bold flex items-center justify-center text-[10px]">
                            {it.quantity}x
                          </span>
                          <span className={`font-bold ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>{it.menu.name}</span>
                        </div>
                        {it.selectedOption && (
                          <span className="text-[10px] text-amber-500 font-medium block ml-6">
                            Varian: {it.selectedOption}
                          </span>
                        )}
                        {it.notes && (
                          <span
                            className={`text-[10px] italic block ml-6 px-1.5 py-0.5 rounded mt-0.5 ${
                              isDark ? 'text-neutral-400 bg-neutral-800/80' : 'text-neutral-600 bg-neutral-100'
                            }`}
                          >
                            Catatan: "{it.notes}"
                          </span>
                        )}
                      </div>
                      <span className={`font-mono font-semibold text-[11px] shrink-0 ${
                        isDark ? 'text-neutral-400' : 'text-neutral-600'
                      }`}>
                        {formatRupiah(it.menu.price * it.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Total & Info */}
                <div className={`pt-2 border-t space-y-2 ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div className="flex justify-between items-center text-xs">
                    <span className={isDark ? 'text-neutral-400' : 'text-neutral-600'}>Total Pembayaran:</span>
                    <span className="font-bold font-mono text-amber-500 text-sm">
                      {formatRupiah(selectedActiveOrderDetails.total)}
                    </span>
                  </div>

                  {selectedActiveOrderDetails.notes && (
                    <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-amber-500 text-[11px]">
                        <MessageSquare className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>Catatan / Request Khusus Seluruh Pesanan:</span>
                      </div>
                      <p className={`italic pl-5 text-[11px] leading-relaxed ${isDark ? 'text-amber-100' : 'text-neutral-800'}`}>
                        "{selectedActiveOrderDetails.notes}"
                      </p>
                    </div>
                  )}

                  {/* Data Pemesan & Email Struk Terdaftar */}
                  <div className={`p-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    isDark ? 'bg-neutral-950 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                  }`}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <UserCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="truncate">Pemesan: <strong className={isDark ? 'text-white' : 'text-neutral-900'}>{selectedActiveOrderDetails.customerName}</strong></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedActiveOrderDetails.customerEmail && (
                        <span className={`text-[10px] font-mono truncate max-w-[170px] flex items-center gap-1 ${
                          isDark ? 'text-amber-400' : 'text-amber-700'
                        }`}>
                          <Mail className="w-3 h-3 text-amber-500 shrink-0" />
                          {selectedActiveOrderDetails.customerEmail}
                        </span>
                      )}
                      {selectedActiveOrderDetails.customerWhatsapp && (
                        <span className={`text-[10px] font-mono truncate max-w-[160px] flex items-center gap-1 ${
                          isDark ? 'text-emerald-400' : 'text-emerald-700'
                        }`}>
                          <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                          {formatWhatsappDisplay(selectedActiveOrderDetails.customerWhatsapp)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`p-2.5 rounded-xl border text-[10px] leading-relaxed ${
                      isDark ? 'bg-neutral-950/80 border-neutral-800 text-neutral-400' : 'bg-neutral-50 border-neutral-200 text-neutral-600'
                    }`}
                  >
                    <strong>Tips Validasi:</strong> Koki menyiapkan pesanan menggunakan tiket KOT. Saat pelayan mengantar hidangan, nomor meja pada nampan akan dicocokkan dengan Meja Anda.
                  </div>
                </div>

                <div className="space-y-2">
                  {isQrisPayment(selectedActiveOrderDetails.paymentMethod) &&
                    !selectedActiveOrderDetails.isPaid && (
                      <button
                        type="button"
                        onClick={() => {
                          const ord = selectedActiveOrderDetails;
                          setSelectedActiveOrderDetails(null);
                          setQrisModalOrder(ord);
                        }}
                        className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>Lihat &amp; Unduh QRIS Statis</span>
                      </button>
                    )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptToView(selectedActiveOrderDetails);
                        setIsCustomerReceiptModalOpen(true);
                      }}
                      className={`flex-1 py-2 border font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 shadow-sm ${
                        isDark
                          ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-300 border-amber-500/40'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-400'
                      }`}
                    >
                      <Receipt className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`} />
                      <span>Lihat E-Receipt</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedActiveOrderDetails(null)}
                      className={`flex-1 py-2 font-bold text-xs rounded-xl transition-colors cursor-pointer ${
                        isQrisPayment(selectedActiveOrderDetails.paymentMethod) &&
                        !selectedActiveOrderDetails.isPaid
                          ? isDark
                            ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                            : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
                          : 'bg-amber-500 hover:bg-amber-400 text-neutral-950'
                      }`}
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}

          {/* Dedicated Static QRIS Standee & Download Modal */}
          {qrisModalOrder && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setQrisModalOrder(null)}
                className="fixed inset-0 bg-black/80 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className={`relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4 z-10 border transition-colors ${
                  isDark ? 'bg-neutral-900 border-amber-500/50 text-neutral-100' : 'bg-white border-amber-500/50 text-neutral-900'
                }`}
              >
                <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-amber-500" />
                    <div>
                      <h3 className="text-xs font-bold text-amber-500">
                        QRIS Statis {RESTO_INFO.shortName}
                      </h3>
                      <p className={`text-[10px] font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        {qrisModalOrder.orderNumber} · {qrisModalOrder.tableNumber}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrisModalOrder(null)}
                    className={`p-1 rounded-lg cursor-pointer ${isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-900'}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* White QRIS Standee Frame */}
                <div className="bg-white text-neutral-950 rounded-2xl p-3.5 border border-neutral-200 shadow-sm space-y-2 text-center">
                  <div className="border-b border-neutral-200 pb-1.5">
                    <div className="flex items-center justify-between text-[10px] font-black tracking-wider text-neutral-900">
                      <span>QRIS</span>
                      <span className="text-[9px] font-semibold text-neutral-500">Standar Nasional</span>
                    </div>
                    <p className="text-[11px] font-extrabold text-neutral-900 mt-0.5 uppercase">
                      {RESTO_INFO.name}
                    </p>
                    <p className="text-[9px] text-neutral-500">
                      Kota Tangerang · NMID: {RESTO_INFO.qrisNmid}
                    </p>
                  </div>

                  <div className="flex justify-center py-1" ref={modalQrisSvgWrapperRef}>
                    {customQrisImage ? (
                      <img
                        src={customQrisImage}
                        alt={`QRIS ${RESTO_INFO.name}`}
                        className="w-44 h-44 object-contain rounded-lg border border-neutral-200"
                      />
                    ) : (
                      <div className="p-2 bg-white rounded-xl border-2 border-neutral-900 inline-flex items-center justify-center">
                        <QRCodeSVG
                          value={RESTO_INFO.staticQrisPayload}
                          size={160}
                          level="M"
                          includeMargin={false}
                          bgColor="#ffffff"
                          fgColor="#000000"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-1.5 border-t border-dashed border-neutral-300 flex items-center justify-between text-xs">
                    <span className="text-neutral-600 font-semibold">Nominal Bayar:</span>
                    <strong className="font-mono font-black text-amber-700">
                      {formatRupiah(qrisModalOrder.total)}
                    </strong>
                  </div>
                </div>

                <p className={`text-[11px] leading-relaxed text-center ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Simpan QRIS ini ke galeri HP Anda untuk scan dari aplikasi e-wallet/mobile banking, lalu tunjukkan bukti ke kasir agar pesanan segera dimasak.
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isDownloadingQris}
                    onClick={() => handleDownloadStaticQris(modalQrisSvgWrapperRef.current, qrisModalOrder)}
                    className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-neutral-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isDownloadingQris ? 'Menyiapkan PNG...' : 'Unduh QRIS Statis (PNG)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrisModalOrder(null)}
                    className={`w-full py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                      isDark ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300' : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    Tutup
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Special Food Ready Alert Popup Modal (When Status changes to 'Siap Diantar') */}
        <AnimatePresence>
          {showReadyModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowReadyModal(null)}
                className="fixed inset-0 bg-black/85 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.85, y: 30 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                transition={{ type: 'spring', damping: 22, stiffness: 320 }}
                className={`relative w-full max-w-sm border-2 border-emerald-500 rounded-3xl p-6 shadow-2xl space-y-4 z-10 text-center overflow-hidden ${
                  isDark ? 'bg-neutral-900 text-neutral-100' : 'bg-white text-neutral-900'
                }`}
              >
                <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <Bell className="w-6 h-6" />
                </div>

                <div>
                  <p className={`text-xs font-medium ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                    Notifikasi Saji · {showReadyModal.tableNumber}
                  </p>
                  <h3 className={`text-xl font-semibold mt-1 font-serif ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                    Pesanan Anda Siap Disajikan
                  </h3>
                  <p className={`text-xs mt-1.5 leading-relaxed ${isDark ? 'text-neutral-300' : 'text-neutral-600'}`}>
                    Hidangan untuk <strong className={`font-semibold ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>{showReadyModal.tableNumber}</strong> ({showReadyModal.orderNumber}) telah selesai dimasak.
                  </p>
                </div>

                <div className={`p-3 border rounded-xl text-left space-y-1 text-xs ${
                  isDark ? 'bg-neutral-950/70 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <div className={`flex items-center gap-2 font-semibold ${isDark ? 'text-emerald-400' : 'text-emerald-800'}`}>
                    <UtensilsCrossed className="w-4 h-4 shrink-0" />
                    <span>Pelayan sedang mengantar makanan</span>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Cocokkan nomor meja pada tiket nampan saat pesanan tiba di meja Anda.
                  </p>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowReadyModal(null)}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                  >
                    Mengerti, Terima Kasih
                  </button>

                  <button
                    type="button"
                    onClick={() => playCustomerReadyChime(showReadyModal.tableNumber)}
                    className={`w-full py-1.5 text-[11px] font-bold rounded-xl border transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      isDark
                        ? 'bg-neutral-800 hover:bg-neutral-700 text-emerald-300 border-emerald-500/20'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Bunyikan Bel Lagi</span>
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Customer Satisfaction Rating Modal (Bintang 1-5) */}
        <AnimatePresence>
          {isRatingModalOpen && ratingModalOrder && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsRatingModalOpen(false)}
                className="fixed inset-0 bg-black/85 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className={`relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4 z-10 border transition-colors ${
                  isDark ? 'bg-neutral-900 border-amber-500/50 text-neutral-100' : 'bg-white border-amber-500/50 text-neutral-900'
                }`}
              >
                {/* Header */}
                <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-neutral-800' : 'border-neutral-200'}`}>
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-amber-500/20 text-amber-500 rounded-lg">
                      <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
                    </span>
                    <div>
                      <h3 className="text-xs font-bold text-amber-500">
                        Evaluasi Kepuasan Pelanggan
                      </h3>
                      <p className={`text-[10px] font-mono ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        {ratingModalOrder.tableNumber} · {ratingModalOrder.orderNumber}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsRatingModalOpen(false)}
                    className="p-1 text-neutral-400 hover:text-neutral-200 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {ratingSubmittedSuccess ? (
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="py-6 text-center space-y-2"
                  >
                    <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/40">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h4 className={`text-sm font-bold font-serif ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                      Terima Kasih Banyak!
                    </h4>
                    <p className={`text-xs leading-relaxed px-2 ${isDark ? 'text-neutral-300' : 'text-neutral-600'}`}>
                      Penilaian Anda sangat berharga bagi tim Legend Resto 'N Music Lounge untuk terus meningkatkan kualitas hidangan & layanan kami.
                    </p>
                  </motion.div>
                ) : (
                  <form onSubmit={handleSubmitRating} className="space-y-4">
                    {/* 5-Star Interactive Rating */}
                    <div className="text-center space-y-1.5">
                      <label className={`text-xs font-bold block ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>
                        Bagaimana kepuasan Anda hari ini?
                      </label>
                      <div className="flex justify-center items-center gap-2 py-1">
                        {[1, 2, 3, 4, 5].map((star) => {
                          const isFilled = star <= (ratingHoverStars || ratingStars);
                          return (
                            <button
                              type="button"
                              key={star}
                              onMouseEnter={() => setRatingHoverStars(star)}
                              onMouseLeave={() => setRatingHoverStars(0)}
                              onClick={() => setRatingStars(star)}
                              className="p-1 text-amber-400 hover:scale-125 transition-transform active:scale-95"
                              title={`${star} Bintang`}
                            >
                              <Star
                                className={`w-7 h-7 transition-colors ${
                                  isFilled
                                    ? 'fill-amber-400 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                                    : isDark
                                    ? 'text-neutral-600'
                                    : 'text-neutral-300'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                      <span className={`text-[11px] font-bold block font-mono ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                        {ratingStars === 1 && 'Sangat Kurang Puas'}
                        {ratingStars === 2 && 'Kurang Puas'}
                        {ratingStars === 3 && 'Cukup Baik'}
                        {ratingStars === 4 && 'Puas & Lezat'}
                        {ratingStars === 5 && 'Luar Biasa Memuaskan!'}
                      </span>
                    </div>

                    {/* Quick Aspect Tags */}
                    <div className="space-y-1.5">
                      <label className={`text-[11px] font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Aspek yang paling memuaskan:
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Cita Rasa Masakan',
                          'Kecepatan Saji',
                          'Keramahan Pelayan',
                          'Suasana & Musik',
                          'Kebersihan Resto',
                          'Porsi & Harga Pas',
                        ].map((asp) => {
                          const isSelected = ratingAspects.includes(asp);
                          return (
                            <button
                              type="button"
                              key={asp}
                              onClick={() => handleToggleAspect(asp)}
                              className={`px-2.5 py-1 rounded-xl text-[10px] font-semibold transition-all border cursor-pointer ${
                                isSelected
                                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-500 font-bold shadow-xs'
                                  : isDark
                                  ? 'bg-neutral-800/80 border-neutral-700/80 text-neutral-400 hover:text-neutral-200'
                                  : 'bg-neutral-100 border-neutral-300 text-neutral-600 hover:text-neutral-900'
                              }`}
                            >
                              {isSelected ? '✓ ' : '+ '}
                              {asp}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Optional Feedback Comment */}
                    <div className="space-y-1">
                      <label className={`text-[11px] font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Komentar atau saran untuk resto (opsional):
                      </label>
                      <textarea
                        rows={2}
                        value={ratingFeedback}
                        onChange={(e) => setRatingFeedback(e.target.value)}
                        placeholder="Contoh: Sate kambing sangat empuk, bumbu pas, live music lounge asik..."
                        className={`w-full px-3 py-2 text-xs border rounded-xl focus:outline-none focus:border-amber-500 transition-colors resize-none ${
                          isDark
                            ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                            : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                        }`}
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs rounded-xl transition-colors active:scale-[0.99] cursor-pointer"
                    >
                      Kirim Penilaian &amp; Ulasan
                    </button>
                  </form>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>



        {/* Live Camera QR Scanner Modal */}
        <CameraQRScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleScanSuccess}
          currentTable={isTableLocked ? tableNumber : 'Belum scan meja'}
        />

        {/* Customer Profile & E-Receipt Registration Modal (After Scan) */}
        <CustomerProfileModal
          isOpen={isCustomerProfileModalOpen}
          tableNumber={tableNumber}
          initialName={customerName}
          initialEmail={customerEmail}
          initialWhatsapp={customerWhatsapp}
          isDark={isDark}
          onSave={handleSaveCustomerProfile}
          onScanNewTable={(draftName, draftEmail, draftWhatsapp) => {
            if (draftName) setCustomerName(draftName);
            if (draftEmail) setCustomerEmail(draftEmail);
            if (draftWhatsapp) setCustomerWhatsapp(draftWhatsapp);
            setIsCustomerProfileModalOpen(false);
            setIsScannerOpen(true);
          }}
          onClose={() => {
            if (isProfileLocked && customerName.trim() && customerEmail.trim() && customerWhatsapp.trim()) {
              setIsCustomerProfileModalOpen(false);
            }
          }}
        />

        {/* Customer Digital E-Receipt Modal */}
        {(() => {
          const liveReceiptOrder = receiptToView
            ? allOrders.find((o) => o.orderNumber === receiptToView.orderNumber) || receiptToView
            : null;
          const liveIsPaid =
            liveReceiptOrder && 'isPaid' in liveReceiptOrder
              ? Boolean(liveReceiptOrder.isPaid)
              : false;
          const liveReceiptSent =
            liveReceiptOrder && 'receiptEmailSent' in liveReceiptOrder
              ? Boolean(liveReceiptOrder.receiptEmailSent)
              : false;

          return (
            <CustomerReceiptModal
              isOpen={isCustomerReceiptModalOpen}
              order={liveReceiptOrder}
              onClose={() => setIsCustomerReceiptModalOpen(false)}
              isDark={isDark}
              formatRupiah={formatRupiah}
              initialEmailStatus={
                liveReceiptSent
                  ? 'sent'
                  : !liveIsPaid
                  ? 'waiting_payment'
                  : lastOrder && receiptToView && lastOrder.orderNumber === receiptToView.orderNumber
                  ? emailDeliveryStatus
                  : 'idle'
              }
              initialEmailMessage={
                liveReceiptSent
                  ? `Struk pembayaran lunas telah dikirim ke ${liveReceiptOrder?.customerEmail}`
                  : !liveIsPaid
                  ? 'Struk pembayaran resmi baru akan otomatis dikirim ke email Anda setelah kasir menyatakan pesanan terbayar/lunas.'
                  : lastOrder && receiptToView && lastOrder.orderNumber === receiptToView.orderNumber
                  ? emailDeliveryMessage
                  : ''
              }
            />
          );
        })()}


        {/* Floating Toast Notification Animated */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -20, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: -20, x: '-50%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className={`fixed top-4 left-1/2 z-50 border text-xs font-bold px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 backdrop-blur-md ${
                isDark
                  ? 'bg-neutral-900/95 border-amber-500/50 text-neutral-100'
                  : 'bg-white/95 border-amber-400 text-neutral-900'
              }`}
            >
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
