import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { WhatsappCloudConfig } from './whatsappReceipt';
import {
  AccessSecurityConfig,
  DEFAULT_ACCESS_SECURITY,
  normalizeAccessSecurityConfig,
} from './tableAccessSecurity';

export interface PublicStoreConfig {
  soldOutItemIds: string[];
  customQrisImage: string | null;
  accessSecurity: AccessSecurityConfig;
}

const PUBLIC_CONFIG_PATH = 'store_config/public';
const QRIS_CONFIG_PATH = 'store_config/qris';
const INTEGRATION_PATH = 'integration_settings/receipts';

const SOLD_OUT_CACHE_KEY = 'legend_sold_out_items';
const QRIS_CACHE_KEY = 'legend_custom_qris_image';
const QRIS_VERSION_KEY = 'legend_custom_qris_version';
const ACCESS_SECURITY_CACHE_KEY = 'legend_access_security_config';
export const REMOTE_MENU_VERSION_KEY = 'legend_remote_menu_version';

export function readCachedAccessSecurity(): AccessSecurityConfig {
  try {
    const raw = localStorage.getItem(ACCESS_SECURITY_CACHE_KEY);
    if (!raw) return DEFAULT_ACCESS_SECURITY;
    return normalizeAccessSecurityConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_ACCESS_SECURITY;
  }
}

function writeCachedAccessSecurity(sec: AccessSecurityConfig) {
  try {
    localStorage.setItem(ACCESS_SECURITY_CACHE_KEY, JSON.stringify(sec));
  } catch {
    // ignore
  }
}

