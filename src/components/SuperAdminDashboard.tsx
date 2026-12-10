import React, { useState, useEffect, useMemo, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Crown,
  LayoutDashboard,
  UtensilsCrossed,
  Printer,
  DollarSign,
  Receipt,
  Users,
  Settings,
  Search,
  CheckCircle2,
  AlertCircle,
  LogOut,
  ArrowRight,
  TrendingUp,
  CreditCard,
  Banknote,
  ShieldCheck,
  KeyRound,
  Trash2,
  Clock,
  Flame,
  Check,
  X,
  ExternalLink,
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  User,
  Lock,
  Unlock,
  MapPin,
  MessageSquareQuote,
  Sun,
  Moon,
  Plus,
  Edit3,
  BarChart3,
  Download,
  HelpCircle,
  Info,
  Upload,
  QrCode,
  FileSpreadsheet,
  Mail,
  Send,
  Copy,
  Loader2,
  Phone,
  Eye,
  EyeOff,
  Camera,
  Image as ImageIcon,
  Calendar
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { OrderStore, StoreOrder } from '../data/orderStore';
import { MenuItem, MenuStore } from '../data/legendMenu';
import { TableQRManager } from './TableQRManager';
import { printHtmlContent } from '../utils/printHelper';
import { useTheme } from '../utils/theme';
import { RESTO_INFO } from '../data/restoInfo';
import { BrandLogo } from './BrandLogo';
import {
  BOOTSTRAP_SUPERADMIN_EMAIL,
  BOOTSTRAP_SUPERADMIN_EMAILS,
  resolvedFirebaseConfig,
} from '../firebase';
import {
  createStaffAccountWithPassword,
  removeStaffRole,
  StaffRole,
  StaffRoleRecord,
  subscribeStaffRoles,
  upsertStaffRole,
} from '../utils/firebaseAuth';
import {
  readCachedAccessSecurity,
  saveAccessSecurityToCloud,
  saveCustomQrisToCloud,
  saveIntegrationSettingsToCloud,
  saveSoldOutItemIdsToCloud,
  subscribeIntegrationSettings,
  subscribeStoreConfig,
} from '../utils/storeConfigSync';
import {
  AccessSecurityConfig,
  releaseTableSessionAsStaff,
  subscribeAllTableSessions,
  TableSessionRecord,
} from '../utils/tableAccessSecurity';
import {
  getReceiptScriptUrl,
  saveReceiptScriptUrl,
  isValidEmailEndpointUrl,
  sendReceiptViaAppsScript,
  VPS_SMTP_BREVO_HANDLER_CODE,
} from '../utils/emailReceipt';
import { recordReceiptUsageEvent } from '../utils/usageMonitor';
import { downloadStaticQrisPng } from '../utils/qrisDownload';

interface SuperAdminDashboardProps {
  onBackToCustomer: () => void;
  onLogout: () => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  onBackToCustomer,
  onLogout,
}) => {
  const [orders, setOrders] = useState<StoreOrder[]>(() => OrderStore.getOrders());
  const [activeTab, setActiveTab] = useState<'laporan' | 'menu' | 'qrcodes' | 'antrean' | 'pengaturan'>('laporan');
  const [currentTime, setCurrentTime] = useState('');
  const [searchMenuQuery, setSearchMenuQuery] = useState('');
  const [searchOrderQuery, setSearchOrderQuery] = useState('');
  const [filterMenuCategory, setFilterMenuCategory] = useState<string>('semua');

  // Global Theme (Dark / Light) with unified localStorage persistence
  const { theme, isDark, toggleTheme: handleToggleTheme } = useTheme();

  // Financial Report Date Filter: default 'harian' (7 Hari Terakhir)
  type ReportPeriod = 'hari_ini' | 'harian' | 'mingguan' | 'bulanan' | 'semua' | 'custom';
  const [chartPeriod, setChartPeriod] = useState<ReportPeriod>('harian');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [reportOrders, setReportOrders] = useState<StoreOrder[]>([]);
  const [isLoadingReportOrders, setIsLoadingReportOrders] = useState(false);
  const reportFetchCacheRef = useRef<Map<string, StoreOrder[]>>(new Map());

  // E-Receipt SMTP / Brevo VPS Config State
  const [receiptScriptUrl, setReceiptScriptUrl] = useState(() => getReceiptScriptUrl());
  const [receiptScriptSaved, setReceiptScriptSaved] = useState(false);
  const [testReceiptEmail, setTestReceiptEmail] = useState('');
  const [isTestingReceiptEmail, setIsTestingReceiptEmail] = useState(false);
  const [testReceiptFeedback, setTestReceiptFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedScriptCode, setCopiedScriptCode] = useState(false);
  const [showScriptGuide, setShowScriptGuide] = useState(false);

  // Collapsible sections in Tab Pengaturan
  type SettingsSectionKey = 'qris' | 'email' | 'security' | 'staff';
  const [expandedSettingsSections, setExpandedSettingsSections] = useState<
    Record<SettingsSectionKey, boolean>
  >({
    qris: false,
    email: false,
    security: false,
    staff: false,
  });
  const toggleSettingsSection = (key: SettingsSectionKey) => {
    setExpandedSettingsSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const areAllSettingsExpanded = Object.values(expandedSettingsSections).every(Boolean);
  const toggleAllSettingsSections = () => {
    const next = !areAllSettingsExpanded;
    setExpandedSettingsSections({
      qris: next,
      email: next,
      security: next,
      staff: next,
    });
  };

  // Single-Device Table Lock & Restaurant Geofencing Config
  const [accessSecurityForm, setAccessSecurityForm] = useState<AccessSecurityConfig>(() =>
    readCachedAccessSecurity()
  );
  const [geofenceLatInput, setGeofenceLatInput] = useState<string>(() => {
    const cached = readCachedAccessSecurity();
    return cached.geofenceLat !== null ? String(cached.geofenceLat) : '';
  });
  const [geofenceLngInput, setGeofenceLngInput] = useState<string>(() => {
    const cached = readCachedAccessSecurity();
    return cached.geofenceLng !== null ? String(cached.geofenceLng) : '';
  });
  const [isCapturingGps, setIsCapturingGps] = useState(false);
  const [isSavingSecurity, setIsSavingSecurity] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [tableSessions, setTableSessions] = useState<Record<string, TableSessionRecord>>({});
  const [unlockingTableName, setUnlockingTableName] = useState<string | null>(null);

  const [orderToVoid, setOrderToVoid] = useState<{ id: string; orderNumber: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Sold out items state saved in localStorage
  const [soldOutItemIds, setSoldOutItemIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('legend_sold_out_items');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Dynamic Menu Catalog state
  const [menuCatalog, setMenuCatalog] = useState<MenuItem[]>(() => MenuStore.getMenu());
  const [isMenuModalOpen, setIsMenuModalOpen] = useState(false);
  const [editingMenuItem, setEditingMenuItem] = useState<MenuItem | null>(null);
  const [menuItemToDelete, setMenuItemToDelete] = useState<MenuItem | null>(null);
  const [menuFormData, setMenuFormData] = useState<{
    name: string;
    category: MenuItem['category'];
    subCategory: string;
    price: number;
    description: string;
    image: string;
    optionsText: string;
    isPopular: boolean;
  }>({
    name: '',
    category: 'main_course',
    subCategory: '',
    price: 35000,
    description: '',
    image: '',
    optionsText: '',
    isPopular: false,
  });
  const [isCompressingMenuImage, setIsCompressingMenuImage] = useState(false);
  const [menuImagePreviewError, setMenuImagePreviewError] = useState(false);

  // QRIS Custom Image Upload
  const [customQrisImage, setCustomQrisImage] = useState<string | null>(() => {
    try {
      return localStorage.getItem('legend_custom_qris_image');
    } catch {
      return null;
    }
  });
  const adminQrisWrapperRef = useRef<HTMLDivElement | null>(null);
  const [isDownloadingAdminQris, setIsDownloadingAdminQris] = useState(false);

  const handleDownloadAdminQris = async () => {
    if (isDownloadingAdminQris) return;
    setIsDownloadingAdminQris(true);
    try {
      const svgEl = adminQrisWrapperRef.current?.querySelector('svg') as SVGSVGElement | null;
      const ok = await downloadStaticQrisPng({
        svgElement: svgEl,
        customQrisImage,
      });
      if (ok) {
        showNotification('QRIS Statis Resto berhasil diunduh sebagai file PNG!');
      } else {
        showNotification('Gagal mengunduh QRIS Statis. Silakan coba lagi.');
      }
    } finally {
      setIsDownloadingAdminQris(false);
    }
  };

  // Staff Access Registry (Firestore /staff_roles - Username/Password or Google)
  const [staffRoles, setStaffRoles] = useState<StaffRoleRecord[]>([]);
  const [staffCreateMode, setStaffCreateMode] = useState<'password' | 'google'>('password');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [showNewStaffPassword, setShowNewStaffPassword] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('cashier');
  const [isSavingStaffRole, setIsSavingStaffRole] = useState(false);
  const [staffCreateError, setStaffCreateError] = useState<string | null>(null);
  const [staffCreateNeedsProviderEnable, setStaffCreateNeedsProviderEnable] = useState(false);

  // Sync orders, menu catalog, store config, integration settings & staff roles in real-time via Firestore
  useEffect(() => {
    const unsubOrders = OrderStore.subscribeStaffOrders((updated) => {
      setOrders(updated);
    });

    const unsubMenu = MenuStore.subscribeAdmin((items) => {
      setMenuCatalog(items);
    });
    void MenuStore.seedDefaultMenuIfEmpty();

    const unsubConfig = subscribeStoreConfig((cfg) => {
      setSoldOutItemIds(cfg.soldOutItemIds);
      setCustomQrisImage(cfg.customQrisImage);
      setAccessSecurityForm(cfg.accessSecurity);
      setGeofenceLatInput(
        cfg.accessSecurity.geofenceLat !== null
          ? String(cfg.accessSecurity.geofenceLat)
          : ''
      );
      setGeofenceLngInput(
        cfg.accessSecurity.geofenceLng !== null
          ? String(cfg.accessSecurity.geofenceLng)
          : ''
      );
    });

    const unsubIntegration = subscribeIntegrationSettings((settings) => {
      if (settings.receiptScriptUrl !== undefined) {
        setReceiptScriptUrl(settings.receiptScriptUrl);
        saveReceiptScriptUrl(settings.receiptScriptUrl);
      }
    });

    const unsubStaffRoles = subscribeStaffRoles((roles) => {
      setStaffRoles(roles);
    });

    const unsubTableSessions = subscribeAllTableSessions((sessionsMap) => {
      setTableSessions(sessionsMap);
    });

    return () => {
      unsubOrders();
      unsubMenu();
      unsubConfig();
      unsubIntegration();
      unsubStaffRoles();
      unsubTableSessions();
    };
  }, []);

  const handleCaptureRestoGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSecurityFeedback({
        type: 'error',
        text: 'Browser ini tidak mendukung pengambilan koordinat GPS otomatis. Silakan salin Latitude & Longitude dari Google Maps.',
      });
      return;
    }
    setIsCapturingGps(true);
    setSecurityFeedback(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setGeofenceLatInput(String(lat));
        setGeofenceLngInput(String(lng));
        setAccessSecurityForm((prev) => ({
          ...prev,
          geofenceLat: lat,
          geofenceLng: lng,
        }));
        setIsCapturingGps(false);
        setSecurityFeedback({
          type: 'success',
          text: `Koordinat berhasil diambil (${lat}, ${lng}, akurasi ~${Math.round(
            pos.coords.accuracy || 0
          )} m). Klik "Simpan Pengaturan Keamanan" di bawah.`,
        });
      },
      (err) => {
        setIsCapturingGps(false);
        setSecurityFeedback({
          type: 'error',
          text:
            err.code === err.PERMISSION_DENIED
              ? 'Izin lokasi ditolak oleh browser. Izinkan akses lokasi atau tempel koordinat dari Google Maps secara manual.'
              : 'Gagal mengambil lokasi GPS. Pastikan GPS aktif lalu coba lagi.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSaveAccessSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityFeedback(null);

    const parsedLat = geofenceLatInput.trim() ? Number(geofenceLatInput.trim()) : null;
    const parsedLng = geofenceLngInput.trim() ? Number(geofenceLngInput.trim()) : null;

    if (
      accessSecurityForm.geofenceEnabled &&
      (parsedLat === null ||
        parsedLng === null ||
        !Number.isFinite(parsedLat) ||
        !Number.isFinite(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180)
    ) {
      setSecurityFeedback({
        type: 'error',
        text: 'Untuk mengaktifkan Kunci Lokasi Resto (Geofencing), isi Latitude dan Longitude yang valid terlebih dahulu.',
      });
      return;
    }

    setIsSavingSecurity(true);
    try {
      const payload: AccessSecurityConfig = {
        ...accessSecurityForm,
        geofenceLat: parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null,
        geofenceLng: parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null,
      };
      await saveAccessSecurityToCloud(payload);
      setSecurityFeedback({
        type: 'success',
        text: 'Pengaturan keamanan QR meja & lokasi resto berhasil disimpan & langsung aktif di seluruh perangkat pelanggan!',
      });
      showNotification('Pengaturan keamanan akses QR & lokasi berhasil disimpan!');
    } catch (err) {
      setSecurityFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengaturan keamanan ke server.',
      });
    } finally {
      setIsSavingSecurity(false);
    }
  };

  const handleAdminUnlockTable = async (tbl: string) => {
    setUnlockingTableName(tbl);
    try {
      await releaseTableSessionAsStaff(tbl);
      showNotification(`Kunci perangkat untuk ${tbl} berhasil dibuka!`);
    } finally {
      setUnlockingTableName(null);
    }
  };

  // Real-time clock update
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
          now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
          ' WIB'
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatRupiah = (val: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(val);

  const showNotification = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // Toggle sold out item
  const handleToggleSoldOut = (itemId: string) => {
    setSoldOutItemIds((prev) => {
      const next = prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId];
      try {
        localStorage.setItem('legend_sold_out_items', JSON.stringify(next));
      } catch {
        // ignore
      }
      void saveSoldOutItemIdsToCloud(next);
      return next;
    });
  };

  // Create regular Username/Password account or authorize Google staff account
  const handleAddStaffRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffCreateError(null);
    setStaffCreateNeedsProviderEnable(false);

    if (staffCreateMode === 'password') {
      const identifierClean = newStaffEmail.trim();
      if (!identifierClean) {
        setStaffCreateError('Mohon isi username atau email untuk akun kasir.');
        return;
      }
      if (newStaffPassword.length < 6) {
        setStaffCreateError('Password minimal 6 karakter.');
        return;
      }
      setIsSavingStaffRole(true);
      try {
        const created = await createStaffAccountWithPassword({
          identifier: identifierClean,
          password: newStaffPassword,
          role: newStaffRole,
          displayName: newStaffName.trim(),
        });
        setNewStaffEmail('');
        setNewStaffPassword('');
        setNewStaffName('');
        const loginHandle = created.username || created.email;
        showNotification(
          `Akun ${newStaffRole === 'superadmin' ? 'Super Admin' : 'Kasir'} "${loginHandle}" berhasil dibuat!`
        );
      } catch (err: any) {
        const code = err?.code || '';
        if (code === 'auth/operation-not-allowed') {
          setStaffCreateNeedsProviderEnable(true);
          setStaffCreateError(
            `Provider Email/Password di project Firebase (${resolvedFirebaseConfig.projectId}) masih nonaktif. Aktifkan dulu 1x di Firebase Console → Authentication → Sign-in method → Email/Password, atau langsung gunakan mode "Hubungkan Gmail" yang sudah aktif otomatis.`
          );
        } else if (code === 'auth/email-already-in-use') {
          setStaffCreateError('Username atau email ini sudah terdaftar. Gunakan nama lain.');
        } else if (code === 'auth/weak-password') {
          setStaffCreateError('Password terlalu lemah (minimal 6 karakter).');
        } else {
          setStaffCreateError(err?.message || 'Gagal membuat akun staf.');
        }
      } finally {
        setIsSavingStaffRole(false);
      }
      return;
    }

    const emailClean = newStaffEmail.trim().toLowerCase();
    if (!emailClean || !emailClean.includes('@')) {
      setStaffCreateError('Mohon masukkan alamat email Google yang valid.');
      return;
    }
    setIsSavingStaffRole(true);
    try {
      await upsertStaffRole({
        email: emailClean,
        role: newStaffRole,
        displayName: newStaffName.trim() || emailClean.split('@')[0],
      });
      setNewStaffEmail('');
      setNewStaffName('');
      showNotification(
        `Akses Google ${newStaffRole === 'superadmin' ? 'Super Admin' : 'Kasir'} untuk ${emailClean} berhasil disimpan!`
      );
    } catch (err: any) {
      setStaffCreateError(err?.message || 'Gagal menyimpan akses staf.');
    } finally {
      setIsSavingStaffRole(false);
    }
  };

  const handleRemoveStaffRole = async (entry: StaffRoleRecord) => {
    try {
      await removeStaffRole(entry.id);
      const label = entry.username || entry.email;
      showNotification(`Akses staf ${label} berhasil dicabut.`);
    } catch (err: any) {
      showNotification(err?.message || 'Gagal mencabut akses staf.');
    }
  };

  // QRIS Custom Image Uploader
  const handleUploadQris = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = reader.result as string;
      if (base64.length > 700000) {
        showNotification('Ukuran foto QRIS terlalu besar (maks. 500KB agar cepat dibuka pelanggan).');
        return;
      }
      setCustomQrisImage(base64);
      try {
        localStorage.setItem('legend_custom_qris_image', base64);
        window.dispatchEvent(new CustomEvent('legend_qris_image_updated', { detail: base64 }));
      } catch {
        // ignore
      }
      void saveCustomQrisToCloud(base64);
      showNotification('Foto barcode QRIS toko berhasil disimpan & disinkronkan ke semua perangkat!');
    };
    reader.readAsDataURL(file);
  };

  const handleResetQris = () => {
    setCustomQrisImage(null);
    try {
      localStorage.removeItem('legend_custom_qris_image');
      window.dispatchEvent(new CustomEvent('legend_qris_image_updated', { detail: null }));
    } catch {
      // ignore
    }
    void saveCustomQrisToCloud(null);
    showNotification('Barcode QRIS dikembalikan ke QRIS bawaan standar!');
  };

  // Execute void order
  const handleExecuteVoidOrder = () => {
    if (orderToVoid) {
      OrderStore.deleteOrder(orderToVoid.id);
      showNotification(`Tiket ${orderToVoid.orderNumber} berhasil dihapus / divoid!`);
      setOrderToVoid(null);
    }
  };

  const compressMenuImageToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new window.Image();
      img.onload = () => {
        try {
          const maxDim = 400;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const targetW = Math.max(1, Math.round(img.width * ratio));
          const targetH = Math.max(1, Math.round(img.height * ratio));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Browser tidak mendukung pemrosesan gambar.'));
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);

          let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
          if (dataUrl.length > 130000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.48);
          }
          URL.revokeObjectURL(objectUrl);
          if (dataUrl.length > 180000) {
            reject(new Error('Ukuran foto masih terlalu besar setelah dikompres. Pilih foto lain.'));
            return;
          }
          resolve(dataUrl);
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('File gambar tidak dapat dibaca.'));
      };
      img.src = objectUrl;
    });
  };

  const handleUploadMenuImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsCompressingMenuImage(true);
    setMenuImagePreviewError(false);
    try {
      const compressed = await compressMenuImageToDataUrl(file);
      setMenuFormData((prev) => ({ ...prev, image: compressed }));
      const kb = Math.max(1, Math.round((compressed.length * 0.75) / 1024));
      showNotification(`Foto menu siap disimpan (dikompres menjadi ~${kb} KB).`);
    } catch (err: any) {
      showNotification(err?.message || 'Gagal memproses foto menu.');
    } finally {
      setIsCompressingMenuImage(false);
    }
  };

  const parseMenuOptions = (raw: string): string[] => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const part of raw.split(',')) {
      const clean = part.trim().slice(0, 60);
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
        if (list.length >= 10) break;
      }
    }
    return list;
  };

  // Menu CRUD actions
  const handleOpenAddMenuModal = () => {
    setEditingMenuItem(null);
    setMenuImagePreviewError(false);
    setMenuFormData({
      name: '',
      category: 'main_course',
      subCategory: 'Menu Pilihan Resto',
      price: 35000,
      description: '',
      image: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80',
      optionsText: '',
      isPopular: false,
    });
    setIsMenuModalOpen(true);
  };

  const handleOpenEditMenuModal = (item: MenuItem) => {
    setEditingMenuItem(item);
    setMenuImagePreviewError(false);
    setMenuFormData({
      name: item.name,
      category: item.category,
      subCategory: item.subCategory || '',
      price: item.price,
      description: item.description,
      image: item.image || '',
      optionsText: Array.isArray(item.options) ? item.options.join(', ') : '',
      isPopular: !!item.isPopular,
    });
    setIsMenuModalOpen(true);
  };

  const handleSaveMenuSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!menuFormData.name.trim()) return;

    const cleanImage = menuFormData.image.trim();
    if (cleanImage.length > 250000) {
      showNotification('Ukuran gambar menu terlalu besar. Silakan upload ulang atau gunakan URL yang lebih pendek.');
      return;
    }

    const parsedOptions = parseMenuOptions(menuFormData.optionsText);

    if (editingMenuItem) {
      const updated: MenuItem = {
        ...editingMenuItem,
        name: menuFormData.name.trim(),
        category: menuFormData.category,
        subCategory: menuFormData.subCategory.trim() || undefined,
        price: Number(menuFormData.price) || 0,
        description: menuFormData.description.trim(),
        image: cleanImage || undefined,
        options: parsedOptions.length > 0 ? parsedOptions : undefined,
        isPopular: menuFormData.isPopular,
      };
      await MenuStore.updateItem(updated);
      setMenuCatalog(MenuStore.getMenu());
      showNotification(`Menu "${updated.name}" berhasil diperbarui di database cloud!`);
    } else {
      const created = await MenuStore.addItem({
        name: menuFormData.name.trim(),
        category: menuFormData.category,
        subCategory: menuFormData.subCategory.trim() || undefined,
        price: Number(menuFormData.price) || 0,
        description: menuFormData.description.trim(),
        image: cleanImage || undefined,
        options: parsedOptions.length > 0 ? parsedOptions : undefined,
        isPopular: menuFormData.isPopular,
      });
      setMenuCatalog(MenuStore.getMenu());
      showNotification(`Menu baru "${created.name}" berhasil ditambahkan ke database cloud!`);
    }
    setIsMenuModalOpen(false);
  };

  const handleConfirmDeleteMenu = async () => {
    if (menuItemToDelete) {
      await MenuStore.deleteItem(menuItemToDelete.id);
      setMenuCatalog(MenuStore.getMenu());
      showNotification(`Menu "${menuItemToDelete.name}" berhasil dihapus dari katalog cloud!`);
      setMenuItemToDelete(null);
    }
  };

  const toLocalDateInput = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const parseLocalDateStartMs = (ymd: string): number => {
    const [y, m, day] = ymd.split('-').map(Number);
    if (!y || !m || !day) return 0;
    return new Date(y, m - 1, day, 0, 0, 0, 0).getTime();
  };

  const parseLocalDateEndMs = (ymd: string): number => {
    const [y, m, day] = ymd.split('-').map(Number);
    if (!y || !m || !day) return Date.now();
    return new Date(y, m - 1, day, 23, 59, 59, 999).getTime();
  };

  const formatShortDateId = (ms: number) =>
    new Date(ms).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  // Active report date window based on selected preset or custom start/end dates
  const activeReportDateRange = useMemo(() => {
    const now = new Date();
    const todayYmd = toLocalDateInput(now);
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (chartPeriod === 'hari_ini') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: todayEnd.getTime(),
        startYmd: todayYmd,
        endYmd: todayYmd,
        label: `Hari Ini (${formatShortDateId(start.getTime())})`,
        shortLabel: 'Hari Ini',
      };
    }

    if (chartPeriod === 'harian') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: todayEnd.getTime(),
        startYmd: toLocalDateInput(start),
        endYmd: todayYmd,
        label: `7 Hari Terakhir (${formatShortDateId(start.getTime())} – ${formatShortDateId(todayEnd.getTime())})`,
        shortLabel: '7 Hari Terakhir',
      };
    }

    if (chartPeriod === 'mingguan') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 27, 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: todayEnd.getTime(),
        startYmd: toLocalDateInput(start),
        endYmd: todayYmd,
        label: `4 Minggu Terakhir (${formatShortDateId(start.getTime())} – ${formatShortDateId(todayEnd.getTime())})`,
        shortLabel: '4 Minggu Terakhir',
      };
    }

    if (chartPeriod === 'bulanan') {
      const start = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: todayEnd.getTime(),
        startYmd: toLocalDateInput(start),
        endYmd: todayYmd,
        label: `6 Bulan Terakhir (${formatShortDateId(start.getTime())} – ${formatShortDateId(todayEnd.getTime())})`,
        shortLabel: '6 Bulan Terakhir',
      };
    }

    if (chartPeriod === 'semua') {
      return {
        startMs: null as number | null,
        endMs: null as number | null,
        startYmd: 'semua',
        endYmd: todayYmd,
        label: 'Semua Periode Waktu',
        shortLabel: 'Semua Waktu',
      };
    }

    // Custom date range
    const safeStart = customStartDate || todayYmd;
    const safeEnd = customEndDate || safeStart;
    const orderedStart = safeStart <= safeEnd ? safeStart : safeEnd;
    const orderedEnd = safeStart <= safeEnd ? safeEnd : safeStart;
    const startMs = parseLocalDateStartMs(orderedStart);
    const endMs = parseLocalDateEndMs(orderedEnd);
    const sameDay = orderedStart === orderedEnd;
    return {
      startMs,
      endMs,
      startYmd: orderedStart,
      endYmd: orderedEnd,
      label: sameDay
        ? `Tanggal ${formatShortDateId(startMs)}`
        : `${formatShortDateId(startMs)} – ${formatShortDateId(endMs)}`,
      shortLabel: sameDay
        ? formatShortDateId(startMs)
        : `${new Date(startMs).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} – ${new Date(endMs).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`,
    };
  }, [chartPeriod, customStartDate, customEndDate]);

  const handleSelectReportPeriod = (nextPeriod: ReportPeriod) => {
    setChartPeriod(nextPeriod);
    if (nextPeriod === 'custom') {
      if (activeReportDateRange.startYmd !== 'semua') {
        setCustomStartDate(activeReportDateRange.startYmd);
        setCustomEndDate(activeReportDateRange.endYmd);
      }
    }
  };

  // All-time stats (for global queue/tab badges)
  const stats = useMemo(() => {
    const totalSemuaPesanan = orders.length;
    const lunasOrders = orders.filter((o) => o.isPaid || o.status === 'lunas');
    const totalOmzet = lunasOrders.reduce((sum, o) => sum + o.total, 0);

    const qrisOrders = lunasOrders.filter((o) =>
      o.paymentMethod?.toLowerCase().includes('qris')
    );
    const tunaiOrders = lunasOrders.filter(
      (o) => !o.paymentMethod?.toLowerCase().includes('qris')
    );

    const omzetQris = qrisOrders.reduce((sum, o) => sum + o.total, 0);
    const omzetTunai = tunaiOrders.reduce((sum, o) => sum + o.total, 0);

    const activeOrders = orders.filter(
      (o) => o.status !== 'lunas' && o.status !== 'batal'
    );
    const avgTicket = lunasOrders.length > 0 ? Math.round(totalOmzet / lunasOrders.length) : 0;

    return {
      totalSemuaPesanan,
      lunasCount: lunasOrders.length,
      activeCount: activeOrders.length,
      totalOmzet,
      omzetQris,
      omzetTunai,
      avgTicket,
    };
  }, [orders]);

  // Fetch historical orders on demand for the selected Financial Report date window
  useEffect(() => {
    if (activeTab !== 'laporan') return;
    let isCancelled = false;
    const rangeKey = `${activeReportDateRange.startMs ?? 'all'}_${activeReportDateRange.endMs ?? 'all'}`;
    const cached = reportFetchCacheRef.current.get(rangeKey);
    if (cached) {
      setReportOrders(cached);
      setIsLoadingReportOrders(false);
      return;
    }

    setIsLoadingReportOrders(true);
    OrderStore.fetchOrdersByDateRange(
      activeReportDateRange.startMs,
      activeReportDateRange.endMs
    )
      .then((fetched) => {
        if (isCancelled) return;
        reportFetchCacheRef.current.set(rangeKey, fetched);
        setReportOrders(fetched);
      })
      .catch((err) => {
        if (!isCancelled) {
          console.warn('Gagal memuat data arsip laporan:', err);
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoadingReportOrders(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [activeTab, activeReportDateRange.startMs, activeReportDateRange.endMs]);

  // Filtered paid orders matching selected date range (merges on-demand archive + latest live updates)
  const filteredReportLunasOrders = useMemo(() => {
    const mergedById = new Map<string, StoreOrder>();
    for (const o of reportOrders) {
      mergedById.set(o.id, o);
    }
    for (const o of orders) {
      mergedById.set(o.id, o);
    }
    const lunasOrders = Array.from(mergedById.values())
      .filter((o) => o.isPaid || o.status === 'lunas')
      .sort((a, b) => b.timestamp - a.timestamp);

    if (activeReportDateRange.startMs === null && activeReportDateRange.endMs === null) {
      return lunasOrders;
    }
    return lunasOrders.filter((o) => {
      const ts = Number(o.timestamp) || 0;
      if (activeReportDateRange.startMs !== null && ts < activeReportDateRange.startMs) return false;
      if (activeReportDateRange.endMs !== null && ts > activeReportDateRange.endMs) return false;
      return true;
    });
  }, [reportOrders, orders, activeReportDateRange]);

  // Stats scoped to the active report date filter
  const reportStats = useMemo(() => {
    const totalOmzet = filteredReportLunasOrders.reduce((sum, o) => sum + o.total, 0);
    const qrisOrders = filteredReportLunasOrders.filter((o) =>
      o.paymentMethod?.toLowerCase().includes('qris')
    );
    const tunaiOrders = filteredReportLunasOrders.filter(
      (o) => !o.paymentMethod?.toLowerCase().includes('qris')
    );
    const omzetQris = qrisOrders.reduce((sum, o) => sum + o.total, 0);
    const omzetTunai = tunaiOrders.reduce((sum, o) => sum + o.total, 0);
    const lunasCount = filteredReportLunasOrders.length;
    const avgTicket = lunasCount > 0 ? Math.round(totalOmzet / lunasCount) : 0;

    return {
      lunasCount,
      totalOmzet,
      omzetQris,
      omzetTunai,
      avgTicket,
    };
  }, [filteredReportLunasOrders]);

  const displayKpiStats = activeTab === 'laporan' ? reportStats : stats;

  // Dynamic Chart & Period Aggregation
  const chartData = useMemo(() => {
    const now = new Date();

    const buildIntradayBuckets = (dayStartMs: number) => {
      const blocks = [
        { label: '00–06', startH: 0, endH: 6 },
        { label: '06–11', startH: 6, endH: 11 },
        { label: '11–15', startH: 11, endH: 15 },
        { label: '15–18', startH: 15, endH: 18 },
        { label: '18–22', startH: 18, endH: 22 },
        { label: '22–24', startH: 22, endH: 24 },
      ];
      const base = new Date(dayStartMs);
      return blocks.map((b) => {
        const bStart = new Date(base.getFullYear(), base.getMonth(), base.getDate(), b.startH, 0, 0, 0).getTime();
        const bEnd = new Date(base.getFullYear(), base.getMonth(), base.getDate(), b.endH, 0, 0, 0).getTime() - 1;
        const bucketOrders = filteredReportLunasOrders.filter((o) => o.timestamp >= bStart && o.timestamp <= bEnd);
        return {
          label: `Jam ${b.label}`,
          dateStr: b.label,
          revenue: bucketOrders.reduce((s, o) => s + o.total, 0),
          orderCount: bucketOrders.length,
        };
      });
    };

    if (chartPeriod === 'hari_ini') {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
      return buildIntradayBuckets(todayStart);
    }

    if (chartPeriod === 'harian') {
      const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dayLabel = days[d.getDay()];
        const dateStr = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
        const dayOrders = filteredReportLunasOrders.filter((o) => {
          const od = new Date(o.timestamp);
          return (
            od.getFullYear() === d.getFullYear() &&
            od.getMonth() === d.getMonth() &&
            od.getDate() === d.getDate()
          );
        });
        result.push({
          label: `${dayLabel} (${dateStr})`,
          dateStr,
          revenue: dayOrders.reduce((s, o) => s + o.total, 0),
          orderCount: dayOrders.length,
        });
      }
      return result;
    }

    if (chartPeriod === 'mingguan') {
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      for (let w = 3; w >= 0; w--) {
        const endDate = new Date(now);
        endDate.setHours(23, 59, 59, 999);
        endDate.setDate(endDate.getDate() - w * 7);

        const startDate = new Date(endDate);
        startDate.setHours(0, 0, 0, 0);
        startDate.setDate(startDate.getDate() - 6);

        const weekOrders = filteredReportLunasOrders.filter((o) => {
          const od = new Date(o.timestamp);
          return od >= startDate && od <= endDate;
        });

        const startStr = startDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        const endStr = endDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });

        result.push({
          label: `Minggu ${4 - w}`,
          dateStr: `${startStr} - ${endStr}`,
          revenue: weekOrders.reduce((s, o) => s + o.total, 0),
          orderCount: weekOrders.length,
        });
      }
      return result;
    }

    if (chartPeriod === 'bulanan') {
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      for (let m = 5; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
        const monthShort = d.toLocaleDateString('id-ID', { month: 'short' });
        const monthYear = d.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
        const monthOrders = filteredReportLunasOrders.filter((o) => {
          const od = new Date(o.timestamp);
          return od.getFullYear() === d.getFullYear() && od.getMonth() === d.getMonth();
        });
        result.push({
          label: monthShort,
          dateStr: monthYear,
          revenue: monthOrders.reduce((s, o) => s + o.total, 0),
          orderCount: monthOrders.length,
        });
      }
      return result;
    }

    if (chartPeriod === 'semua') {
      const timestamps = filteredReportLunasOrders.map((o) => o.timestamp).filter((t) => Number.isFinite(t));
      const minTs = timestamps.length > 0 ? Math.min(...timestamps) : now.getTime();
      const minDate = new Date(minTs);
      const startMonth = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
      const endMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const monthsDiff =
        (endMonth.getFullYear() - startMonth.getFullYear()) * 12 +
        (endMonth.getMonth() - startMonth.getMonth()) +
        1;
      const totalMonths = Math.min(12, Math.max(3, monthsDiff));
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      for (let m = totalMonths - 1; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
        const monthYear = d.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
        const monthOrders = filteredReportLunasOrders.filter((o) => {
          const od = new Date(o.timestamp);
          return od.getFullYear() === d.getFullYear() && od.getMonth() === d.getMonth();
        });
        result.push({
          label: d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
          dateStr: monthYear,
          revenue: monthOrders.reduce((s, o) => s + o.total, 0),
          orderCount: monthOrders.length,
        });
      }
      return result;
    }

    // Custom date range: dynamically bucket by intraday, daily, weekly, or monthly
    const startMs = activeReportDateRange.startMs ?? now.getTime();
    const endMs = activeReportDateRange.endMs ?? now.getTime();
    const spanDays = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));

    if (spanDays === 1) {
      return buildIntradayBuckets(startMs);
    }

    if (spanDays <= 31) {
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      const cursor = new Date(startMs);
      cursor.setHours(0, 0, 0, 0);
      while (cursor.getTime() <= endMs) {
        const y = cursor.getFullYear();
        const mo = cursor.getMonth();
        const da = cursor.getDate();
        const dateStr = cursor.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
        const dayOrders = filteredReportLunasOrders.filter((o) => {
          const od = new Date(o.timestamp);
          return od.getFullYear() === y && od.getMonth() === mo && od.getDate() === da;
        });
        result.push({
          label: cursor.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }),
          dateStr,
          revenue: dayOrders.reduce((s, o) => s + o.total, 0),
          orderCount: dayOrders.length,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      return result;
    }

    if (spanDays <= 180) {
      const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
      let wStart = startMs;
      let idx = 1;
      while (wStart <= endMs) {
        const wEndDate = new Date(wStart);
        wEndDate.setDate(wEndDate.getDate() + 6);
        wEndDate.setHours(23, 59, 59, 999);
        const wEnd = Math.min(endMs, wEndDate.getTime());
        const weekOrders = filteredReportLunasOrders.filter((o) => o.timestamp >= wStart && o.timestamp <= wEnd);
        const sLabel = new Date(wStart).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        const eLabel = new Date(wEnd).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        result.push({
          label: `Minggu ${idx}`,
          dateStr: `${sLabel} - ${eLabel}`,
          revenue: weekOrders.reduce((s, o) => s + o.total, 0),
          orderCount: weekOrders.length,
        });
        idx += 1;
        const nextStart = new Date(wEnd);
        nextStart.setDate(nextStart.getDate() + 1);
        nextStart.setHours(0, 0, 0, 0);
        wStart = nextStart.getTime();
      }
      return result;
    }

    // > 180 days: monthly buckets
    const result: { label: string; dateStr: string; revenue: number; orderCount: number }[] = [];
    const sDate = new Date(startMs);
    const eDate = new Date(endMs);
    const cursor = new Date(sDate.getFullYear(), sDate.getMonth(), 1);
    while (cursor <= eDate) {
      const y = cursor.getFullYear();
      const mo = cursor.getMonth();
      const monthOrders = filteredReportLunasOrders.filter((o) => {
        const od = new Date(o.timestamp);
        return od.getFullYear() === y && od.getMonth() === mo;
      });
      result.push({
        label: cursor.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
        dateStr: cursor.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' }),
        revenue: monthOrders.reduce((s, o) => s + o.total, 0),
        orderCount: monthOrders.length,
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return result;
  }, [filteredReportLunasOrders, chartPeriod, activeReportDateRange]);

  const maxChartRevenue = useMemo(() => {
    return Math.max(...chartData.map((d) => d.revenue), 100000);
  }, [chartData]);

  // Best Selling Menu Items Aggregation (scoped to active report period)
  const topSellingMenus = useMemo(() => {
    const counts: Record<string, { name: string; quantity: number; revenue: number; category: string }> = {};

    filteredReportLunasOrders.forEach((o) => {
      o.items.forEach((it) => {
        const id = it.menu.id;
        if (!counts[id]) {
          counts[id] = {
            name: it.menu.name,
            quantity: 0,
            revenue: 0,
            category: it.menu.category,
          };
        }
        counts[id].quantity += it.quantity;
        counts[id].revenue += it.quantity * it.menu.price;
      });
    });

    const arr = Object.values(counts);
    arr.sort((a, b) => b.quantity - a.quantity);
    return arr.slice(0, 5);
  }, [filteredReportLunasOrders]);

  // Export CSV Excel function (scoped to active report date filter)
  const handleExportCSV = () => {
    const headers = [
      'No Tiket',
      'Nomor Meja',
      'Nama Pemesan',
      'Email Pemesan',
      'Tanggal & Waktu',
      'Metode Bayar',
      'Item Dipesan',
      'Total (IDR)',
      'Catatan Khusus',
    ];

    const rows = filteredReportLunasOrders.map((o) => [
      o.orderNumber,
      o.tableNumber,
      `"${o.customerName.replace(/"/g, '""')}"`,
      `"${(o.customerEmail || '-').replace(/"/g, '""')}"`,
      `"${new Date(o.timestamp).toLocaleString('id-ID')}"`,
      o.paymentMethod,
      `"${o.items.map((it) => `${it.quantity}x ${it.menu.name}`).join('; ')}"`,
      o.total,
      `"${(o.notes || '-').replace(/"/g, '""')}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const rangeSlug =
      activeReportDateRange.startYmd === 'semua'
        ? `Semua_sd_${activeReportDateRange.endYmd}`
        : `${activeReportDateRange.startYmd}_sd_${activeReportDateRange.endYmd}`;
    link.setAttribute('download', `Laporan_Finansial_Legend_Resto_${rangeSlug}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification(`Laporan periode ${activeReportDateRange.shortLabel} (.CSV) berhasil diunduh!`);
  };

  // Export Printable PDF Report (scoped to active report date filter)
  const handlePrintFinancialReport = () => {
    const rowsHtml = filteredReportLunasOrders
      .map(
        (o) => `
        <tr style="border-bottom: 1px solid #ddd;">
          <td style="padding: 8px; font-weight: bold;">${o.orderNumber}</td>
          <td style="padding: 8px;">${o.tableNumber} - ${o.customerName}</td>
          <td style="padding: 8px;">${new Date(o.timestamp).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
          <td style="padding: 8px;">${o.items.map((i) => `${i.quantity}x ${i.menu.name}`).join(', ')}</td>
          <td style="padding: 8px;">${o.paymentMethod}</td>
          <td style="padding: 8px; font-weight: bold; text-align: right;">${formatRupiah(o.total)}</td>
        </tr>
      `
      )
      .join('');

    const fullDoc = `
      <div style="font-family: system-ui, -apple-system, sans-serif; color: #111; max-width: 850px; margin: 0 auto;">
        <div style="border-bottom: 2px solid #000; padding-bottom: 12px; margin-bottom: 16px;">
          <h2 style="margin: 0; font-size: 22px; text-transform: uppercase;">${RESTO_INFO.name}</h2>
          <p style="margin: 2px 0; font-size: 13px; color: #555;">LAPORAN FINANSIAL &amp; REKAP OMZET OWNER</p>
          <p style="margin: 2px 0; font-size: 11px; color: #555;">${RESTO_INFO.address} · Telp: ${RESTO_INFO.phone} · IG: ${RESTO_INFO.instagram}</p>
          <p style="margin: 4px 0 2px; font-size: 12px; font-weight: bold; color: #111;">Periode Laporan: ${activeReportDateRange.label}</p>
          <p style="margin: 2px 0; font-size: 11px; color: #777;">Dicetak pada: ${new Date().toLocaleString('id-ID')} | Total Transaksi: ${filteredReportLunasOrders.length} Pesanan</p>
        </div>

        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px;">
          <div style="border: 1px solid #ccc; border-radius: 8px; padding: 10px;">
            <div style="font-size: 11px; color: #666;">TOTAL OMZET</div>
            <div style="font-size: 16px; font-weight: bold;">${formatRupiah(reportStats.totalOmzet)}</div>
          </div>
          <div style="border: 1px solid #ccc; border-radius: 8px; padding: 10px;">
            <div style="font-size: 11px; color: #666;">OMZET QRIS ONLINE</div>
            <div style="font-size: 16px; font-weight: bold;">${formatRupiah(reportStats.omzetQris)}</div>
          </div>
          <div style="border: 1px solid #ccc; border-radius: 8px; padding: 10px;">
            <div style="font-size: 11px; color: #666;">KASIR TUNAI</div>
            <div style="font-size: 16px; font-weight: bold;">${formatRupiah(reportStats.omzetTunai)}</div>
          </div>
          <div style="border: 1px solid #ccc; border-radius: 8px; padding: 10px;">
            <div style="font-size: 11px; color: #666;">RATA-RATA TIKET (AOV)</div>
            <div style="font-size: 16px; font-weight: bold;">${formatRupiah(reportStats.avgTicket)}</div>
          </div>
        </div>

        <h3 style="font-size: 14px; text-transform: uppercase; margin-bottom: 8px;">Daftar Transaksi Lunas</h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
          <thead>
            <tr style="background: #f3f4f6; border-bottom: 2px solid #999;">
              <th style="padding: 8px;">No Tiket</th>
              <th style="padding: 8px;">Meja & Tamu</th>
              <th style="padding: 8px;">Tanggal & Waktu</th>
              <th style="padding: 8px;">Item Menu</th>
              <th style="padding: 8px;">Metode Bayar</th>
              <th style="padding: 8px; text-align: right;">Total Tagihan</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="6" style="padding: 16px; text-align: center; color: #777;">Tidak ada transaksi lunas pada periode tanggal ini.</td></tr>'}
          </tbody>
        </table>

        <div style="margin-top: 30px; text-align: right; font-size: 11px; color: #555;">
          <p>Disetujui oleh:</p>
          <div style="height: 50px;"></div>
          <p style="font-weight: bold;">( Owner / Manajer Legend Resto )</p>
        </div>
      </div>
    `;

    printHtmlContent(`Laporan Finansial (${activeReportDateRange.shortLabel}) - Legend Resto`, fullDoc);
  };

  // Filtered menu for Menu Manager tab
  const filteredMenuList = useMemo(() => {
    return menuCatalog.filter((m) => {
      const matchCat = filterMenuCategory === 'semua' || m.category === filterMenuCategory;
      const q = searchMenuQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.subCategory && m.subCategory.toLowerCase().includes(q));
      return matchCat && matchSearch;
    });
  }, [menuCatalog, filterMenuCategory, searchMenuQuery]);

  // Filtered orders for Order Monitor tab
  const filteredOrdersList = useMemo(() => {
    return orders.filter((o) => {
      const q = searchOrderQuery.toLowerCase().trim();
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.tableNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.paymentMethod.toLowerCase().includes(q)
      );
    });
  }, [orders, searchOrderQuery]);

  return (
    <div
      className={`min-h-screen flex flex-col font-sans selection:bg-amber-500 selection:text-neutral-950 relative transition-colors duration-200 ${
        isDark ? 'bg-neutral-950 text-neutral-100' : 'bg-neutral-100 text-neutral-900'
      }`}
    >
      {/* Toast Notification Banner */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-neutral-950 text-amber-400 font-semibold text-xs sm:text-sm rounded-xl shadow-lg flex items-center gap-2 border border-amber-500/40"
          >
            <CheckCircle2 className="w-4 h-4 stroke-[2]" />
            <span>{toastMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Header Super Admin */}
      <header
        className={`sticky top-0 z-40 backdrop-blur-md border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xl transition-colors ${
          isDark
            ? 'bg-neutral-900/95 border-amber-500/30'
            : 'bg-white/95 border-amber-500/40 text-neutral-900'
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToCustomer}
            className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95 ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border-neutral-700'
                : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800 border-neutral-300'
            }`}
            title="Kembali ke Layar Tamu / Meja"
          >
            <UtensilsCrossed className="w-4 h-4 text-amber-500" />
            <span className="hidden sm:inline">Layar Tamu</span>
          </button>

          <div className={`h-6 w-px hidden sm:block ${isDark ? 'bg-neutral-700' : 'bg-neutral-300'}`} />

          <div>
            <div className="flex items-center gap-2">
              <BrandLogo size="sm" />
              <span className={`px-2.5 py-0.5 border text-[11px] font-black rounded-lg uppercase tracking-wider flex items-center gap-1 shadow-sm ${
                isDark
                  ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                  : 'bg-amber-100 border-amber-400 text-amber-900'
              }`}>
                <Crown className={`w-3.5 h-3.5 ${isDark ? 'fill-amber-400 text-amber-400' : 'fill-amber-700 text-amber-700'}`} />
                <span>Super Admin</span>
              </span>
            </div>
            <div className={`flex items-center gap-2 text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
              <span className={`font-medium ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                Akses Penuh Owner &amp; Manajer
              </span>
              <span className="text-neutral-400">·</span>
              <span className="hidden md:inline">{currentTime}</span>
            </div>
          </div>
        </div>

        {/* Right Tools: Dark/Light Mode + Reset + Logout */}
        <div className="flex items-center gap-2">
          {/* Dark / Light Toggle */}
          <button
            type="button"
            onClick={handleToggleTheme}
            className={`p-2 rounded-xl border transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95 ${
              isDark
                ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-400 border-neutral-700'
                : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800 border-neutral-300'
            }`}
            title={isDark ? 'Beralih ke Mode Terang (Light Mode)' : 'Beralih ke Mode Gelap (Dark Mode)'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-neutral-700" />}
            <span className="hidden md:inline">{isDark ? 'Light' : 'Dark'}</span>
          </button>

          {/* Button: Logout directly */}
          <button
            type="button"
            onClick={onLogout}
            className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-xl border border-rose-500/30 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95"
            title="Kunci & Keluar ke Layar Tamu"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Keluar</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-5 space-y-5">
        {/* KPI Banner Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div
            className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm ${
              isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Total Omzet Resto
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                {formatRupiah(displayKpiStats.totalOmzet)}
              </span>
            </div>
          </div>

          <div
            className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm ${
              isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                QRIS Terverifikasi
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                {formatRupiah(displayKpiStats.omzetQris)}
              </span>
            </div>
          </div>

          <div
            className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm ${
              isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-500 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Kasir Tunai
              </span>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-blue-400' : 'text-blue-700'}`}>
                {formatRupiah(displayKpiStats.omzetTunai)}
              </span>
            </div>
          </div>

          <div
            className={`p-3.5 border rounded-2xl flex items-center gap-3 shadow-sm relative ${
              isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-purple-500/15 text-purple-500 border border-purple-500/30 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className={`text-[10px] font-semibold uppercase tracking-wider block truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Rata-rata Tiket
                </span>
                {/* Tooltip explaining Rata-rata Tiket (AOV) */}
                <div className="group relative shrink-0">
                  <HelpCircle className="w-3.5 h-3.5 text-neutral-400 hover:text-amber-500 cursor-help" />
                  <div
                    className={`hidden group-hover:block absolute bottom-full right-0 mb-2 w-64 p-2.5 rounded-xl border text-[11px] leading-relaxed shadow-2xl z-50 ${
                      isDark
                        ? 'bg-neutral-900 border-neutral-700 text-neutral-200'
                        : 'bg-white border-neutral-300 text-neutral-800'
                    }`}
                  >
                    <p className={`font-bold mb-0.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>Apa itu Rata-rata Tiket?</p>
                    <p>
                      <strong>Average Order Value (AOV):</strong> Rata-rata nilai rupiah yang dibelanjakan tamu dalam satu kali pesan (Total Omzet ÷ Jumlah Tiket Selesai).
                    </p>
                    <p className={`mt-1 text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Metrik ini berguna untuk mengukur daya beli pelanggan resto dan keberhasilan strategi penawaran menu.
                    </p>
                  </div>
                </div>
              </div>
              <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${isDark ? 'text-purple-400' : 'text-purple-700'}`}>
                {formatRupiah(displayKpiStats.avgTicket)}
              </span>
            </div>
          </div>
        </div>

        {/* Tab Navigation Navigation Bar */}
        <div className={`flex items-center gap-2 overflow-x-auto no-scrollbar border-b pb-2 ${
          isDark ? 'border-neutral-800' : 'border-neutral-200'
        }`}>
          {[
            { id: 'laporan', label: 'Laporan Finansial & Omzet', count: reportStats.lunasCount },
            { id: 'menu', label: 'Manajemen Menu & Stok', count: menuCatalog.length },
            { id: 'qrcodes', label: 'Pusat Cetak 13 QR Meja', count: 13 },
            { id: 'antrean', label: 'Pantau Antrean & Void Tiket', count: orders.length },
            { id: 'pengaturan', label: 'Pengaturan Akun & QRIS', count: null },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-amber-500 text-neutral-950 shadow-md font-black'
                    : isDark
                    ? 'bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800'
                    : 'bg-white hover:bg-neutral-200 text-neutral-700 border border-neutral-300'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== null && (
                  <span
                    className={`px-2 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                      isActive
                        ? 'bg-neutral-950 text-amber-400'
                        : isDark
                        ? 'bg-neutral-800 text-neutral-400'
                        : 'bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: LAPORAN FINANSIAL & DASHBOARD GRAFIK OMZET */}
        {activeTab === 'laporan' && (
          <div className="space-y-5">
            {/* Header & Export Tools */}
            <div
              className={`border rounded-3xl p-5 shadow-sm space-y-4 ${
                isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
              }`}
            >
              <div className={`space-y-4 pb-4 border-b ${
                isDark ? 'border-neutral-800' : 'border-neutral-200'
              }`}>
                <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                  <div>
                    <h3 className={`text-base sm:text-lg font-black font-serif ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                      Dashboard Finansial & Tren Pendapatan Resto
                    </h3>
                    <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Default menampilkan 7 hari terakhir. Pilih rentang waktu atau atur tanggal sesuai kebutuhan owner.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                    {/* Export Excel / CSV Button */}
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                      title="Unduh data transaksi sesuai filter periode dalam format file CSV / Excel"
                    >
                      <Download className="w-4 h-4" />
                      <span>Ekspor CSV / Excel</span>
                    </button>

                    {/* Print / PDF Financial Report */}
                    <button
                      type="button"
                      onClick={handlePrintFinancialReport}
                      className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                      title="Cetak laporan resmi sesuai filter periode untuk owner"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Cetak PDF Laporan</span>
                    </button>
                  </div>
                </div>

                {/* Period Presets & Custom Date Range Filter */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`flex flex-wrap items-center gap-1 rounded-xl p-1 border text-xs ${
                        isDark ? 'bg-neutral-800 border-neutral-700' : 'bg-neutral-100 border-neutral-300'
                      }`}
                    >
                      {[
                        { id: 'hari_ini', label: 'Hari Ini' },
                        { id: 'harian', label: '7 Hari' },
                        { id: 'mingguan', label: '4 Minggu' },
                        { id: 'bulanan', label: '6 Bulan' },
                        { id: 'semua', label: 'Semua' },
                        { id: 'custom', label: 'Pilih Tanggal' },
                      ].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectReportPeriod(p.id as ReportPeriod)}
                          className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                            chartPeriod === p.id
                              ? 'bg-amber-500 text-neutral-950 shadow-xs'
                              : isDark
                              ? 'text-neutral-400 hover:text-amber-400'
                              : 'text-neutral-600 hover:text-amber-800'
                          }`}
                        >
                          {p.id === 'custom' && <Calendar className="w-3.5 h-3.5" />}
                          <span>{p.label}</span>
                        </button>
                      ))}
                    </div>

                    <div
                      className={`text-[11px] font-medium px-3 py-1.5 rounded-xl border flex items-center gap-2 ${
                        isDark
                          ? 'bg-neutral-950/70 border-neutral-800 text-neutral-300'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-700'
                      }`}
                    >
                      {isLoadingReportOrders ? (
                        <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin shrink-0" />
                      ) : (
                        <Calendar className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      )}
                      <span>
                        Periode: <strong className={isDark ? 'text-amber-400' : 'text-amber-800'}>{activeReportDateRange.label}</strong>
                        {' · '}
                        <span>{isLoadingReportOrders ? 'Memuat...' : `${reportStats.lunasCount} Transaksi`}</span>
                      </span>
                    </div>
                  </div>

                  {/* Custom Date Range Picker Row */}
                  {chartPeriod === 'custom' && (
                    <div
                      className={`p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-end gap-3 ${
                        isDark
                          ? 'bg-neutral-950/70 border-amber-500/30'
                          : 'bg-amber-50/60 border-amber-300'
                      }`}
                    >
                      <div className="flex-1 min-w-[140px] space-y-1">
                        <label
                          htmlFor="report-start-date"
                          className={`block text-[11px] font-bold uppercase tracking-wider ${
                            isDark ? 'text-neutral-400' : 'text-neutral-700'
                          }`}
                        >
                          Dari Tanggal
                        </label>
                        <input
                          id="report-start-date"
                          type="date"
                          value={customStartDate}
                          max={customEndDate || toLocalDateInput(new Date())}
                          onChange={(e) => {
                            if (e.target.value) setCustomStartDate(e.target.value);
                          }}
                          className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                            isDark
                              ? 'bg-neutral-900 border-neutral-700 text-neutral-100 [color-scheme:dark]'
                              : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        />
                      </div>

                      <div className="flex-1 min-w-[140px] space-y-1">
                        <label
                          htmlFor="report-end-date"
                          className={`block text-[11px] font-bold uppercase tracking-wider ${
                            isDark ? 'text-neutral-400' : 'text-neutral-700'
                          }`}
                        >
                          Sampai Tanggal
                        </label>
                        <input
                          id="report-end-date"
                          type="date"
                          value={customEndDate}
                          min={customStartDate || undefined}
                          max={toLocalDateInput(new Date())}
                          onChange={(e) => {
                            if (e.target.value) setCustomEndDate(e.target.value);
                          }}
                          className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                            isDark
                              ? 'bg-neutral-900 border-neutral-700 text-neutral-100 [color-scheme:dark]'
                              : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const today = toLocalDateInput(new Date());
                            setCustomStartDate(today);
                            setCustomEndDate(today);
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            isDark
                              ? 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200'
                              : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-800'
                          }`}
                        >
                          Hari Ini
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectReportPeriod('harian')}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            isDark
                              ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-400'
                              : 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-900'
                          }`}
                        >
                          Reset 7 Hari
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Visual Interactive Bar Chart */}
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className={`font-bold flex items-center gap-1.5 ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                    <BarChart3 className="w-4 h-4" />
                    <span>
                      Grafik Performa Penjualan (
                      {chartPeriod === 'hari_ini'
                        ? 'Per Jam Hari Ini'
                        : chartPeriod === 'harian'
                        ? '7 Hari Terakhir'
                        : chartPeriod === 'mingguan'
                        ? '4 Minggu Terakhir'
                        : chartPeriod === 'bulanan'
                        ? '6 Bulan Terakhir'
                        : chartPeriod === 'semua'
                        ? 'Semua Bulan'
                        : activeReportDateRange.shortLabel}
                      )
                    </span>
                  </span>
                  <span className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Puncak Tertinggi: <strong>{formatRupiah(maxChartRevenue)}</strong>
                  </span>
                </div>

                <div
                  className={`p-4 rounded-2xl border h-60 pt-10 pb-3 overflow-x-auto no-scrollbar ${
                    isDark ? 'bg-neutral-950/60 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                  }`}
                >
                  <div
                    className={`flex items-end gap-2 sm:gap-4 h-full ${
                      chartData.length > 10 ? 'min-w-max' : 'w-full'
                    }`}
                  >
                    {chartData.map((col, idx) => {
                      const heightPercent =
                        col.revenue > 0
                          ? Math.max(14, Math.round((col.revenue / maxChartRevenue) * 100))
                          : 4;
                      return (
                        <div
                          key={`${col.label}-${idx}`}
                          className={`${
                            chartData.length > 10 ? 'w-11 shrink-0' : 'flex-1 min-w-0'
                          } flex flex-col items-center h-full justify-end group relative`}
                        >
                          {/* Hover Tooltip */}
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-10 z-20 pointer-events-none bg-neutral-900 border border-amber-500/50 text-white text-[10px] p-1.5 rounded-lg shadow-xl text-center whitespace-nowrap">
                            <p className="font-bold text-amber-400">{formatRupiah(col.revenue)}</p>
                            <p className="text-neutral-300">
                              {col.label} · {col.orderCount} Tiket
                            </p>
                          </div>

                          {/* Bar Track (flex-1 + h-full ensures percentage bar heights render properly) */}
                          <div
                            className={`flex-1 min-h-0 h-full w-full max-w-[48px] rounded-t-xl overflow-hidden flex items-end ${
                              isDark ? 'bg-neutral-800/70' : 'bg-neutral-200/70'
                            }`}
                          >
                            <motion.div
                              initial={{ height: 0 }}
                              animate={{ height: `${heightPercent}%` }}
                              transition={{ duration: 0.45, delay: Math.min(idx * 0.03, 0.3) }}
                              className={`w-full rounded-t-md cursor-pointer transition-colors ${
                                col.revenue > 0
                                  ? 'bg-amber-500 hover:bg-amber-400'
                                  : isDark
                                  ? 'bg-neutral-700/60'
                                  : 'bg-neutral-300/80'
                              }`}
                            />
                          </div>

                          {/* Label */}
                          <span
                            className={`text-[10px] font-bold mt-2 truncate w-full text-center ${
                              col.revenue > 0
                                ? isDark
                                  ? 'text-amber-400'
                                  : 'text-amber-800'
                                : isDark
                                ? 'text-neutral-400'
                                : 'text-neutral-600'
                            }`}
                          >
                            {col.dateStr}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Two Column Analytics: Top Selling & Payment Methods */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {/* 1. Top 5 Best Selling Menu Items */}
                <div
                  className={`p-4 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-neutral-800/40 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                  }`}
                >
                  <div className={`flex items-center justify-between pb-2 border-b ${
                    isDark ? 'border-neutral-700/50' : 'border-neutral-200'
                  }`}>
                    <span className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                      <Flame className="w-4 h-4 text-amber-500" />
                      <span>5 Menu Terlaris (Best Seller)</span>
                    </span>
                    <span className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>Berdasarkan kuantiti porsi</span>
                  </div>

                  <div className="space-y-2.5">
                    {topSellingMenus.length === 0 ? (
                      <p className="text-xs text-neutral-500 py-4 text-center">Belum ada data pesanan lunas.</p>
                    ) : (
                      topSellingMenus.map((m, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex justify-between items-center text-xs">
                            <span className={`font-bold flex items-center gap-1.5 ${isDark ? 'text-neutral-200' : 'text-neutral-900'}`}>
                              <span className={`w-4 h-4 rounded-full font-mono text-[10px] flex items-center justify-center font-bold ${
                                isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-900'
                              }`}>
                                {idx + 1}
                              </span>
                              <span>{m.name}</span>
                            </span>
                            <span className={`font-mono text-[11px] font-bold ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                              {m.quantity} Porsi ({formatRupiah(m.revenue)})
                            </span>
                          </div>
                          <div className={`w-full rounded-full h-1.5 overflow-hidden ${isDark ? 'bg-neutral-800' : 'bg-neutral-200'}`}>
                            <div
                              className="bg-amber-500 h-1.5 rounded-full"
                              style={{
                                width: `${Math.min(100, Math.round((m.quantity / (topSellingMenus[0]?.quantity || 1)) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* 2. Payment Method Distribution Breakdown */}
                <div
                  className={`p-4 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-neutral-800/40 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                  }`}
                >
                  <div className={`flex items-center justify-between pb-2 border-b ${
                    isDark ? 'border-neutral-700/50' : 'border-neutral-200'
                  }`}>
                    <span className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                      <CreditCard className="w-4 h-4 text-amber-500" />
                      <span>Distribusi Metode Pembayaran</span>
                    </span>
                    <span className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>QRIS Online vs Kasir Tunai</span>
                  </div>

                  <div className="space-y-3 pt-1">
                    {/* QRIS bar */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className={`font-bold flex items-center gap-1 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                          <span>QRIS Online (BCA/GoPay/OVO/ShopeePay)</span>
                        </span>
                        <span className={`font-mono font-bold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                          {formatRupiah(reportStats.omzetQris)} ({reportStats.totalOmzet > 0 ? Math.round((reportStats.omzetQris / reportStats.totalOmzet) * 100) : 0}%)
                        </span>
                      </div>
                      <div className={`w-full rounded-full h-2 overflow-hidden ${isDark ? 'bg-neutral-800' : 'bg-neutral-200'}`}>
                        <div
                          className="bg-emerald-500 h-2 rounded-full"
                          style={{
                            width: `${reportStats.totalOmzet > 0 ? Math.round((reportStats.omzetQris / reportStats.totalOmzet) * 100) : 50}%`,
                          }}
                        />
                      </div>
                    </div>

                    {/* Tunai Kasir bar */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className={`font-bold flex items-center gap-1 ${isDark ? 'text-blue-400' : 'text-blue-700'}`}>
                          <span>Bayar Langsung di Kasir (Tunai / EDC)</span>
                        </span>
                        <span className={`font-mono font-bold ${isDark ? 'text-blue-400' : 'text-blue-700'}`}>
                          {formatRupiah(reportStats.omzetTunai)} ({reportStats.totalOmzet > 0 ? Math.round((reportStats.omzetTunai / reportStats.totalOmzet) * 100) : 0}%)
                        </span>
                      </div>
                      <div className={`w-full rounded-full h-2 overflow-hidden ${isDark ? 'bg-neutral-800' : 'bg-neutral-200'}`}>
                        <div
                          className="bg-blue-500 h-2 rounded-full"
                          style={{
                            width: `${reportStats.totalOmzet > 0 ? Math.round((reportStats.omzetTunai / reportStats.totalOmzet) * 100) : 50}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className={`p-2.5 rounded-xl border text-[11px] leading-relaxed ${
                      isDark
                        ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}>
                      <strong>Insight Finansial:</strong> Pembayaran non-tunai (QRIS) mempercepat perputaran meja (*table turnover*) dan meminimalisir selisih uang kembalian pada kasir.
                    </div>
                  </div>
                </div>
              </div>

              {/* Transactions Audit Table */}
              <div className="pt-2 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-neutral-400' : 'text-neutral-700'}`}>
                    Rincian Audit Transaksi Lunas ({activeReportDateRange.shortLabel})
                  </h4>
                  <span className="text-xs text-neutral-500 font-mono">
                    Total: {filteredReportLunasOrders.length} Tiket
                  </span>
                </div>

                <div className={`overflow-x-auto rounded-2xl border ${isDark ? 'border-neutral-700/60' : 'border-neutral-200'}`}>
                  <table className="w-full text-left text-xs">
                    <thead
                      className={`uppercase text-[10px] font-bold ${
                        isDark ? 'bg-neutral-800/80 text-neutral-400' : 'bg-neutral-100 text-neutral-700'
                      }`}
                    >
                      <tr>
                        <th className="p-3">No. Tiket</th>
                        <th className="p-3">Meja & Tamu</th>
                        <th className="p-3">Email Pemesan</th>
                        <th className="p-3">Tanggal & Waktu</th>
                        <th className="p-3">Item Pesanan</th>
                        <th className="p-3">Metode Bayar</th>
                        <th className="p-3 text-right">Total Tagihan</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isDark ? 'divide-neutral-700/50' : 'divide-neutral-200'}`}>
                      {filteredReportLunasOrders.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-xs text-neutral-500">
                            Belum ada transaksi lunas pada rentang tanggal yang dipilih.
                          </td>
                        </tr>
                      ) : (
                        filteredReportLunasOrders.map((o) => (
                          <tr
                            key={o.id}
                            className={`transition-colors ${
                              isDark ? 'hover:bg-neutral-800/40' : 'hover:bg-neutral-50'
                            }`}
                          >
                            <td className={`p-3 font-mono font-bold ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>{o.orderNumber}</td>
                            <td className="p-3">
                              <strong className={`block ${isDark ? 'text-neutral-200' : 'text-neutral-900'}`}>{o.tableNumber}</strong>
                              <span className={`text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>{o.customerName}</span>
                            </td>
                            <td className={`p-3 font-mono text-[11px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              {o.customerEmail || <span className="text-neutral-500">-</span>}
                            </td>
                            <td className={`p-3 whitespace-nowrap ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              {new Date(o.timestamp).toLocaleDateString('id-ID', {
                                day: '2-digit',
                                month: 'short',
                              })}{' '}
                              ·{' '}
                              {new Date(o.timestamp).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              WIB
                            </td>
                            <td className={`p-3 ${isDark ? 'text-neutral-300' : 'text-neutral-800'}`}>
                              <div>
                                <span>
                                  {o.items.length} Menu ({o.items.map((i) => i.menu.name).slice(0, 2).join(', ')}
                                  {o.items.length > 2 ? '...' : ''})
                                </span>
                                {o.notes && (
                                  <span className={`block text-[10px] font-medium italic mt-0.5 ${isDark ? 'text-amber-400/90' : 'text-amber-700'}`}>
                                    "{o.notes}"
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded-md font-bold text-[10px] border ${
                                  o.paymentMethod?.toLowerCase().includes('qris')
                                    ? isDark
                                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                      : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : isDark
                                    ? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
                                    : 'bg-blue-100 text-blue-800 border-blue-300'
                                }`}
                              >
                                {o.paymentMethod}
                              </span>
                            </td>
                            <td className={`p-3 font-mono font-black text-right ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                              {formatRupiah(o.total)}
                            </td>
                            <td className="p-3 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-black border ${
                                isDark
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              }`}>
                                LUNAS ✓
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MANAJEMEN MENU & STOK (CRUD Lengkap: Tambah, Ubah, Hapus) */}
        {activeTab === 'menu' && (
          <div className="space-y-4">
            <div
              className={`border rounded-3xl p-5 shadow-sm space-y-4 ${
                isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
              }`}
            >
              <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b ${
                isDark ? 'border-neutral-700/50' : 'border-neutral-200'
              }`}>
                <div>
                  <h3 className={`text-base sm:text-lg font-black font-serif ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                    Katalog Menu & Manajemen Stok Restoran
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Tambah menu baru, ubah harga & foto, atur status stok habis, atau hapus menu.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-3 py-1 border text-xs font-bold rounded-xl ${
                    isDark
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                      : 'bg-amber-100 border-amber-300 text-amber-900'
                  }`}>
                    {soldOutItemIds.length} Menu Habis
                  </span>
                  {/* Button Tambah Menu Baru */}
                  <button
                    type="button"
                    onClick={handleOpenAddMenuModal}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 transition-colors duration-150 active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 stroke-[2.25]" />
                    <span>Tambah Menu Baru</span>
                  </button>
                </div>
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchMenuQuery}
                    onChange={(e) => setSearchMenuQuery(e.target.value)}
                    placeholder="Cari nama masakan / minuman..."
                    className={`w-full pl-9 pr-4 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                      isDark
                        ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                        : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                    }`}
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {[
                    { id: 'semua', label: 'Semua' },
                    { id: 'main_course', label: 'Main Course' },
                    { id: 'classic', label: 'The Classic' },
                    { id: 'beverages', label: 'Beverages' },
                    { id: 'snack', label: 'Snack' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setFilterMenuCategory(cat.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        filterMenuCategory === cat.id
                          ? 'bg-amber-500 text-neutral-950 border-amber-400 shadow-sm'
                          : isDark
                          ? 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-neutral-200'
                          : 'bg-neutral-100 border-neutral-300 text-neutral-700 hover:text-neutral-900 hover:bg-neutral-200/70'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Menu Cards Grid with Edit & Delete */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredMenuList.map((item) => {
                  const isSoldOut = soldOutItemIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                        isSoldOut
                          ? isDark
                            ? 'bg-neutral-900/60 border-rose-500/30 opacity-75'
                            : 'bg-rose-50/70 border-rose-300 opacity-85'
                          : isDark
                          ? 'bg-neutral-800/80 border-neutral-700/80 hover:border-amber-500/40'
                          : 'bg-white border-neutral-200 shadow-xs hover:border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <img
                          src={
                            item.image ||
                            'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80'
                          }
                          alt={item.name}
                          className={`w-14 h-14 rounded-xl object-cover shrink-0 border ${
                            isDark ? 'border-neutral-700' : 'border-neutral-200'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <strong className={`text-xs font-bold block truncate ${isDark ? 'text-neutral-200' : 'text-neutral-900'}`}>
                            {item.name}
                          </strong>
                          <span className={`text-xs font-mono font-bold block mt-0.5 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                            {formatRupiah(item.price)}
                          </span>
                          <span className={`text-[10px] block truncate mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                            {item.subCategory || item.category}
                          </span>
                          {item.options && item.options.length > 0 && (
                            <span className={`text-[10px] block truncate mt-0.5 font-semibold ${isDark ? 'text-amber-300/80' : 'text-amber-700'}`}>
                              Varian: {item.options.join(' / ')}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Card Actions: Toggle Stock, Edit, Delete */}
                      <div className={`flex items-center justify-between gap-2 pt-2 border-t ${
                        isDark ? 'border-neutral-700/50' : 'border-neutral-200'
                      }`}>
                        {/* Stock Toggle Button */}
                        <button
                          type="button"
                          onClick={() => handleToggleSoldOut(item.id)}
                          className={`px-2.5 py-1 rounded-xl text-[10px] font-black shrink-0 transition-all cursor-pointer shadow-xs ${
                            isSoldOut
                              ? 'bg-rose-500 text-white hover:bg-rose-400'
                              : isDark
                              ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40'
                              : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300'
                          }`}
                          title="Klik untuk ubah ketersediaan menu"
                        >
                          {isSoldOut ? 'HABIS ✕' : 'TERSEDIA ✓'}
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditMenuModal(item)}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              isDark
                                ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-400 border-neutral-700'
                                : 'bg-amber-100 hover:bg-amber-200 text-amber-800 border-amber-300'
                            }`}
                            title="Edit menu"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setMenuItemToDelete(item)}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              isDark
                                ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/30'
                                : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300'
                            }`}
                            title="Hapus menu"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PUSAT CETAK STAND 13 QR MEJA */}
        {activeTab === 'qrcodes' && (
          <div className="space-y-4">
            <TableQRManager />
          </div>
        )}

        {/* TAB 4: PANTAU ANTREAN & VOID TIKET */}
        {activeTab === 'antrean' && (
          <div className="space-y-4">
            <div
              className={`border rounded-3xl p-5 shadow-sm space-y-4 ${
                isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
              }`}
            >
              <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b ${
                isDark ? 'border-neutral-700/50' : 'border-neutral-200'
              }`}>
                <div>
                  <h3 className={`text-base sm:text-lg font-black font-serif ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                    Monitor Antrean & Pembatalan / Void Tiket
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    Super Admin dapat memantau status pesanan dan membatalkan/void tiket jika ada kendala di restoran.
                  </p>
                </div>
                <div className="relative min-w-[220px]">
                  <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchOrderQuery}
                    onChange={(e) => setSearchOrderQuery(e.target.value)}
                    placeholder="Cari meja / no. tiket..."
                    className={`w-full pl-8 pr-3 py-1.5 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                      isDark
                        ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-500'
                        : 'bg-neutral-100 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                    }`}
                  />
                </div>
              </div>

              {/* Orders List */}
              <div className="space-y-3">
                {filteredOrdersList.map((ord) => (
                  <div
                    key={ord.id}
                    className={`p-4 border rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-xs ${
                      isDark ? 'bg-neutral-800/70 border-neutral-700/80' : 'bg-neutral-50 border-neutral-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-mono font-bold text-xs shrink-0 ${
                        isDark
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                          : 'bg-amber-100 border-amber-300 text-amber-900'
                      }`}>
                        {ord.tableNumber.replace('Meja ', '')}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className={`text-sm font-bold ${isDark ? 'text-neutral-200' : 'text-neutral-900'}`}>{ord.tableNumber}</strong>
                          <span className={`text-xs font-mono font-bold ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>{ord.orderNumber}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              ord.status === 'lunas' || ord.status === 'siap'
                                ? isDark
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : ord.status === 'dimasak'
                                ? isDark
                                  ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                  : 'bg-amber-100 text-amber-900 border-amber-300'
                                : ord.status === 'batal'
                                ? isDark
                                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                                  : 'bg-rose-100 text-rose-800 border-rose-300'
                                : isDark
                                ? 'bg-neutral-700 text-neutral-300 border-neutral-600'
                                : 'bg-neutral-200 text-neutral-700 border-neutral-300'
                            }`}
                          >
                            Status: {ord.status.toUpperCase()}
                          </span>
                        </div>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          Pelanggan: <strong className={isDark ? 'text-neutral-200' : 'text-neutral-900'}>{ord.customerName}</strong>
                          {ord.customerEmail && <span> ({ord.customerEmail})</span>} · {ord.items.length} Menu · Total:{' '}
                          <strong className={`font-mono ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>{formatRupiah(ord.total)}</strong> ({ord.paymentMethod})
                        </p>
                        {ord.notes && (
                          <div className={`mt-1.5 px-2.5 py-1 border rounded-lg text-xs flex items-center gap-1.5 ${
                            isDark
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}>
                            <MessageSquareQuote className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <span>
                              Catatan Khusus: <strong className="font-semibold italic">"{ord.notes}"</strong>
                            </span>
                          </div>
                        )}
                        {ord.tableTransferHistory && ord.tableTransferHistory.length > 0 && (
                          <div className={`mt-1 text-[11px] font-medium ${isDark ? 'text-amber-400/90' : 'text-amber-800'}`}>
                            Riwayat Pindah Meja: {ord.tableTransferHistory.map((h) => `${h.fromTable} ➔ ${h.toTable} (${h.time})`).join(', ')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end md:self-auto">
                      <button
                        type="button"
                        onClick={() => setOrderToVoid({ id: ord.id, orderNumber: ord.orderNumber })}
                        className={`px-3 py-1.5 border rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 ${
                          isDark
                            ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 hover:text-white border-rose-500/40'
                            : 'bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border-rose-300'
                        }`}
                        title="Hapus atau Void pesanan dari database"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus / Void Tiket</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: PENGATURAN KREDENSIAL, QRIS RESTO & INTEGRASI */}
        {activeTab === 'pengaturan' && (
          <div className="max-w-3xl mx-auto space-y-4">
            <div
              className={`border rounded-3xl p-4 sm:p-6 shadow-sm space-y-3.5 ${
                isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200'
              }`}
            >
              <div className={`flex flex-wrap items-center justify-between gap-3 pb-3 border-b ${isDark ? 'border-neutral-700/50' : 'border-neutral-200'}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center shrink-0">
                    <Settings className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className={`text-sm sm:text-base font-black font-serif ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                      Pengaturan Toko, QRIS &amp; Kredensial Staf
                    </h3>
                    <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                      Klik bagian di bawah untuk membuka atau menutup pengaturan yang diperlukan.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={toggleAllSettingsSections}
                  className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                    isDark
                      ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border-neutral-700'
                      : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border-neutral-300'
                  }`}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      areAllSettingsExpanded ? 'rotate-180' : ''
                    }`}
                  />
                  <span>{areAllSettingsExpanded ? 'Tutup Semua' : 'Buka Semua'}</span>
                </button>
              </div>

              {/* 1. QRIS Upload Section (Collapsible) */}
              <div
                className={`border rounded-2xl overflow-hidden transition-colors ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700' : 'bg-neutral-50 border-neutral-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSettingsSection('qris')}
                  aria-expanded={expandedSettingsSections.qris}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-amber-500/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-400' : 'bg-amber-100 border-amber-300 text-amber-800'
                    }`}>
                      <QrCode className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className={`font-bold text-xs uppercase tracking-wider truncate ${
                        isDark ? 'text-neutral-100' : 'text-neutral-900'
                      }`}>
                        Gambar Barcode QRIS Resto
                      </div>
                      <p className={`text-[11px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Upload foto QRIS asli toko atau unduh QRIS statis PNG
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                      customQrisImage
                        ? isDark
                          ? 'text-emerald-400 bg-emerald-500/20 border-emerald-500/30'
                          : 'text-emerald-800 bg-emerald-100 border-emerald-300'
                        : isDark
                        ? 'text-neutral-300 bg-neutral-700/60 border-neutral-600'
                        : 'text-neutral-700 bg-neutral-200/70 border-neutral-300'
                    }`}>
                      {customQrisImage ? 'QRIS Asli Aktif ✓' : 'QRIS Bawaan'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        expandedSettingsSections.qris ? 'rotate-180 text-amber-500' : 'text-neutral-400'
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {expandedSettingsSections.qris && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className={`px-4 pb-4 pt-3 border-t space-y-3 ${isDark ? 'border-neutral-700/60' : 'border-neutral-200'}`}>
                        <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                          Unggah barcode QRIS asli restoran Anda (BCA, Mandiri, GoPay, OVO, DANA, ShopeePay, dll). Tamu akan melihat barcode ini di modal checkout saat memilih bayar QRIS.
                        </p>

                        <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                          <div
                            ref={adminQrisWrapperRef}
                            className="w-36 h-36 rounded-2xl border-2 border-dashed border-amber-500/50 p-2 flex items-center justify-center shrink-0 overflow-hidden shadow-inner bg-white"
                          >
                            {customQrisImage ? (
                              <img src={customQrisImage} alt="QRIS Resto" className="w-full h-full object-contain rounded-xl" />
                            ) : (
                              <QRCodeSVG
                                value={RESTO_INFO.staticQrisPayload}
                                size={120}
                                level="M"
                                includeMargin={false}
                                bgColor="#ffffff"
                                fgColor="#000000"
                              />
                            )}
                          </div>

                          <div className="space-y-2 text-xs flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold rounded-xl cursor-pointer transition-colors shadow-sm">
                                <Upload className="w-4 h-4" />
                                <span>{customQrisImage ? 'Ganti Foto QRIS Asli' : 'Upload Foto QRIS Asli Toko'}</span>
                                <input type="file" accept="image/*" onChange={handleUploadQris} className="hidden" />
                              </label>

                              <button
                                type="button"
                                disabled={isDownloadingAdminQris}
                                onClick={handleDownloadAdminQris}
                                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold border text-xs transition-colors cursor-pointer ${
                                  isDark
                                    ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-300 border-amber-500/40'
                                    : 'bg-white hover:bg-amber-50 text-amber-800 border-amber-400'
                                }`}
                              >
                                <Download className="w-4 h-4" />
                                <span>{isDownloadingAdminQris ? 'Menyiapkan PNG...' : 'Unduh QRIS Statis (PNG)'}</span>
                              </button>
                            </div>

                            {customQrisImage && (
                              <button
                                type="button"
                                onClick={handleResetQris}
                                className={`block px-3 py-1.5 rounded-xl font-semibold border text-[11px] cursor-pointer ${
                                  isDark
                                    ? 'bg-neutral-800 hover:bg-neutral-700 text-rose-400 border-neutral-700'
                                    : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300'
                                }`}
                              >
                                Reset ke QRIS Bawaan Resto
                              </button>
                            )}
                            <p className={`text-[10px] leading-tight ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Format: PNG / JPG / JPEG (Maks. 5MB). Otomatis disinkronkan ke seluruh tablet dan smartphone pelanggan.
                            </p>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 2. Google Apps Script Free E-Receipt Integration (Collapsible) */}
              <div
                className={`border rounded-2xl overflow-hidden transition-colors ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700' : 'bg-neutral-50 border-neutral-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSettingsSection('email')}
                  aria-expanded={expandedSettingsSections.email}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-amber-500/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-400' : 'bg-amber-100 border-amber-300 text-amber-800'
                    }`}>
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className={`font-bold text-xs uppercase tracking-wider truncate ${
                        isDark ? 'text-neutral-100' : 'text-neutral-900'
                      }`}>
                        Struk Email (SMTP Domain / Brevo VPS)
                      </div>
                      <p className={`text-[11px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Kirim e-receipt otomatis via endpoint SMTP / Brevo di VPS
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        isValidEmailEndpointUrl(receiptScriptUrl)
                          ? isDark
                            ? 'text-emerald-400 bg-emerald-500/20 border-emerald-500/30'
                            : 'text-emerald-800 bg-emerald-100 border-emerald-300'
                          : isDark
                          ? 'text-amber-400 bg-amber-500/15 border-amber-500/30'
                          : 'text-amber-900 bg-amber-100 border-amber-300'
                      }`}
                    >
                      {isValidEmailEndpointUrl(receiptScriptUrl)
                        ? 'Aktif (VPS)'
                        : 'Belum Diatur'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        expandedSettingsSections.email ? 'rotate-180 text-amber-500' : 'text-neutral-400'
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {expandedSettingsSections.email && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className={`px-4 pb-4 pt-3 border-t space-y-3 ${isDark ? 'border-neutral-700/60' : 'border-neutral-200'}`}>

                <p className={`text-xs leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Hubungkan ke endpoint <strong>SMTP Domain Sendiri</strong> atau <strong>Brevo</strong> (gratis 300 email/hari) yang berjalan di backend VPS Anda agar kredensial SMTP tetap aman di server.
                </p>

                <div className="space-y-2">
                  <label className={`text-[11px] font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-700'}`}>
                    URL Endpoint Email (SMTP / Brevo VPS):
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={receiptScriptUrl}
                      onChange={(e) => {
                        setReceiptScriptUrl(e.target.value);
                        setReceiptScriptSaved(false);
                      }}
                      placeholder="https://api.legendrestolounge.my.id/email/send-receipt"
                      className={`flex-1 px-3 py-2 border rounded-xl text-xs font-mono focus:outline-none focus:border-amber-500 ${
                        isDark
                          ? 'bg-neutral-900 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                          : 'bg-white border-neutral-300 text-neutral-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = receiptScriptUrl.trim();
                        if (clean && !isValidEmailEndpointUrl(clean)) {
                          setTestReceiptFeedback({
                            type: 'error',
                            text: 'Format URL harus berupa endpoint HTTPS backend VPS yang valid (mis. https://api.legendrestolounge.my.id/email/send-receipt).',
                          });
                          return;
                        }
                        saveReceiptScriptUrl(clean);
                        void saveIntegrationSettingsToCloud({ receiptScriptUrl: clean });
                        setReceiptScriptSaved(true);
                        setTestReceiptFeedback(null);
                        showNotification(
                          clean
                            ? 'Endpoint Email E-Receipt berhasil disimpan & disinkronkan!'
                            : 'Endpoint Email E-Receipt dikosongkan (kembali ke bawaan).'
                        );
                        setTimeout(() => setReceiptScriptSaved(false), 3000);
                      }}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-xs rounded-xl transition-colors cursor-pointer shrink-0"
                    >
                      {receiptScriptSaved ? 'Tersimpan ✓' : 'Simpan URL'}
                    </button>
                  </div>
                </div>

                {/* Test Send Email Box */}
                <div className={`pt-2 border-t space-y-2 ${isDark ? 'border-neutral-700/40' : 'border-neutral-200'}`}>
                  <label className={`text-[11px] font-semibold block ${isDark ? 'text-neutral-400' : 'text-neutral-700'}`}>
                    Uji Kirim Struk Percobaan:
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={testReceiptEmail}
                      onChange={(e) => setTestReceiptEmail(e.target.value)}
                      placeholder="Masukkan email tujuan tes (misal: nama@gmail.com)"
                      className={`flex-1 px-3 py-2 border rounded-xl text-xs font-mono focus:outline-none focus:border-amber-500 ${
                        isDark
                          ? 'bg-neutral-900 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                          : 'bg-white border-neutral-300 text-neutral-900'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={isTestingReceiptEmail}
                      onClick={async () => {
                        setIsTestingReceiptEmail(true);
                        setTestReceiptFeedback(null);
                        const sampleOrder = {
                          orderNumber: '#LEGEND-TEST',
                          tableNumber: 'Meja 01',
                          customerName: 'Tamu Percobaan',
                          customerEmail: testReceiptEmail.trim(),
                          items: [
                            {
                              menu: { name: 'Sate Kambing Legend', price: 70000 },
                              quantity: 1,
                              selectedOption: 'Sedang',
                            },
                            {
                              menu: { name: 'Es Teh Manis Lounge', price: 15000 },
                              quantity: 2,
                            },
                          ],
                          total: 100000,
                          time: '19:30 WIB',
                          paymentMethod: 'QRIS Online',
                          notes: 'Tes pengiriman struk via SMTP / Brevo VPS',
                        };
                        const res = await sendReceiptViaAppsScript(sampleOrder, receiptScriptUrl);
                        void recordReceiptUsageEvent(res.ok ? 'email_sent' : 'email_failed');
                        setIsTestingReceiptEmail(false);
                        setTestReceiptFeedback({
                          type: res.ok ? 'success' : 'error',
                          text: res.message,
                        });
                      }}
                      className={`px-4 py-2 border font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0 ${
                        isDark
                          ? 'bg-neutral-900 hover:bg-neutral-700 text-amber-400 border-amber-500/40'
                          : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-400'
                      }`}
                    >
                      {isTestingReceiptEmail ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Mengirim...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Kirim Email Tes</span>
                        </>
                      )}
                    </button>
                  </div>

                  {testReceiptFeedback && (
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                        testReceiptFeedback.type === 'success'
                          ? isDark
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : isDark
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                          : 'bg-rose-50 border-rose-300 text-rose-700'
                      }`}
                    >
                      {testReceiptFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{testReceiptFeedback.text}</span>
                    </div>
                  )}
                </div>

                {/* Toggle Guide: SMTP / Brevo VPS or Google Apps Script */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowScriptGuide((prev) => !prev)}
                    className={`text-[11px] font-bold hover:underline flex items-center gap-1 cursor-pointer ${
                      isDark ? 'text-amber-400' : 'text-amber-700'
                    }`}
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>
                      {showScriptGuide
                        ? 'Sembunyikan Panduan & Kode Server Email (SMTP / Brevo)'
                        : 'Lihat Panduan & Salin Kode Server SMTP / Brevo (VPS)'}
                    </span>
                  </button>

                  {showScriptGuide && (
                    <div
                      className={`mt-2.5 p-3.5 rounded-xl border space-y-2.5 text-[11px] ${
                        isDark
                          ? 'bg-neutral-950/80 border-neutral-800 text-neutral-300'
                          : 'bg-white border-neutral-300 text-neutral-700'
                      }`}
                    >
                      <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                        <li>
                          Siapkan kredensial <strong>SMTP domain sendiri</strong> atau akun <strong>Brevo</strong> gratis (<code>smtp-relay.brevo.com</code>, port <code>587</code>, kuota 300 email/hari gratis).
                        </li>
                        <li>
                          Jalankan endpoint Node.js di bawah pada <strong>VPS Anda</strong> dan simpan <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> di file <code>.env</code> server (jangan disimpan di frontend).
                        </li>
                        <li>
                          Pasang HTTPS (Caddy / Cloudflare / Let&apos;s Encrypt) untuk subdomain API, lalu tempel URL <code>https://api.legendrestolounge.my.id/email/send-receipt</code> pada kolom di atas dan klik <strong>Simpan URL</strong>.
                        </li>
                      </ol>

                      <div className="flex items-center justify-between pt-1">
                        <span className="font-mono text-[10px] text-neutral-500">
                          server.js (Node.js)
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const snippet = VPS_SMTP_BREVO_HANDLER_CODE;
                            try {
                              if (navigator.clipboard?.writeText) {
                                await navigator.clipboard.writeText(snippet);
                              } else {
                                throw new Error('Clipboard API unavailable');
                              }
                            } catch {
                              const textarea = document.createElement('textarea');
                              textarea.value = snippet;
                              textarea.style.position = 'fixed';
                              textarea.style.opacity = '0';
                              document.body.appendChild(textarea);
                              textarea.select();
                              document.execCommand('copy');
                              document.body.removeChild(textarea);
                            }
                            setCopiedScriptCode(true);
                            setTimeout(() => setCopiedScriptCode(false), 2500);
                          }}
                          className={`px-2.5 py-1 border rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                            isDark
                              ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border-amber-500/30'
                              : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300'
                          }`}
                        >
                          {copiedScriptCode ? (
                            <Check className={`w-3 h-3 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`} />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedScriptCode ? 'Kode Tersalin!' : 'Salin Kode'}</span>
                        </button>
                      </div>

                      <pre className={`p-2.5 rounded-lg border text-[10px] font-mono overflow-x-auto leading-relaxed ${
                        isDark
                          ? 'bg-neutral-900 border-neutral-800 text-amber-200/90'
                          : 'bg-neutral-100 border-neutral-300 text-neutral-800'
                      }`}>
                        {VPS_SMTP_BREVO_HANDLER_CODE}
                      </pre>
                    </div>
                  )}
                </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 2b. Keamanan Akses QR Meja (1 Perangkat) & Geofencing Lokasi Resto (Collapsible) */}
              <div
                className={`border rounded-2xl overflow-hidden transition-colors ${
                  isDark ? 'bg-neutral-800/60 border-neutral-700' : 'bg-neutral-50 border-neutral-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSettingsSection('security')}
                  aria-expanded={expandedSettingsSections.security}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-amber-500/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-400' : 'bg-amber-100 border-amber-300 text-amber-800'
                    }`}>
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className={`font-bold text-xs uppercase tracking-wider truncate ${
                        isDark ? 'text-neutral-100' : 'text-neutral-900'
                      }`}>
                        Keamanan Akses QR (1 Perangkat &amp; Lokasi Resto)
                      </div>
                      <p className={`text-[11px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Kunci 1 HP per QR meja &amp; batasi akses hanya saat pengunjung berada di resto
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        accessSecurityForm.singleDeviceLockEnabled || accessSecurityForm.geofenceEnabled
                          ? isDark
                            ? 'text-emerald-400 bg-emerald-500/20 border-emerald-500/30'
                            : 'text-emerald-800 bg-emerald-100 border-emerald-300'
                          : isDark
                          ? 'text-neutral-300 bg-neutral-700/60 border-neutral-600'
                          : 'text-neutral-700 bg-neutral-200/70 border-neutral-300'
                      }`}
                    >
                      {accessSecurityForm.singleDeviceLockEnabled && accessSecurityForm.geofenceEnabled
                        ? '1 HP + GPS Aktif'
                        : accessSecurityForm.singleDeviceLockEnabled
                        ? '1 HP Aktif'
                        : accessSecurityForm.geofenceEnabled
                        ? 'GPS Aktif'
                        : 'Nonaktif'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        expandedSettingsSections.security ? 'rotate-180 text-amber-500' : 'text-neutral-400'
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {expandedSettingsSections.security && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <form
                        onSubmit={handleSaveAccessSecurity}
                        className={`px-4 pb-4 pt-3 border-t space-y-4 ${
                          isDark ? 'border-neutral-700/60' : 'border-neutral-200'
                        }`}
                      >
                        {/* Toggle 1: Single Device Lock */}
                        <div
                          className={`p-3.5 rounded-xl border space-y-3 ${
                            isDark ? 'bg-neutral-900/70 border-neutral-700/70' : 'bg-white border-neutral-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 font-bold text-xs">
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span>Kunci 1 Perangkat per QR Meja</span>
                              </div>
                              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                Setelah 1 HP memindai QR meja, perangkat lain yang memindai QR meja sama akan diblokir otomatis sampai pesanan lunas/dibatalkan, sesi kedaluwarsa, atau kasir klik Buka Kunci.
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={accessSecurityForm.singleDeviceLockEnabled}
                              onClick={() =>
                                setAccessSecurityForm((prev) => ({
                                  ...prev,
                                  singleDeviceLockEnabled: !prev.singleDeviceLockEnabled,
                                }))
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                                accessSecurityForm.singleDeviceLockEnabled
                                  ? 'bg-amber-500'
                                  : isDark
                                  ? 'bg-neutral-700'
                                  : 'bg-neutral-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                                  accessSecurityForm.singleDeviceLockEnabled
                                    ? 'translate-x-5'
                                    : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dashed border-neutral-700/30">
                            <label className={`text-[11px] font-semibold ${isDark ? 'text-neutral-400' : 'text-neutral-700'}`}>
                              Batas otomatis lepas kunci meja:
                            </label>
                            <select
                              value={accessSecurityForm.sessionTtlMinutes}
                              onChange={(e) =>
                                setAccessSecurityForm((prev) => ({
                                  ...prev,
                                  sessionTtlMinutes: Number(e.target.value) || 180,
                                }))
                              }
                              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                                isDark
                                  ? 'bg-neutral-800 border-neutral-700 text-neutral-100'
                                  : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                              }`}
                            >
                              <option value={60}>60 Menit (1 Jam)</option>
                              <option value={120}>120 Menit (2 Jam)</option>
                              <option value={180}>180 Menit (3 Jam · Disarankan)</option>
                              <option value={360}>360 Menit (6 Jam)</option>
                            </select>
                          </div>

                          {/* Live locked tables list for instant Admin unlock */}
                          {(() => {
                            const activeLockedTables = Object.values(tableSessions)
                              .filter((s) => s.active && s.expiresAtMs > Date.now())
                              .sort((a, b) => a.tableNumber.localeCompare(b.tableNumber));
                            if (activeLockedTables.length === 0) {
                              return (
                                <p className={`text-[10px] ${isDark ? 'text-neutral-500' : 'text-neutral-500'}`}>
                                  Belum ada meja yang sedang terkunci saat ini. Kasir juga dapat membuka kunci langsung dari tab Denah Meja.
                                </p>
                              );
                            }
                            return (
                              <div className="space-y-1.5 pt-1">
                                <span className={`text-[10px] font-bold uppercase tracking-wider block ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                                  Meja Terkunci Saat Ini ({activeLockedTables.length}):
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {activeLockedTables.map((sess) => (
                                    <button
                                      key={sess.tableNumber}
                                      type="button"
                                      disabled={unlockingTableName === sess.tableNumber}
                                      onClick={() => void handleAdminUnlockTable(sess.tableNumber)}
                                      className={`px-2.5 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-60 ${
                                        isDark
                                          ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                                          : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                                      }`}
                                      title="Klik untuk membuka kunci meja ini"
                                    >
                                      <Unlock className="w-3 h-3" />
                                      <span>
                                        {sess.tableNumber} ·{' '}
                                        {unlockingTableName === sess.tableNumber ? 'Membuka...' : 'Buka'}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Toggle 2: Restaurant GPS Geofencing */}
                        <div
                          className={`p-3.5 rounded-xl border space-y-3 ${
                            isDark ? 'bg-neutral-900/70 border-neutral-700/70' : 'bg-white border-neutral-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 font-bold text-xs">
                                <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span>Kunci Lokasi Restoran (Geofencing GPS)</span>
                              </div>
                              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                Hanya pengunjung yang berada di sekitar koordinat GPS Legend Resto yang dapat membuka menu &amp; memesan. Halaman Kasir/Admin (<code>?mode=kasir</code>) tetap bisa dibuka dari mana saja.
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={accessSecurityForm.geofenceEnabled}
                              onClick={() =>
                                setAccessSecurityForm((prev) => ({
                                  ...prev,
                                  geofenceEnabled: !prev.geofenceEnabled,
                                }))
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                                accessSecurityForm.geofenceEnabled
                                  ? 'bg-amber-500'
                                  : isDark
                                  ? 'bg-neutral-700'
                                  : 'bg-neutral-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                                  accessSecurityForm.geofenceEnabled
                                    ? 'translate-x-5'
                                    : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isCapturingGps}
                              onClick={handleCaptureRestoGps}
                              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 ${
                                isDark
                                  ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                                  : 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-900'
                              }`}
                            >
                              {isCapturingGps ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <MapPin className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isCapturingGps
                                  ? 'Mengambil GPS...'
                                  : 'Ambil Lokasi GPS Saya Sekarang'}
                              </span>
                            </button>
                            <span className={`text-[10px] ${isDark ? 'text-neutral-500' : 'text-neutral-500'}`}>
                              atau tempel koordinat dari Google Maps
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className={`text-[10px] font-semibold block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                Latitude Resto
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={geofenceLatInput}
                                onChange={(e) => setGeofenceLatInput(e.target.value)}
                                placeholder="-6.178300"
                                className={`w-full px-3 py-2 border rounded-xl text-xs font-mono focus:outline-none focus:border-amber-500 ${
                                  isDark
                                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                                    : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                                }`}
                              />
                            </div>
                            <div>
                              <label className={`text-[10px] font-semibold block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                Longitude Resto
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={geofenceLngInput}
                                onChange={(e) => setGeofenceLngInput(e.target.value)}
                                placeholder="106.631900"
                                className={`w-full px-3 py-2 border rounded-xl text-xs font-mono focus:outline-none focus:border-amber-500 ${
                                  isDark
                                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder:text-neutral-600'
                                    : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                                }`}
                              />
                            </div>
                            <div>
                              <label className={`text-[10px] font-semibold block mb-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                                Radius Area Resto
                              </label>
                              <select
                                value={accessSecurityForm.geofenceRadiusMeters}
                                onChange={(e) =>
                                  setAccessSecurityForm((prev) => ({
                                    ...prev,
                                    geofenceRadiusMeters: Number(e.target.value) || 150,
                                  }))
                                }
                                className={`w-full px-3 py-2 border rounded-xl text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                                  isDark
                                    ? 'bg-neutral-800 border-neutral-700 text-neutral-100'
                                    : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                                }`}
                              >
                                <option value={50}>50 meter (Sangat Ketat)</option>
                                <option value={100}>100 meter</option>
                                <option value={150}>150 meter (Disarankan)</option>
                                <option value={250}>250 meter</option>
                                <option value={500}>500 meter</option>
                              </select>
                            </div>
                          </div>

                          <p className={`text-[10px] leading-relaxed ${isDark ? 'text-neutral-500' : 'text-neutral-500'}`}>
                            Tips: Radius <strong>100–150 m</strong> disarankan karena sinyal GPS di dalam ruangan resto bisa bergeser 20–50 meter.
                          </p>
                        </div>

                        {securityFeedback && (
                          <div
                            className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                              securityFeedback.type === 'success'
                                ? isDark
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : isDark
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                : 'bg-rose-50 border-rose-300 text-rose-700'
                            }`}
                          >
                            {securityFeedback.type === 'success' ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            )}
                            <span>{securityFeedback.text}</span>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={isSavingSecurity}
                          className="w-full sm:w-auto px-5 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-neutral-950 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                        >
                          {isSavingSecurity ? 'Menyimpan...' : 'Simpan Pengaturan Keamanan'}
                        </button>
                      </form>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 3. Authorized Staff Accounts Registry (Collapsible) */}
              <div
                className={`border rounded-2xl overflow-hidden transition-colors ${
                  isDark ? 'bg-neutral-800/60 border-amber-500/30' : 'bg-neutral-50 border-amber-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSettingsSection('staff')}
                  aria-expanded={expandedSettingsSections.staff}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-amber-500/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-400' : 'bg-amber-100 border-amber-300 text-amber-800'
                    }`}>
                      <Crown className="w-4 h-4 fill-amber-500 text-amber-500" />
                    </div>
                    <div className="min-w-0">
                      <div className={`font-bold text-xs uppercase tracking-wider truncate ${
                        isDark ? 'text-amber-400' : 'text-amber-800'
                      }`}>
                        Akun &amp; Akses Staf (Kasir / Manajer)
                      </div>
                      <p className={`text-[11px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                        Kelola login username/password kasir &amp; akses Gmail staf
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                      isDark
                        ? 'text-amber-300 bg-amber-500/15 border-amber-500/30'
                        : 'text-amber-900 bg-amber-100 border-amber-300'
                    }`}>
                      {BOOTSTRAP_SUPERADMIN_EMAILS.length + staffRoles.length} Akun
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        expandedSettingsSections.staff ? 'rotate-180 text-amber-500' : 'text-neutral-400'
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {expandedSettingsSections.staff && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className={`px-4 pb-4 pt-3 border-t space-y-3 ${isDark ? 'border-neutral-700/60' : 'border-amber-200'}`}>
                        <div className="flex justify-end">
                          <div className={`inline-flex rounded-xl p-0.5 border text-[11px] font-bold ${
                            isDark ? 'bg-neutral-900 border-neutral-700' : 'bg-white border-neutral-300'
                          }`}>
                            <button
                              type="button"
                              onClick={() => {
                                setStaffCreateMode('password');
                                setStaffCreateError(null);
                              }}
                              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                                staffCreateMode === 'password'
                                  ? 'bg-amber-500 text-neutral-950'
                                  : isDark
                                  ? 'text-neutral-400 hover:text-neutral-200'
                                  : 'text-neutral-600 hover:text-neutral-900'
                              }`}
                            >
                              Akun Biasa (Username &amp; Password)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setStaffCreateMode('google');
                                setStaffCreateError(null);
                              }}
                              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                                staffCreateMode === 'google'
                                  ? 'bg-amber-500 text-neutral-950'
                                  : isDark
                                  ? 'text-neutral-400 hover:text-neutral-200'
                                  : 'text-neutral-600 hover:text-neutral-900'
                              }`}
                            >
                              Hubungkan Gmail
                            </button>
                          </div>
                        </div>

                  <p className={`text-xs leading-relaxed ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                    {staffCreateMode === 'password'
                      ? 'Buat akun kasir langsung pakai username (misal: kasir1) dan password tanpa perlu menyiapkan email Gmail terpisah.'
                      : `Pemilik utama (${BOOTSTRAP_SUPERADMIN_EMAIL}) selalu aktif. Anda juga bisa mengizinkan email Gmail staf agar masuk lewat Login Google.`}
                  </p>

                  {staffCreateError && (
                    <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 text-xs space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{staffCreateError}</span>
                      </div>
                      {staffCreateNeedsProviderEnable && (
                        <div className="flex flex-wrap gap-2 pl-6">
                          <a
                            href={`https://console.firebase.google.com/project/${resolvedFirebaseConfig.projectId}/authentication/providers`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-[11px] transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Buka Firebase Console</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setStaffCreateMode('google');
                              setStaffCreateError(null);
                              setStaffCreateNeedsProviderEnable(false);
                              setNewStaffEmail('');
                              setNewStaffPassword('');
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-[11px] border transition-colors cursor-pointer ${
                              isDark
                                ? 'bg-neutral-900 hover:bg-neutral-800 text-neutral-100 border-neutral-700'
                                : 'bg-white hover:bg-neutral-100 text-neutral-900 border-neutral-300'
                            }`}
                          >
                            <span>Pakai Hubungkan Gmail (Langsung Aktif)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Add Staff Form */}
                  <form onSubmit={handleAddStaffRole} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1">
                    {staffCreateMode === 'password' ? (
                      <>
                        <div className="sm:col-span-3 relative">
                          <User className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                          <input
                            type="text"
                            required
                            value={newStaffEmail}
                            onChange={(e) => setNewStaffEmail(e.target.value)}
                            placeholder="Username (cth: kasir1)"
                            className={`w-full pl-8 pr-3 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                              isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                            }`}
                          />
                        </div>
                        <div className="sm:col-span-3 relative">
                          <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                          <input
                            type={showNewStaffPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={newStaffPassword}
                            onChange={(e) => setNewStaffPassword(e.target.value)}
                            placeholder="Password (min. 6)"
                            className={`w-full pl-8 pr-8 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                              isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewStaffPassword((prev) => !prev)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-200 cursor-pointer"
                            aria-label="Lihat atau sembunyikan password"
                          >
                            {showNewStaffPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <input
                          type="text"
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          placeholder="Nama staf (opsional)"
                          className={`sm:col-span-2 px-3 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                            isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        />
                        <select
                          value={newStaffRole}
                          onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                          className={`sm:col-span-2 px-2.5 py-2 border rounded-xl text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                            isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        >
                          <option value="cashier">Kasir POS</option>
                          <option value="superadmin">Super Admin</option>
                        </select>
                        <button
                          type="submit"
                          disabled={isSavingStaffRole}
                          className="sm:col-span-2 py-2 px-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isSavingStaffRole ? 'Membuat...' : 'Buat Akun'}
                        </button>
                      </>
                    ) : (
                      <>
                        <input
                          type="email"
                          required
                          value={newStaffEmail}
                          onChange={(e) => setNewStaffEmail(e.target.value)}
                          placeholder="Email Google staf (misal: kasir.legend@gmail.com)"
                          className={`sm:col-span-5 px-3 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                            isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        />
                        <input
                          type="text"
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          placeholder="Nama panggilan (opsional)"
                          className={`sm:col-span-3 px-3 py-2 border rounded-xl text-xs focus:outline-none focus:border-amber-500 ${
                            isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        />
                        <select
                          value={newStaffRole}
                          onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                          className={`sm:col-span-2 px-2.5 py-2 border rounded-xl text-xs font-semibold focus:outline-none focus:border-amber-500 ${
                            isDark ? 'bg-neutral-900 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                          }`}
                        >
                          <option value="cashier">Kasir POS</option>
                          <option value="superadmin">Super Admin</option>
                        </select>
                        <button
                          type="submit"
                          disabled={isSavingStaffRole}
                          className="sm:col-span-2 py-2 px-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isSavingStaffRole ? 'Menyimpan...' : 'Tambah Akses'}
                        </button>
                      </>
                    )}
                  </form>

                  {/* Registered Staff List */}
                  <div className="space-y-2 pt-2">
                    {BOOTSTRAP_SUPERADMIN_EMAILS.map((adminEmail, idx) => (
                      <div
                        key={adminEmail}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          isDark ? 'bg-neutral-900/80 border-amber-500/30' : 'bg-white border-amber-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`font-bold truncate ${isDark ? 'text-amber-300' : 'text-amber-900'}`}>
                            {adminEmail}
                          </p>
                          <p className={`text-[10px] ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                            {idx === 0
                              ? 'Owner Utama Restoran · Login Google'
                              : 'Admin / Developer Cadangan · Login Google'}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 ${
                          isDark
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-amber-100 text-amber-900 border-amber-300'
                        }`}>
                          {idx === 0 ? 'Super Admin Utama' : 'Super Admin'}
                        </span>
                      </div>
                    ))}

                    {staffRoles.map((entry) => (
                      <div
                        key={entry.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          isDark ? 'bg-neutral-900/70 border-neutral-700' : 'bg-white border-neutral-200'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className={`font-bold truncate ${isDark ? 'text-neutral-100' : 'text-neutral-900'}`}>
                              {entry.displayName || (entry.username ? `@${entry.username}` : entry.email)}
                            </p>
                          </div>
                          {entry.authType === 'password' ? (
                            <div className={`text-[10px] space-y-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>Username:</span>
                                <code className={`font-mono font-bold px-1.5 py-0.5 rounded border ${
                                  isDark
                                    ? 'bg-neutral-800 border-neutral-700 text-amber-300'
                                    : 'bg-neutral-100 border-neutral-300 text-amber-900'
                                }`}>
                                  {entry.username || entry.email}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const loginVal = entry.username || entry.email;
                                    navigator.clipboard?.writeText(loginVal);
                                    showNotification(`Username "${loginVal}" disalin!`);
                                  }}
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-bold cursor-pointer transition-colors ${
                                    isDark
                                      ? 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300'
                                      : 'bg-neutral-100 hover:bg-neutral-200 border-neutral-300 text-neutral-700'
                                  }`}
                                  title="Salin username login"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                  <span>Salin</span>
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>Password:</span>
                                <span className={`font-mono tracking-widest ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                                  ••••••••
                                </span>
                                <span className={`text-[9px] italic ${isDark ? 'text-neutral-500' : 'text-neutral-500'}`}>
                                  (Terenkripsi Firebase Auth — tidak dapat dilihat ulang; hapus &amp; buat baru jika lupa)
                                </span>
                              </div>
                            </div>
                          ) : (
                            <p className={`text-[10px] truncate ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                              Email: <span className="font-mono font-semibold">{entry.email}</span> · Login Google (tanpa password lokal)
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                              entry.role === 'superadmin'
                                ? isDark
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  : 'bg-amber-100 text-amber-900 border-amber-300'
                                : isDark
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            }`}
                          >
                            {entry.role === 'superadmin' ? 'Super Admin' : 'Kasir POS'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveStaffRole(entry)}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/30 cursor-pointer"
                            title="Cabut akses staf ini"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: TAMBAH / EDIT MENU */}
      <AnimatePresence>
        {isMenuModalOpen && (
          <div className={`fixed inset-0 z-50 backdrop-blur-sm flex items-center justify-center p-4 ${
            isDark ? 'bg-neutral-950/80' : 'bg-neutral-900/50'
          }`}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`border rounded-3xl p-5 sm:p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl ${
                isDark ? 'bg-neutral-900 border-amber-500/40 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-3 border-b ${
                isDark ? 'border-neutral-700/50' : 'border-neutral-200'
              }`}>
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-amber-500/20 text-amber-500">
                    <UtensilsCrossed className="w-4 h-4" />
                  </span>
                  <h3 className={`text-sm font-black uppercase tracking-wide ${isDark ? 'text-amber-400' : 'text-amber-800'}`}>
                    {editingMenuItem ? 'Edit Menu Resto' : 'Tambah Menu Baru'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMenuModalOpen(false)}
                  className={`p-1 rounded-lg cursor-pointer ${
                    isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveMenuSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Nama Masakan / Minuman</label>
                  <input
                    type="text"
                    required
                    value={menuFormData.name}
                    onChange={(e) => setMenuFormData({ ...menuFormData, name: e.target.value })}
                    placeholder="Contoh: Sate Maranggi Spesial"
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Kategori Utama</label>
                    <select
                      value={menuFormData.category}
                      onChange={(e) => setMenuFormData({ ...menuFormData, category: e.target.value as any })}
                      className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 ${
                        isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      <option value="main_course">Main Course</option>
                      <option value="classic">The Classic</option>
                      <option value="beverages">Beverages</option>
                      <option value="snack">Snack</option>
                      <option value="indomie">Indomie Corner</option>
                      <option value="sambal_side">Side & Sambal</option>
                      <option value="dessert">Toast & Dessert</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Harga (Rupiah)</label>
                    <input
                      type="number"
                      required
                      min={1000}
                      step={500}
                      value={menuFormData.price}
                      onChange={(e) => setMenuFormData({ ...menuFormData, price: Number(e.target.value) })}
                      className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 font-mono ${
                        isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Sub-Kategori / Tagline</label>
                  <input
                    type="text"
                    value={menuFormData.subCategory}
                    onChange={(e) => setMenuFormData({ ...menuFormData, subCategory: e.target.value })}
                    placeholder="Contoh: Olahan Daging Pilihan / Kopi & Teh"
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                    }`}
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Deskripsi Singkat</label>
                  <textarea
                    rows={2}
                    value={menuFormData.description}
                    onChange={(e) => setMenuFormData({ ...menuFormData, description: e.target.value })}
                    placeholder="Jelaskan cita rasa, bahan racikan, dan kelezatan hidangan..."
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 resize-none ${
                      isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                    }`}
                  />
                </div>

                {/* Foto / Gambar Menu (Upload + Preview + URL) */}
                <div className={`p-3 rounded-2xl border space-y-2.5 ${
                  isDark ? 'bg-neutral-950/60 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <label className="font-semibold flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
                      <span>Foto / Gambar Menu</span>
                    </label>
                    {menuFormData.image && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuImagePreviewError(false);
                          setMenuFormData({ ...menuFormData, image: '' });
                        }}
                        className="text-[11px] font-bold text-rose-500 hover:underline cursor-pointer"
                      >
                        Hapus Foto
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className={`w-20 h-20 rounded-xl border overflow-hidden shrink-0 flex items-center justify-center ${
                      isDark ? 'bg-neutral-900 border-neutral-700' : 'bg-white border-neutral-300'
                    }`}>
                      {menuFormData.image && !menuImagePreviewError ? (
                        <img
                          src={menuFormData.image}
                          alt="Preview menu"
                          onLoad={() => setMenuImagePreviewError(false)}
                          onError={() => setMenuImagePreviewError(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className={`w-6 h-6 ${isDark ? 'text-neutral-600' : 'text-neutral-400'}`} />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-2">
                      <label className={`w-full py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        isCompressingMenuImage
                          ? 'opacity-60 cursor-wait'
                          : isDark
                          ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                          : 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900'
                      }`}>
                        {isCompressingMenuImage ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Camera className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isCompressingMenuImage ? 'Mengompres foto...' : 'Upload Foto dari Galeri / HP'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={isCompressingMenuImage}
                          onChange={handleUploadMenuImage}
                          className="hidden"
                        />
                      </label>

                      {menuImagePreviewError && (
                        <p className="text-[10px] text-rose-500 font-semibold">
                          Link gambar gagal dimuat. Periksa URL atau upload foto langsung.
                        </p>
                      )}
                    </div>
                  </div>

                  {menuFormData.image.startsWith('data:image/') ? (
                    <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                      isDark ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    }`}>
                      <span className="font-semibold truncate">
                        ✓ Foto upload terkompresi (~{Math.max(1, Math.round((menuFormData.image.length * 0.75) / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuImagePreviewError(false);
                          setMenuFormData({ ...menuFormData, image: '' });
                        }}
                        className="text-[10px] font-bold underline shrink-0 cursor-pointer"
                      >
                        Ganti URL
                      </button>
                    </div>
                  ) : (
                    <div>
                      <input
                        type="url"
                        value={menuFormData.image}
                        onChange={(e) => {
                          setMenuImagePreviewError(false);
                          setMenuFormData({ ...menuFormData, image: e.target.value });
                        }}
                        placeholder="Atau tempel URL gambar (https://...)"
                        className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 ${
                          isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Opsi / Varian Menu */}
                <div className="space-y-1.5">
                  <label className="block font-semibold">
                    Pilihan Varian / Opsi Menu <span className={`font-normal ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>(Opsional, pisahkan dengan koma)</span>
                  </label>
                  <input
                    type="text"
                    value={menuFormData.optionsText}
                    onChange={(e) => setMenuFormData({ ...menuFormData, optionsText: e.target.value })}
                    placeholder="Contoh: Panas, Es  atau  Goreng, Rebus"
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-neutral-800 border-neutral-700 text-neutral-100' : 'bg-neutral-100 border-neutral-300 text-neutral-900'
                    }`}
                  />
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {[
                      { label: '+ Panas / Es', val: 'Panas, Es' },
                      { label: '+ Goreng / Rebus', val: 'Goreng, Rebus' },
                      { label: '+ Original / Pedas', val: 'Original, Pedas' },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setMenuFormData({ ...menuFormData, optionsText: preset.val })}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-300 border-neutral-700'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    {menuFormData.optionsText.trim() && (
                      <button
                        type="button"
                        onClick={() => setMenuFormData({ ...menuFormData, optionsText: '' })}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                          isDark
                            ? 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:text-rose-400'
                            : 'bg-neutral-100 text-neutral-600 border-neutral-300 hover:text-rose-600'
                        }`}
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                  {parseMenuOptions(menuFormData.optionsText).length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {parseMenuOptions(menuFormData.optionsText).map((opt) => (
                        <span
                          key={opt}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            isDark
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-amber-100 text-amber-900 border-amber-300'
                          }`}
                        >
                          {opt}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="popularCheckbox"
                    checked={menuFormData.isPopular}
                    onChange={(e) => setMenuFormData({ ...menuFormData, isPopular: e.target.checked })}
                    className={`rounded text-amber-500 focus:ring-amber-500 ${isDark ? 'border-neutral-700' : 'border-neutral-300'}`}
                  />
                  <label htmlFor="popularCheckbox" className={`font-semibold cursor-pointer ${isDark ? 'text-neutral-300' : 'text-neutral-800'}`}>
                    Tandai sebagai Menu Favorit / Rekomendasi Resto
                  </label>
                </div>

                <div className="flex gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsMenuModalOpen(false)}
                    className={`flex-1 py-2.5 font-bold rounded-xl cursor-pointer ${
                      isDark
                        ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
                        : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
                    }`}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black rounded-xl shadow-md cursor-pointer"
                  >
                    {editingMenuItem ? 'Simpan Perubahan' : 'Tambahkan Menu'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: KONFIRMASI HAPUS MENU */}
      <AnimatePresence>
        {menuItemToDelete && (
          <div className={`fixed inset-0 z-50 backdrop-blur-sm flex items-center justify-center p-4 ${
            isDark ? 'bg-neutral-950/80' : 'bg-neutral-900/50'
          }`}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`border rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-center ${
                isDark ? 'bg-neutral-900 border-rose-500/40 text-neutral-100' : 'bg-white border-rose-300 text-neutral-900'
              }`}
            >
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${
                isDark ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' : 'bg-rose-100 text-rose-600 border-rose-300'
              }`}>
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-neutral-900'}`}>Hapus Menu Ini?</h3>
                <p className={`text-xs mt-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  Menu <strong className={isDark ? 'text-amber-400' : 'text-amber-700'}>"{menuItemToDelete.name}"</strong> akan dihapus dari katalog restoran dan tidak akan terlihat lagi oleh pelanggan.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMenuItemToDelete(null)}
                  className={`flex-1 py-2.5 font-bold text-xs rounded-xl cursor-pointer ${
                    isDark
                      ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
                      : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
                  }`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteMenu}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer"
                >
                  Ya, Hapus Menu
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: KONFIRMASI HAPUS / VOID TIKET */}
      {orderToVoid && (
        <div className={`fixed inset-0 z-50 backdrop-blur-sm flex items-center justify-center p-4 ${
          isDark ? 'bg-neutral-950/80' : 'bg-neutral-900/50'
        }`}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`border rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-center ${
              isDark ? 'bg-neutral-900 border-rose-500/40 text-neutral-100' : 'bg-white border-rose-300 text-neutral-900'
            }`}
          >
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${
              isDark ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' : 'bg-rose-100 text-rose-600 border-rose-300'
            }`}>
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-neutral-900'}`}>Hapus / Void Tiket Pesanan?</h3>
              <p className={`text-xs mt-1 ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Tiket <strong className={isDark ? 'text-amber-400' : 'text-amber-700'}>{orderToVoid.orderNumber}</strong> akan dihapus permanen dari antrean dan database penjualan.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOrderToVoid(null)}
                className={`flex-1 py-2.5 font-bold text-xs rounded-xl cursor-pointer ${
                  isDark
                    ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
                    : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
                }`}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExecuteVoidOrder}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer"
              >
                Ya, Void Tiket
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};
