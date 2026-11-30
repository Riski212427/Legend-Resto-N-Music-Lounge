import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { WhatsappCloudConfig } from './whatsappReceipt';

export interface PublicStoreConfig {
  soldOutItemIds: string[];
  customQrisImage: string | null;
}

const PUBLIC_CONFIG_PATH = 'store_config/public';
const INTEGRATION_PATH = 'integration_settings/receipts';

export function subscribeStoreConfig(
  callback: (config: PublicStoreConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'store_config', 'public'),
    (snap) => {
      if (!snap.exists()) {
        return;
      }
      const data = snap.data();
      const soldOutItemIds = Array.isArray(data.soldOutItemIds)
        ? data.soldOutItemIds.filter((id): id is string => typeof id === 'string')
        : [];
      const customQrisImage =
        typeof data.customQrisImage === 'string' && data.customQrisImage.length > 0
          ? data.customQrisImage
          : null;

      try {
        localStorage.setItem('legend_sold_out_items', JSON.stringify(soldOutItemIds));
        if (customQrisImage) {
          localStorage.setItem('legend_custom_qris_image', customQrisImage);
        } else {
          localStorage.removeItem('legend_custom_qris_image');
        }
      } catch {
        // ignore storage errors
      }

      callback({ soldOutItemIds, customQrisImage });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, PUBLIC_CONFIG_PATH);
    }
  );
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
    const existingQris = snap.exists() ? snap.data().customQrisImage ?? null : null;
    await setDoc(ref, {
      soldOutItemIds: boundedIds,
      customQrisImage: existingQris,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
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
  const ref = doc(db, 'store_config', 'public');
  try {
    const snap = await getDoc(ref);
    const existingSoldOut =
      snap.exists() && Array.isArray(snap.data().soldOutItemIds)
        ? snap.data().soldOutItemIds
        : [];
    await setDoc(ref, {
      soldOutItemIds: existingSoldOut,
      customQrisImage: customQrisImage ?? null,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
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
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    };

    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, INTEGRATION_PATH);
  }
}
