import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { StoreOrder } from '../data/orderStore';

export type FirebasePlanMode = 'spark' | 'blaze';

export interface UsageLimitsConfig {
  firebasePlanMode: FirebasePlanMode;
  monthlyBudgetIdr: number;
  dailyEmailLimit: number;
  stopEmailOnLimit: boolean;
  dailyWhatsappLimit: number;
  stopWhatsappOnLimit: boolean;
  waCostPerMessageIdr: number;
  dailyFirestoreWriteAlert: number;
  billingOwnerEmail: string;
}

export interface UsageMetricSnapshot {
  periodKey: string;
  periodType: 'daily' | 'monthly';
  emailSent: number;
  emailFailed: number;
  waSent: number;
  waPdfSent: number;
  waFailed: number;
}

export type ReceiptUsageEventType =
  | 'email_sent'
  | 'email_failed'
  | 'wa_text_sent'
  | 'wa_pdf_sent'
  | 'wa_failed';

const USAGE_LIMITS_STORAGE_KEY = 'legend_usage_limits_config';
const USAGE_LIMITS_PATH = 'integration_settings/usage_limits';
const USAGE_METRICS_COLLECTION = 'usage_metrics';

export const DEFAULT_USAGE_LIMITS: UsageLimitsConfig = {
  firebasePlanMode: 'blaze',
  monthlyBudgetIdr: 100000,
  dailyEmailLimit: 95,
  stopEmailOnLimit: true,
  dailyWhatsappLimit: 3000,
  stopWhatsappOnLimit: false,
  waCostPerMessageIdr: 250,
  dailyFirestoreWriteAlert: 18000,
  billingOwnerEmail: 'legendrestonmusiclounge@gmail.com',
};

export function getDailyPeriodKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `daily_${y}_${m}_${d}`;
}

export function getMonthlyPeriodKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `monthly_${y}_${m}`;
}

export function createEmptyMetric(
  periodKey: string,
  periodType: 'daily' | 'monthly'
): UsageMetricSnapshot {
  return {
    periodKey,
    periodType,
    emailSent: 0,
    emailFailed: 0,
    waSent: 0,
    waPdfSent: 0,
    waFailed: 0,
  };
}

function normalizeUsageLimits(raw?: Partial<UsageLimitsConfig> | null): UsageLimitsConfig {
  return {
    firebasePlanMode: raw?.firebasePlanMode === 'spark' ? 'spark' : 'blaze',
    monthlyBudgetIdr: Math.max(
      0,
      Math.min(500000000, Number(raw?.monthlyBudgetIdr ?? DEFAULT_USAGE_LIMITS.monthlyBudgetIdr) || 0)
    ),
    dailyEmailLimit: Math.max(
      1,
      Math.min(100000, Number(raw?.dailyEmailLimit ?? DEFAULT_USAGE_LIMITS.dailyEmailLimit) || 95)
    ),
    stopEmailOnLimit:
      typeof raw?.stopEmailOnLimit === 'boolean'
        ? raw.stopEmailOnLimit
        : DEFAULT_USAGE_LIMITS.stopEmailOnLimit,
    dailyWhatsappLimit: Math.max(
      1,
      Math.min(100000, Number(raw?.dailyWhatsappLimit ?? DEFAULT_USAGE_LIMITS.dailyWhatsappLimit) || 3000)
    ),
    stopWhatsappOnLimit:
      typeof raw?.stopWhatsappOnLimit === 'boolean'
        ? raw.stopWhatsappOnLimit
        : DEFAULT_USAGE_LIMITS.stopWhatsappOnLimit,
    waCostPerMessageIdr: Math.max(
      0,
      Math.min(50000, Number(raw?.waCostPerMessageIdr ?? DEFAULT_USAGE_LIMITS.waCostPerMessageIdr) || 0)
    ),
    dailyFirestoreWriteAlert: Math.max(
      100,
      Math.min(
        10000000,
        Number(raw?.dailyFirestoreWriteAlert ?? DEFAULT_USAGE_LIMITS.dailyFirestoreWriteAlert) || 18000
      )
    ),
    billingOwnerEmail:
      typeof raw?.billingOwnerEmail === 'string' && raw.billingOwnerEmail.trim().length > 0
        ? raw.billingOwnerEmail.trim().slice(0, 150)
        : DEFAULT_USAGE_LIMITS.billingOwnerEmail,
  };
}

