import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

export interface AccessSecurityConfig {
  singleDeviceLockEnabled: boolean;
  sessionTtlMinutes: number;
  geofenceEnabled: boolean;
  geofenceLat: number | null;
  geofenceLng: number | null;
  geofenceRadiusMeters: number;
}

export const DEFAULT_ACCESS_SECURITY: AccessSecurityConfig = {
  singleDeviceLockEnabled: true,
  sessionTtlMinutes: 180,
  geofenceEnabled: false,
  geofenceLat: null,
  geofenceLng: null,
  geofenceRadiusMeters: 150,
};

export interface TableSessionRecord {
  tableNumber: string;
  active: boolean;
  deviceId: string;
  claimedAtMs: number;
  expiresAtMs: number;
}

export interface ClaimTableResult {
  ok: boolean;
  status: 'claimed' | 'locked_by_other' | 'error';
  expiresAtMs?: number;
  errorMessage?: string;
}

export interface GeofenceCheckResult {
  status: 'ok' | 'outside' | 'permission_denied' | 'unavailable';
  distanceMeters?: number;
  accuracyMeters?: number;
  lat?: number;
  lng?: number;
  message?: string;
}

const DEVICE_ID_STORAGE_KEY = 'legend_customer_device_id';
const TABLE_SESSIONS_COLLECTION = 'table_sessions';

export function normalizeAccessSecurityConfig(
  raw?: Partial<AccessSecurityConfig> | Record<string, unknown> | null
): AccessSecurityConfig {
  const data = (raw || {}) as Record<string, unknown>;
  const ttlRaw = Number(data.sessionTtlMinutes);
  const radiusRaw = Number(data.geofenceRadiusMeters);
  const latRaw =
    data.geofenceLat === null || data.geofenceLat === undefined || data.geofenceLat === ''
      ? null
      : Number(data.geofenceLat);
  const lngRaw =
    data.geofenceLng === null || data.geofenceLng === undefined || data.geofenceLng === ''
      ? null
      : Number(data.geofenceLng);

  return {
    singleDeviceLockEnabled:
      typeof data.singleDeviceLockEnabled === 'boolean'
        ? data.singleDeviceLockEnabled
        : DEFAULT_ACCESS_SECURITY.singleDeviceLockEnabled,
    sessionTtlMinutes:
      Number.isFinite(ttlRaw) && ttlRaw >= 15 && ttlRaw <= 720
        ? Math.round(ttlRaw)
        : DEFAULT_ACCESS_SECURITY.sessionTtlMinutes,
    geofenceEnabled:
      typeof data.geofenceEnabled === 'boolean'
        ? data.geofenceEnabled
        : DEFAULT_ACCESS_SECURITY.geofenceEnabled,
    geofenceLat:
      latRaw !== null && Number.isFinite(latRaw) && latRaw >= -90 && latRaw <= 90
        ? latRaw
        : null,
    geofenceLng:
      lngRaw !== null && Number.isFinite(lngRaw) && lngRaw >= -180 && lngRaw <= 180
        ? lngRaw
        : null,
    geofenceRadiusMeters:
      Number.isFinite(radiusRaw) && radiusRaw >= 20 && radiusRaw <= 5000
        ? Math.round(radiusRaw)
        : DEFAULT_ACCESS_SECURITY.geofenceRadiusMeters,
  };
}

export function getOrCreateCustomerDeviceId(): string {
  if (typeof window === 'undefined') {
    return 'dev-ssr-fallback';
  }
  const validPattern = /^[a-zA-Z0-9_-]{8,128}$/;
  try {
    const existing =
      localStorage.getItem(DEVICE_ID_STORAGE_KEY) ||
      sessionStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && validPattern.test(existing)) {
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, existing);
      sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, existing);
      return existing;
    }
  } catch {
    // ignore
  }

  let generated = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      generated = `dev-${crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, '')}`;
    }
  } catch {
    // fallback below
  }
  if (!generated || !validPattern.test(generated)) {
    generated = `dev-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }

  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // ignore
  }
  return generated;
}

export function tableNameToSessionId(tableNumber: string): string | null {
  const num = parseInt(tableNumber.replace(/[^0-9]/g, ''), 10);
  if (isNaN(num) || num < 1 || num > 13) return null;
  return `Meja_${String(num).padStart(2, '0')}`;
}

export async function claimTableSession(
  tableNumber: string,
  deviceId: string,
  ttlMinutes = 180
): Promise<ClaimTableResult> {
  const sessionId = tableNameToSessionId(tableNumber);
  if (!sessionId) {
    return { ok: false, status: 'error', errorMessage: 'Nomor meja tidak valid.' };
  }

  const clampedTtl = Math.max(15, Math.min(720, Math.round(ttlMinutes || 180)));
  const ref = doc(db, TABLE_SESSIONS_COLLECTION, sessionId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      const expiresAtMs = now + clampedTtl * 60_000;

      if (!snap.exists()) {
        tx.set(ref, {
          tableNumber,
          active: true,
          deviceId,
          claimedAtMs: now,
          expiresAtMs,
          updatedAt: serverTimestamp(),
        });
        return { ok: true, status: 'claimed' as const, expiresAtMs };
      }

      const data = snap.data();
      const existingExpires = Number(data.expiresAtMs || 0);
      const isCurrentlyActive = Boolean(data.active) && existingExpires > now;

      if (isCurrentlyActive && data.deviceId !== deviceId) {
        return {
          ok: false,
          status: 'locked_by_other' as const,
          expiresAtMs: existingExpires,
        };
      }

      const claimedAtMs =
        isCurrentlyActive &&
        data.deviceId === deviceId &&
        typeof data.claimedAtMs === 'number' &&
        data.claimedAtMs > 0
          ? data.claimedAtMs
          : now;

      tx.update(ref, {
        tableNumber,
        active: true,
        deviceId,
        claimedAtMs,
        expiresAtMs,
        updatedAt: serverTimestamp(),
      });
      return { ok: true, status: 'claimed' as const, expiresAtMs };
    });

    return result;
  } catch (error) {
    console.warn('Gagal mengklaim sesi meja:', error);
    return {
      ok: false,
      status: 'error',
      errorMessage:
        error instanceof Error
          ? error.message
          : 'Gagal memverifikasi kunci perangkat meja. Periksa koneksi internet Anda.',
    };
  }
}

export async function releaseTableSessionIfOwned(
  tableNumber: string,
  deviceId: string
): Promise<void> {
  const sessionId = tableNameToSessionId(tableNumber);
  if (!sessionId) return;
  const ref = doc(db, TABLE_SESSIONS_COLLECTION, sessionId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.active && data.deviceId === deviceId) {
        tx.update(ref, {
          tableNumber,
          active: false,
          deviceId,
          claimedAtMs: Number(data.claimedAtMs) || 0,
          expiresAtMs: 0,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    console.warn('Gagal melepas sesi meja pelanggan:', error);
  }
}

export async function releaseTableSessionAsStaff(tableNumber: string): Promise<void> {
  if (!auth.currentUser) return;
  const sessionId = tableNameToSessionId(tableNumber);
  if (!sessionId) return;
  const ref = doc(db, TABLE_SESSIONS_COLLECTION, sessionId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data();
      if (!data.active) return;
      const safeDeviceId =
        typeof data.deviceId === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(data.deviceId)
          ? data.deviceId
          : 'staff_released_lock';
      tx.update(ref, {
        tableNumber,
        active: false,
        deviceId: safeDeviceId,
        claimedAtMs: Number(data.claimedAtMs) || 0,
        expiresAtMs: 0,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${TABLE_SESSIONS_COLLECTION}/${sessionId}`);
  }
}