function readCachedQrisImage(): string | null {
  try {
    const val = localStorage.getItem(QRIS_CACHE_KEY);
    return val && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

function readCachedQrisVersion(): number {
  try {
    const raw = Number(localStorage.getItem(QRIS_VERSION_KEY) || '0');
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

function writeCachedQris(image: string | null, version?: number) {
  try {
    if (image && image.length > 0) {
      localStorage.setItem(QRIS_CACHE_KEY, image);
    } else {
      localStorage.removeItem(QRIS_CACHE_KEY);
    }
    if (version !== undefined && version > 0) {
      localStorage.setItem(QRIS_VERSION_KEY, String(version));
    }
  } catch {
    // ignore storage errors
  }
}

export function subscribeStoreConfig(
  callback: (config: PublicStoreConfig) => void
): () => void {
  let latestSoldOutIds: string[] = [];
  let latestAccessSecurity: AccessSecurityConfig = readCachedAccessSecurity();
  let activeQrisFetchVersion = -1;
  let isDisposed = false;

  const fetchQrisDocIfNeeded = async (targetVersion: number) => {
    if (activeQrisFetchVersion === targetVersion) return;
    activeQrisFetchVersion = targetVersion;

    try {
      const qrisSnap = await getDoc(doc(db, 'store_config', 'qris'));
      if (isDisposed) return;

      if (qrisSnap.exists()) {
        const qData = qrisSnap.data();
        const fetchedImage =
          typeof qData.customQrisImage === 'string' && qData.customQrisImage.length > 0
            ? qData.customQrisImage
            : null;
        const resolvedVersion =
          typeof qData.version === 'number' && qData.version > 0
            ? qData.version
            : targetVersion;

        writeCachedQris(fetchedImage, resolvedVersion);
        window.dispatchEvent(
          new CustomEvent('legend_qris_image_updated', { detail: fetchedImage })
        );
        callback({
          soldOutItemIds: latestSoldOutIds,
          customQrisImage: fetchedImage,
          accessSecurity: latestAccessSecurity,
        });
      } else {
        writeCachedQris(null, targetVersion);
        callback({
          soldOutItemIds: latestSoldOutIds,
          customQrisImage: null,
          accessSecurity: latestAccessSecurity,
        });
      }
    } catch (error) {
      activeQrisFetchVersion = -1;
      console.warn('Gagal mengambil dokumen QRIS terpisah:', error);
    }
  };

  const unsub = onSnapshot(
    doc(db, 'store_config', 'public'),
    (snap) => {
      if (!snap.exists()) {
        return;
      }
      const data = snap.data();
      const soldOutItemIds = Array.isArray(data.soldOutItemIds)
        ? data.soldOutItemIds.filter((id): id is string => typeof id === 'string')
        : [];
      latestSoldOutIds = soldOutItemIds;

      const accessSecurity = normalizeAccessSecurityConfig(data);
      latestAccessSecurity = accessSecurity;
      writeCachedAccessSecurity(accessSecurity);

      try {
        localStorage.setItem(SOLD_OUT_CACHE_KEY, JSON.stringify(soldOutItemIds));
      } catch {
        // ignore storage errors
      }

      // Broadcast menuVersion so customer MenuStore refreshes bundled catalog only when changed
      const remoteMenuVersion =
        typeof data.menuVersion === 'number' && data.menuVersion > 0 ? data.menuVersion : 0;
      if (remoteMenuVersion > 0) {
        try {
          localStorage.setItem(REMOTE_MENU_VERSION_KEY, String(remoteMenuVersion));
          window.dispatchEvent(
            new CustomEvent('legend_remote_menu_version_changed', {
              detail: remoteMenuVersion,
            })
          );
        } catch {
          // ignore
        }
      }

      const remoteQrisVersion =
        typeof data.qrisVersion === 'number' && data.qrisVersion > 0 ? data.qrisVersion : 0;
      const legacyQrisImage =
        typeof data.customQrisImage === 'string' && data.customQrisImage.length > 0
          ? data.customQrisImage
          : null;

      if (remoteQrisVersion > 0) {
        const cachedVersion = readCachedQrisVersion();
        const cachedImage = readCachedQrisImage();

        if (cachedVersion === remoteQrisVersion) {
          callback({ soldOutItemIds, customQrisImage: cachedImage, accessSecurity });
        } else {
          callback({ soldOutItemIds, customQrisImage: cachedImage, accessSecurity });
          void fetchQrisDocIfNeeded(remoteQrisVersion);
        }
      } else {
        // Legacy fallback before QRIS is migrated into store_config/qris
        writeCachedQris(legacyQrisImage);
        callback({ soldOutItemIds, customQrisImage: legacyQrisImage, accessSecurity });
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, PUBLIC_CONFIG_PATH);
    }
  );

  return () => {
    isDisposed = true;
    unsub();
  };
}

export async function saveSoldOutItemIdsToCloud(
  soldOutItemIds: string[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const boundedIds = soldOutItemIds.slice(0, 200);
  const ref = doc(db, 'store_config', 'public');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      // Update strictly soldOutItemIds + audit fields so Cashier rules pass and versions remain intact
      await updateDoc(ref, {
        soldOutItemIds: boundedIds,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    } else {
      await setDoc(ref, {
        soldOutItemIds: boundedIds,
        customQrisImage: null,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PUBLIC_CONFIG_PATH);
  }
}

export async function saveCustomQrisToCloud(
  customQrisImage: string | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  if (customQrisImage && customQrisImage.length > 700000) {
    throw new Error('Ukuran gambar QRIS melebihi batas maksimum (700KB).');
  }

  const publicRef = doc(db, 'store_config', 'public');
  const qrisRef = doc(db, 'store_config', 'qris');
  const nextVersion = Date.now();

  try {
    const snap = await getDoc(publicRef);
    const prevData = snap.exists() ? snap.data() : {};
    const existingSoldOut = Array.isArray(prevData.soldOutItemIds)
      ? prevData.soldOutItemIds
      : [];
    const existingMenuVersion =
      typeof prevData.menuVersion === 'number' && prevData.menuVersion > 0
        ? prevData.menuVersion
        : undefined;

    const existingSecurity = normalizeAccessSecurityConfig(prevData);

    const batch = writeBatch(db);
    batch.set(qrisRef, {
      customQrisImage: customQrisImage ?? null,
      version: nextVersion,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
    batch.set(publicRef, {
      soldOutItemIds: existingSoldOut,
      customQrisImage: null,
      ...(existingMenuVersion !== undefined ? { menuVersion: existingMenuVersion } : {}),
      qrisVersion: nextVersion,
      singleDeviceLockEnabled: existingSecurity.singleDeviceLockEnabled,
      sessionTtlMinutes: existingSecurity.sessionTtlMinutes,
      geofenceEnabled: existingSecurity.geofenceEnabled,
      geofenceLat: existingSecurity.geofenceLat,
      geofenceLng: existingSecurity.geofenceLng,
      geofenceRadiusMeters: existingSecurity.geofenceRadiusMeters,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
    await batch.commit();

    writeCachedQris(customQrisImage ?? null, nextVersion);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, QRIS_CONFIG_PATH);
  }
}

export async function saveAccessSecurityToCloud(
  security: AccessSecurityConfig
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const clean = normalizeAccessSecurityConfig(security);
  const publicRef = doc(db, 'store_config', 'public');
  try {
    const snap = await getDoc(publicRef);
    const payload = {
      singleDeviceLockEnabled: clean.singleDeviceLockEnabled,
      sessionTtlMinutes: clean.sessionTtlMinutes,
      geofenceEnabled: clean.geofenceEnabled,
      geofenceLat: clean.geofenceLat,
      geofenceLng: clean.geofenceLng,
      geofenceRadiusMeters: clean.geofenceRadiusMeters,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    };
    if (snap.exists()) {
      await updateDoc(publicRef, payload);
    } else {
      await setDoc(publicRef, {
        soldOutItemIds: [],
        customQrisImage: null,
        ...payload,
      });
    }
    writeCachedAccessSecurity(clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PUBLIC_CONFIG_PATH);
  }
}

export async function bumpMenuVersionInStoreConfig(version: number): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const publicRef = doc(db, 'store_config', 'public');
  try {
    const snap = await getDoc(publicRef);
    if (snap.exists()) {
      await updateDoc(publicRef, {
        menuVersion: version,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    } else {
      await setDoc(publicRef, {
        soldOutItemIds: [],
        customQrisImage: null,
        menuVersion: version,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PUBLIC_CONFIG_PATH);
  }
}

export interface CloudIntegrationSettings {
  receiptScriptUrl?: string;
  waConfig?: WhatsappCloudConfig;
}

export function subscribeIntegrationSettings(
  callback: (settings: CloudIntegrationSettings) => void
): () => void {
  if (!auth.currentUser) {
    return () => {};
  }

  return onSnapshot(
    doc(db, 'integration_settings', 'receipts'),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const settings: CloudIntegrationSettings = {
        receiptScriptUrl:
          typeof data.receiptScriptUrl === 'string' ? data.receiptScriptUrl : undefined,
        waConfig: {
          phoneNumberId: String(data.waPhoneNumberId || ''),
          accessToken: String(data.waAccessToken || ''),
          templateName: String(data.waTemplateName || 'struk_pembayaran'),
          languageCode: String(data.waLanguageCode || 'id'),
          webhookRelayUrl: String(data.waBackendRelayUrl || ''),
          sendPdfAttachment:
            typeof data.waSendPdf === 'boolean' ? data.waSendPdf : true,
        },
      };
      callback(settings);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, INTEGRATION_PATH);
    }
  );
}

export async function saveIntegrationSettingsToCloud(
  settings: CloudIntegrationSettings
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;

  const ref = doc(db, 'integration_settings', 'receipts');
  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : {};

    const payload: Record<string, unknown> = {
      receiptScriptUrl:
        (settings.receiptScriptUrl !== undefined
          ? settings.receiptScriptUrl
          : prev.receiptScriptUrl || '').slice(0, 400),
      waPhoneNumberId:
        (settings.waConfig?.phoneNumberId !== undefined
          ? settings.waConfig.phoneNumberId
          : prev.waPhoneNumberId || '').slice(0, 80),
      waAccessToken:
        (settings.waConfig?.accessToken !== undefined
          ? settings.waConfig.accessToken
          : prev.waAccessToken || '').slice(0, 600),
      waTemplateName:
        (settings.waConfig?.templateName !== undefined
          ? settings.waConfig.templateName
          : prev.waTemplateName || 'struk_pembayaran').slice(0, 80),
      waLanguageCode:
        (settings.waConfig?.languageCode !== undefined
          ? settings.waConfig.languageCode
          : prev.waLanguageCode || 'id').slice(0, 20),
      waBackendRelayUrl:
        (settings.waConfig?.webhookRelayUrl !== undefined
          ? settings.waConfig.webhookRelayUrl
          : prev.waBackendRelayUrl || '').slice(0, 400),
      waSendPdf:
        settings.waConfig?.sendPdfAttachment !== undefined
          ? Boolean(settings.waConfig.sendPdfAttachment)
          : typeof prev.waSendPdf === 'boolean'
          ? prev.waSendPdf
          : true,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    };

    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, INTEGRATION_PATH);
  }
}