function normalizeMetricDoc(
  periodKey: string,
  periodType: 'daily' | 'monthly',
  data?: Record<string, any> | null
): UsageMetricSnapshot {
  if (!data) return createEmptyMetric(periodKey, periodType);
  return {
    periodKey,
    periodType,
    emailSent: Math.max(0, Number(data.emailSent) || 0),
    emailFailed: Math.max(0, Number(data.emailFailed) || 0),
    waSent: Math.max(0, Number(data.waSent) || 0),
    waPdfSent: Math.max(0, Number(data.waPdfSent) || 0),
    waFailed: Math.max(0, Number(data.waFailed) || 0),
  };
}

export function getCachedUsageLimits(): UsageLimitsConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_USAGE_LIMITS };
  try {
    const raw = localStorage.getItem(USAGE_LIMITS_STORAGE_KEY);
    if (raw) {
      return normalizeUsageLimits(JSON.parse(raw));
    }
  } catch {
    // fallback
  }
  return { ...DEFAULT_USAGE_LIMITS };
}

export function saveCachedUsageLimits(limits: UsageLimitsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USAGE_LIMITS_STORAGE_KEY, JSON.stringify(normalizeUsageLimits(limits)));
  } catch {
    // ignore storage errors
  }
}

export function subscribeUsageLimits(
  callback: (limits: UsageLimitsConfig) => void
): () => void {
  if (!auth.currentUser) {
    callback(getCachedUsageLimits());
    return () => {};
  }

  return onSnapshot(
    doc(db, 'integration_settings', 'usage_limits'),
    (snap) => {
      if (!snap.exists()) {
        callback(getCachedUsageLimits());
        return;
      }
      const normalized = normalizeUsageLimits(snap.data() as Partial<UsageLimitsConfig>);
      saveCachedUsageLimits(normalized);
      callback(normalized);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, USAGE_LIMITS_PATH);
    }
  );
}

export async function saveUsageLimitsToCloud(
  limits: UsageLimitsConfig
): Promise<UsageLimitsConfig> {
  const user = auth.currentUser;
  const clean = normalizeUsageLimits(limits);
  saveCachedUsageLimits(clean);

  if (!user) return clean;

  const payload: Record<string, unknown> = {
    firebasePlanMode: clean.firebasePlanMode,
    monthlyBudgetIdr: clean.monthlyBudgetIdr,
    dailyEmailLimit: clean.dailyEmailLimit,
    stopEmailOnLimit: clean.stopEmailOnLimit,
    dailyWhatsappLimit: clean.dailyWhatsappLimit,
    stopWhatsappOnLimit: clean.stopWhatsappOnLimit,
    waCostPerMessageIdr: clean.waCostPerMessageIdr,
    dailyFirestoreWriteAlert: clean.dailyFirestoreWriteAlert,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid.slice(0, 128),
  };

  if (clean.billingOwnerEmail) {
    payload.billingOwnerEmail = clean.billingOwnerEmail.slice(0, 150);
  }

  try {
    await setDoc(doc(db, 'integration_settings', 'usage_limits'), payload);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, USAGE_LIMITS_PATH);
  }
}