export function subscribeSingleTableSession(
  tableNumber: string,
  callback: (session: TableSessionRecord | null) => void
): () => void {
  const sessionId = tableNameToSessionId(tableNumber);
  if (!sessionId) {
    callback(null);
    return () => {};
  }

  return onSnapshot(
    doc(db, TABLE_SESSIONS_COLLECTION, sessionId),
    (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      const d = snap.data();
      callback({
        tableNumber: String(d.tableNumber || tableNumber),
        active: Boolean(d.active),
        deviceId: String(d.deviceId || ''),
        claimedAtMs: Number(d.claimedAtMs) || 0,
        expiresAtMs: Number(d.expiresAtMs) || 0,
      });
    },
    (error) => {
      console.warn('Listener sesi meja berhenti:', error);
    }
  );
}

export function subscribeAllTableSessions(
  callback: (sessionsByTable: Record<string, TableSessionRecord>) => void
): () => void {
  if (!auth.currentUser) {
    callback({});
    return () => {};
  }

  const q = query(collection(db, TABLE_SESSIONS_COLLECTION), limit(20));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, TableSessionRecord> = {};
      snapshot.docs.forEach((docSnap) => {
        const d = docSnap.data();
        const tbl = String(d.tableNumber || docSnap.id.replace('_', ' '));
        map[tbl] = {
          tableNumber: tbl,
          active: Boolean(d.active),
          deviceId: String(d.deviceId || ''),
          claimedAtMs: Number(d.claimedAtMs) || 0,
          expiresAtMs: Number(d.expiresAtMs) || 0,
        };
      });
      callback(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, TABLE_SESSIONS_COLLECTION);
    }
  );
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function verifyCustomerGeofence(
  config: AccessSecurityConfig
): Promise<GeofenceCheckResult> {
  if (
    !config.geofenceEnabled ||
    config.geofenceLat === null ||
    config.geofenceLng === null
  ) {
    return Promise.resolve({ status: 'ok', distanceMeters: 0 });
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      status: 'unavailable',
      message:
        'Browser atau perangkat Anda tidak mendukung verifikasi lokasi GPS.',
    });
  }

  const targetLat = config.geofenceLat;
  const targetLng = config.geofenceLng;
  const maxRadius = config.geofenceRadiusMeters || 150;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dist = Math.round(
          calculateDistanceMeters(
            pos.coords.latitude,
            pos.coords.longitude,
            targetLat,
            targetLng
          )
        );
        const accuracy = Math.round(pos.coords.accuracy || 0);
        if (dist <= maxRadius) {
          resolve({
            status: 'ok',
            distanceMeters: dist,
            accuracyMeters: accuracy,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
        } else {
          resolve({
            status: 'outside',
            distanceMeters: dist,
            accuracyMeters: accuracy,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            message: `Lokasi Anda terdeteksi ${
              dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${dist} m`
            } dari area Legend Resto (batas ${maxRadius} m).`,
          });
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({
            status: 'permission_denied',
            message:
              'Izin lokasi (GPS) ditolak. Aktifkan izin lokasi di browser agar sistem dapat memastikan Anda berada di area restoran.',
          });
        } else {
          resolve({
            status: 'unavailable',
            message:
              'Sinyal GPS belum terbaca. Pastikan GPS ponsel aktif lalu klik Cek Ulang Lokasi.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 15000,
      }
    );
  });
}