export function subscribeCurrentUsageMetrics(
  callback: (metrics: {
    today: UsageMetricSnapshot;
    month: UsageMetricSnapshot;
  }) => void
): () => void {
  const todayKey = getDailyPeriodKey();
  const monthKey = getMonthlyPeriodKey();
  let todayMetric = createEmptyMetric(todayKey, 'daily');
  let monthMetric = createEmptyMetric(monthKey, 'monthly');

  if (!auth.currentUser) {
    callback({ today: todayMetric, month: monthMetric });
    return () => {};
  }

  const unsubToday = onSnapshot(
    doc(db, USAGE_METRICS_COLLECTION, todayKey),
    (snap) => {
      todayMetric = normalizeMetricDoc(todayKey, 'daily', snap.exists() ? snap.data() : null);
      callback({ today: todayMetric, month: monthMetric });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `${USAGE_METRICS_COLLECTION}/${todayKey}`);
    }
  );

  const unsubMonth = onSnapshot(
    doc(db, USAGE_METRICS_COLLECTION, monthKey),
    (snap) => {
      monthMetric = normalizeMetricDoc(monthKey, 'monthly', snap.exists() ? snap.data() : null);
      callback({ today: todayMetric, month: monthMetric });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `${USAGE_METRICS_COLLECTION}/${monthKey}`);
    }
  );

  return () => {
    unsubToday();
    unsubMonth();
  };
}

export async function fetchRecentDailyUsageMetrics(
  days = 7
): Promise<UsageMetricSnapshot[]> {
  if (!auth.currentUser) return [];

  const now = new Date();
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    keys.push(getDailyPeriodKey(d));
  }

  const snaps = await Promise.all(
    keys.map((key) =>
      getDoc(doc(db, USAGE_METRICS_COLLECTION, key)).catch(() => null)
    )
  );

  return keys.map((key, idx) => {
    const snap = snaps[idx];
    return normalizeMetricDoc(
      key,
      'daily',
      snap && snap.exists() ? snap.data() : null
    );
  });
}

async function incrementMetricDocument(
  periodKey: string,
  periodType: 'daily' | 'monthly',
  event: ReceiptUsageEventType,
  uid: string
): Promise<void> {
  const ref = doc(db, USAGE_METRICS_COLLECTION, periodKey);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const base = normalizeMetricDoc(
      periodKey,
      periodType,
      snap.exists() ? snap.data() : null
    );

    const next: UsageMetricSnapshot = {
      ...base,
      emailSent: base.emailSent + (event === 'email_sent' ? 1 : 0),
      emailFailed: base.emailFailed + (event === 'email_failed' ? 1 : 0),
      waSent: base.waSent + (event === 'wa_text_sent' || event === 'wa_pdf_sent' ? 1 : 0),
      waPdfSent: base.waPdfSent + (event === 'wa_pdf_sent' ? 1 : 0),
      waFailed: base.waFailed + (event === 'wa_failed' ? 1 : 0),
    };

    tx.set(ref, {
      periodKey,
      periodType,
      emailSent: next.emailSent,
      emailFailed: next.emailFailed,
      waSent: next.waSent,
      waPdfSent: next.waPdfSent,
      waFailed: next.waFailed,
      updatedAt: serverTimestamp(),
      updatedBy: uid.slice(0, 128),
    });
  });
}

export async function recordReceiptUsageEvent(
  event: ReceiptUsageEventType
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const now = new Date();
  const todayKey = getDailyPeriodKey(now);
  const monthKey = getMonthlyPeriodKey(now);

  try {
    await Promise.all([
      incrementMetricDocument(todayKey, 'daily', event, user.uid),
      incrementMetricDocument(monthKey, 'monthly', event, user.uid),
    ]);
  } catch (error) {
    console.warn('Gagal mencatat metrik penggunaan struk:', error);
  }
}

export function canSendEmailReceipt(
  limits: UsageLimitsConfig,
  todayMetric: UsageMetricSnapshot
): { allowed: boolean; reason?: string } {
  if (limits.stopEmailOnLimit && todayMetric.emailSent >= limits.dailyEmailLimit) {
    return {
      allowed: false,
      reason: `Batas maksimal Email harian (${limits.dailyEmailLimit} email/hari) sudah tercapai.`,
    };
  }
  return { allowed: true };
}

export function canSendWhatsappReceipt(
  limits: UsageLimitsConfig,
  todayMetric: UsageMetricSnapshot
): { allowed: boolean; reason?: string } {
  if (limits.stopWhatsappOnLimit && todayMetric.waSent >= limits.dailyWhatsappLimit) {
    return {
      allowed: false,
      reason: `Batas maksimal WhatsApp harian (${limits.dailyWhatsappLimit} pesan/hari) sudah tercapai.`,
    };
  }
  return { allowed: true };
}

export interface FirebaseQuotaReport {
  ordersToday: number;
  ordersMonth: number;
  estReadsToday: number;
  estWritesToday: number;
  estReadsMonth: number;
  estWritesMonth: number;
  sparkDailyReadLimit: number;
  sparkDailyWriteLimit: number;
  readQuotaPctToday: number;
  writeQuotaPctToday: number;
  estFirebaseCostMonthIdr: number;
  estFirebaseOverageDaysCount: number;
}

export function calculateFirebaseQuotaReport(
  orders: StoreOrder[],
  now = new Date(),
  usdToIdr = 16000
): FirebaseQuotaReport {
  const sparkDailyReadLimit = 50000;
  const sparkDailyWriteLimit = 20000;

  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();

  const ordersMonthList = orders.filter((o) => (Number(o.timestamp) || 0) >= monthStart);
  const ordersTodayList = ordersMonthList.filter((o) => (Number(o.timestamp) || 0) >= todayStart);

  // Per-order Firestore operation model with Optimization 1 & 2 active:
  // - Reads per customer order session: ~1-2 config/menu reads + ~2 live tracker reads = ~4 reads/order + ~300 daily staff overhead
  // - Writes per order lifecycle: 2 batch writes (public_ticket + order_contact) + ~3 status/paid/receipt updates = 5 writes/order
  const readsPerOrder = 4;
  const writesPerOrder = 5;
  const dailyBaselineReads = 300;

  const ordersToday = ordersTodayList.length;
  const ordersMonth = ordersMonthList.length;

  const estReadsToday = ordersToday * readsPerOrder + (ordersToday > 0 ? dailyBaselineReads : 50);
  const estWritesToday = ordersToday * writesPerOrder;

  // Group monthly orders by day to compute daily free-tier overage accurately (Firebase grants 50k reads & 20k writes free per day)
  const dailyBuckets = new Map<string, number>();
  for (const o of ordersMonthList) {
    const d = new Date(Number(o.timestamp) || now.getTime());
    const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    dailyBuckets.set(k, (dailyBuckets.get(k) || 0) + 1);
  }

  let estReadsMonth = 0;
  let estWritesMonth = 0;
  let billableReads = 0;
  let billableWrites = 0;
  let estFirebaseOverageDaysCount = 0;

  for (const dayOrders of dailyBuckets.values()) {
    const dReads = dayOrders * readsPerOrder + dailyBaselineReads;
    const dWrites = dayOrders * writesPerOrder;
    estReadsMonth += dReads;
    estWritesMonth += dWrites;
    const overR = Math.max(0, dReads - sparkDailyReadLimit);
    const overW = Math.max(0, dWrites - sparkDailyWriteLimit);
    if (overR > 0 || overW > 0) {
      estFirebaseOverageDaysCount += 1;
      billableReads += overR;
      billableWrites += overW;
    }
  }

  // Blaze pricing (asia-southeast / standard Firestore rates: ~$0.036/100k reads, ~$0.108/100k writes)
  const estCostUsd = (billableReads / 100000) * 0.036 + (billableWrites / 100000) * 0.108;
  const estFirebaseCostMonthIdr = Math.round(estCostUsd * usdToIdr);

  return {
    ordersToday,
    ordersMonth,
    estReadsToday,
    estWritesToday,
    estReadsMonth,
    estWritesMonth,
    sparkDailyReadLimit,
    sparkDailyWriteLimit,
    readQuotaPctToday: Math.min(100, Math.round((estReadsToday / sparkDailyReadLimit) * 100)),
    writeQuotaPctToday: Math.min(100, Math.round((estWritesToday / sparkDailyWriteLimit) * 100)),
    estFirebaseCostMonthIdr,
    estFirebaseOverageDaysCount,
  };
}
