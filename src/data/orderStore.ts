import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CartItem } from '../App';
import { isQrisPayment } from './restoInfo';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { releaseTableSessionAsStaff } from '../utils/tableAccessSecurity';

export type OrderStatus = 'menunggu' | 'dimasak' | 'siap' | 'lunas' | 'batal';

export interface OrderRating {
  stars: number; // 1 to 5
  feedback?: string;
  aspects?: string[];
  createdAt: number;
}

export interface TableTransferRecord {
  fromTable: string;
  toTable: string;
  time: string;
  timestamp: number;
}

export interface StoreOrder {
  id: string;
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  customerEmail?: string;
  customerWhatsapp?: string;
  items: CartItem[];
  total: number;
  time: string;
  timestamp: number;
  paymentMethod: string;
  isPaid: boolean;
  status: OrderStatus;
  notes?: string;
  rating?: OrderRating;
  tableTransferHistory?: TableTransferRecord[];
  cancelReason?: string;
  receiptEmailSent?: boolean;
  receiptEmailSentAt?: string;
  receiptWhatsappSent?: boolean;
  receiptWhatsappSentAt?: string;
}

const STORAGE_KEY = 'legend_resto_pos_orders';
const MY_ORDER_IDS_KEY = 'legend_my_order_ids';
const SYNC_CHANNEL_NAME = 'legend_resto_sync_channel';
const PUBLIC_TICKETS_COLLECTION = 'public_tickets';
const ORDER_CONTACTS_COLLECTION = 'order_contacts';

function sanitizeForFirestore<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      return new BroadcastChannel(SYNC_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return null;
}

function getMyOrderIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MY_ORDER_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

function rememberMyOrderId(id: string) {
  if (typeof window === 'undefined') return;
  try {
    const prev = getMyOrderIds().filter((x) => x !== id);
    const next = [id, ...prev].slice(0, 20);
    localStorage.setItem(MY_ORDER_IDS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('legend_my_order_ids_changed', { detail: next }));
  } catch {
    // ignore
  }
}

function mapDocToOrder(
  id: string,
  ticketData: Record<string, any>,
  contactData?: Record<string, any> | null,
  fallbackOrder?: StoreOrder
): StoreOrder {
  return {
    id: String(ticketData.id || id),
    orderNumber: String(ticketData.orderNumber || ''),
    tableNumber: String(ticketData.tableNumber || ''),
    customerName: String(
      contactData?.customerName || fallbackOrder?.customerName || 'Tamu Meja'
    ),
    customerEmail:
      typeof contactData?.customerEmail === 'string'
        ? contactData.customerEmail
        : fallbackOrder?.customerEmail,
    customerWhatsapp:
      typeof contactData?.customerWhatsapp === 'string'
        ? contactData.customerWhatsapp
        : fallbackOrder?.customerWhatsapp,
    items: Array.isArray(ticketData.items) ? ticketData.items : [],
    total: Number(ticketData.total) || 0,
    time: String(ticketData.time || ''),
    timestamp: Number(ticketData.timestamp) || Date.now(),
    paymentMethod: String(ticketData.paymentMethod || ''),
    isPaid: Boolean(ticketData.isPaid),
    status: (ticketData.status || 'menunggu') as OrderStatus,
    notes: typeof ticketData.notes === 'string' ? ticketData.notes : undefined,
    rating: ticketData.rating && typeof ticketData.rating === 'object' ? ticketData.rating : undefined,
    tableTransferHistory: Array.isArray(ticketData.tableTransferHistory)
      ? ticketData.tableTransferHistory
      : undefined,
    cancelReason:
      typeof ticketData.cancelReason === 'string' ? ticketData.cancelReason : undefined,
    receiptEmailSent:
      typeof ticketData.receiptEmailSent === 'boolean'
        ? ticketData.receiptEmailSent
        : undefined,
    receiptEmailSentAt:
      typeof ticketData.receiptEmailSentAt === 'string'
        ? ticketData.receiptEmailSentAt
        : undefined,
    receiptWhatsappSent:
      typeof ticketData.receiptWhatsappSent === 'boolean'
        ? ticketData.receiptWhatsappSent
        : undefined,
    receiptWhatsappSentAt:
      typeof ticketData.receiptWhatsappSentAt === 'string'
        ? ticketData.receiptWhatsappSentAt
        : undefined,
  };
}

export const OrderStore = {
  getMyOrderIds(): string[] {
    return getMyOrderIds();
  },

  getOrders(): StoreOrder[] {
    if (typeof window === 'undefined') return [];
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return [];
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.warn('Failed to load orders from localStorage:', e);
      return [];
    }
  },

  saveOrders(orders: StoreOrder[]) {
    if (typeof window === 'undefined') return;
    try {
      // Keep localStorage cache bounded (latest 200 orders) so quota stays safe even after 3,000+ holiday orders
      const bounded = orders.slice(0, 200);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
      const channel = getBroadcastChannel();
      if (channel) {
        channel.postMessage({ type: 'ORDERS_UPDATED', orders: bounded });
        channel.close();
      }
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('legend_orders_changed', { detail: bounded }));
      }, 0);
    } catch (e) {
      console.warn('Failed to save orders:', e);
    }
  },

  addOrder(
    order: Omit<StoreOrder, 'id' | 'timestamp' | 'status' | 'isPaid'> & Partial<StoreOrder>
  ): StoreOrder {
    const orders = this.getOrders();
    const safeId = (
      order.id || `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    ).replace(/[^a-zA-Z0-9_-]/g, '-');

    const newOrder: StoreOrder = {
      ...order,
      id: safeId,
      timestamp: order.timestamp || Date.now(),
      status: 'menunggu',
      isPaid: false,
    };

    rememberMyOrderId(safeId);
    const updated = [newOrder, ...orders];
    this.saveOrders(updated);

    // Atomic batch write to Firestore: public_tickets + isolated PII order_contacts
    const compactItems = newOrder.items.slice(0, 50).map((ci) => {
      if (ci.menu?.image && ci.menu.image.startsWith('data:')) {
        const { image: _stripped, ...menuWithoutInlineImage } = ci.menu;
        return { ...ci, menu: menuWithoutInlineImage };
      }
      return ci;
    });
    const boundedItems = sanitizeForFirestore(compactItems);
    const ticketPayload: Record<string, unknown> = {
      id: safeId,
      orderNumber: newOrder.orderNumber.slice(0, 40),
      tableNumber: newOrder.tableNumber.slice(0, 20),
      items: boundedItems,
      total: Math.max(0, Math.min(500000000, Number(newOrder.total) || 0)),
      time: newOrder.time.slice(0, 30),
      timestamp: newOrder.timestamp,
      paymentMethod: newOrder.paymentMethod.slice(0, 60),
      isPaid: false,
      status: 'menunggu',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (newOrder.notes && newOrder.notes.trim()) {
      ticketPayload.notes = newOrder.notes.trim().slice(0, 300);
    }

    const contactPayload: Record<string, unknown> = {
      orderId: safeId,
      customerName: (newOrder.customerName || 'Tamu Meja').trim().slice(0, 100),
      createdAt: serverTimestamp(),
    };
    if (newOrder.customerEmail && newOrder.customerEmail.trim()) {
      contactPayload.customerEmail = newOrder.customerEmail.trim().slice(0, 150);
    }
    if (newOrder.customerWhatsapp && newOrder.customerWhatsapp.trim()) {
      contactPayload.customerWhatsapp = newOrder.customerWhatsapp.trim().slice(0, 30);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, PUBLIC_TICKETS_COLLECTION, safeId), ticketPayload);
    batch.set(doc(db, ORDER_CONTACTS_COLLECTION, safeId), contactPayload);
    batch.commit().catch((error) => {
      handleFirestoreError(error, OperationType.WRITE, `${PUBLIC_TICKETS_COLLECTION}/${safeId}`);
    });

    try {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('legend_new_order_added', { detail: newOrder }));
      }, 0);
    } catch {
      // ignore
    }

    const channel = getBroadcastChannel();
    if (channel) {
      try {
        channel.postMessage({ type: 'NEW_ORDER_ARRIVED', order: newOrder });
        channel.close();
      } catch {
        // ignore
      }
    }

    return newOrder;
  },

  updateStatus(id: string, status: OrderStatus): { ok: boolean; reason?: string } {
    const orders = this.getOrders();
    const target = orders.find((o) => o.id === id);
    if (
      target &&
      isQrisPayment(target.paymentMethod) &&
      !target.isPaid &&
      status !== 'menunggu' &&
      status !== 'batal'
    ) {
      return {
        ok: false,
        reason:
          'Pesanan QRIS belum dikonfirmasi terbayar! Verifikasi pembayaran QRIS terlebih dahulu sebelum dimasak.',
      };
    }

    const nextIsPaid = status === 'lunas' ? true : target?.isPaid ?? false;
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, status, isPaid: nextIsPaid };
      }
      return o;
    });
    this.saveOrders(updated);

    if (auth.currentUser) {
      updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
        status,
        isPaid: nextIsPaid,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });

      if ((status === 'lunas' || status === 'batal') && target?.tableNumber) {
        const hasOtherActive = updated.some(
          (o) =>
            o.tableNumber === target.tableNumber &&
            o.status !== 'lunas' &&
            o.status !== 'batal'
        );
        if (!hasOtherActive) {
          void releaseTableSessionAsStaff(target.tableNumber);
        }
      }
    }

    return { ok: true };
  },

  transferTable(orderId: string, toTable: string): StoreOrder | null {
    const orders = this.getOrders();
    let updatedOrder: StoreOrder | null = null;
    let oldTable = '';

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')} WIB`;

    const updated = orders.map((o) => {
      if (o.id === orderId) {
        oldTable = o.tableNumber;
        const history: TableTransferRecord[] = o.tableTransferHistory || [];
        const record: TableTransferRecord = {
          fromTable: oldTable,
          toTable,
          time: timeStr,
          timestamp: Date.now(),
        };
        updatedOrder = {
          ...o,
          tableNumber: toTable,
          tableTransferHistory: [...history, record].slice(-20),
        };
        return updatedOrder;
      }
      return o;
    });

    if (updatedOrder) {
      this.saveOrders(updated);

      if (auth.currentUser) {
        updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, orderId), {
          tableNumber: toTable,
          tableTransferHistory: sanitizeForFirestore(
            (updatedOrder as StoreOrder).tableTransferHistory || []
          ),
          updatedAt: serverTimestamp(),
        }).catch((error) => {
          handleFirestoreError(
            error,
            OperationType.UPDATE,
            `${PUBLIC_TICKETS_COLLECTION}/${orderId}`
          );
        });

        if (oldTable && oldTable !== toTable) {
          const hasRemainingOnOld = updated.some(
            (o) =>
              o.tableNumber === oldTable &&
              o.status !== 'lunas' &&
              o.status !== 'batal'
          );
          if (!hasRemainingOnOld) {
            void releaseTableSessionAsStaff(oldTable);
          }
        }
      }

      try {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('legend_table_transferred', {
              detail: { order: updatedOrder, fromTable: oldTable, toTable },
            })
          );
        }, 0);
      } catch {
        // ignore
      }
      const channel = getBroadcastChannel();
      if (channel) {
        try {
          channel.postMessage({
            type: 'TABLE_TRANSFERRED',
            order: updatedOrder,
            fromTable: oldTable,
            toTable,
          });
          channel.close();
        } catch {
          // ignore
        }
      }
    }

    return updatedOrder;
  },

  cancelOrder(id: string, reason: string): StoreOrder | null {
    const orders = this.getOrders();
    const cleanReason = (reason || 'Dibatalkan oleh kasir / pelanggan').trim().slice(0, 200);
    let cancelledOrder: StoreOrder | null = null;
    const updated = orders.map((o) => {
      if (o.id === id) {
        cancelledOrder = {
          ...o,
          status: 'batal' as OrderStatus,
          cancelReason: cleanReason,
        };
        return cancelledOrder;
      }
      return o;
    });

    if (cancelledOrder) {
      this.saveOrders(updated);

      if (auth.currentUser) {
        updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
          status: 'batal',
          cancelReason: cleanReason,
          updatedAt: serverTimestamp(),
        }).catch((error) => {
          handleFirestoreError(
            error,
            OperationType.UPDATE,
            `${PUBLIC_TICKETS_COLLECTION}/${id}`
          );
        });

        const cancelledTbl = (cancelledOrder as StoreOrder).tableNumber;
        if (cancelledTbl) {
          const hasOtherActive = updated.some(
            (o) =>
              o.tableNumber === cancelledTbl &&
              o.status !== 'lunas' &&
              o.status !== 'batal'
          );
          if (!hasOtherActive) {
            void releaseTableSessionAsStaff(cancelledTbl);
          }
        }
      }

      try {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('legend_order_cancelled', {
              detail: { order: cancelledOrder, reason: cleanReason },
            })
          );
        }, 0);
      } catch {
        // ignore
      }
    }

    return cancelledOrder;
  },

  togglePaid(id: string) {
    const orders = this.getOrders();
    let nextPaid = false;
    const updated = orders.map((o) => {
      if (o.id === id) {
        nextPaid = !o.isPaid;
        return { ...o, isPaid: nextPaid };
      }
      return o;
    });
    this.saveOrders(updated);

    if (auth.currentUser) {
      updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
        isPaid: nextPaid,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });
    }
  },

  setPaid(id: string, isPaid: boolean) {
    const orders = this.getOrders();
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, isPaid };
      }
      return o;
    });
    this.saveOrders(updated);

    if (auth.currentUser) {
      updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
        isPaid,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });
    }
  },

  markReceiptSent(id: string) {
    const orders = this.getOrders();
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')} WIB`;
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, receiptEmailSent: true, receiptEmailSentAt: timeStr };
      }
      return o;
    });
    this.saveOrders(updated);

    if (auth.currentUser) {
      updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
        receiptEmailSent: true,
        receiptEmailSentAt: timeStr,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });
    }
  },

  markWhatsappReceiptSent(id: string) {
    const orders = this.getOrders();
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')} WIB`;
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, receiptWhatsappSent: true, receiptWhatsappSentAt: timeStr };
      }
      return o;
    });
    this.saveOrders(updated);

    if (auth.currentUser) {
      updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
        receiptWhatsappSent: true,
        receiptWhatsappSentAt: timeStr,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });
    }
  },

  deleteOrder(id: string) {
    const orders = this.getOrders();
    const deletedTarget = orders.find((o) => o.id === id);
    const updated = orders.filter((o) => o.id !== id);
    this.saveOrders(updated);

    if (auth.currentUser) {
      const batch = writeBatch(db);
      batch.delete(doc(db, PUBLIC_TICKETS_COLLECTION, id));
      batch.delete(doc(db, ORDER_CONTACTS_COLLECTION, id));
      batch.commit().catch((error) => {
        handleFirestoreError(error, OperationType.DELETE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
      });

      if (deletedTarget?.tableNumber) {
        const hasOtherActive = updated.some(
          (o) =>
            o.tableNumber === deletedTarget.tableNumber &&
            o.status !== 'lunas' &&
            o.status !== 'batal'
        );
        if (!hasOtherActive) {
          void releaseTableSessionAsStaff(deletedTarget.tableNumber);
        }
      }
    }
  },

  submitRating(id: string, rating: OrderRating) {
    const orders = this.getOrders();
    const cleanRating: OrderRating = {
      stars: Math.max(1, Math.min(5, Number(rating.stars) || 5)),
      createdAt: rating.createdAt || Date.now(),
      ...(rating.feedback && rating.feedback.trim()
        ? { feedback: rating.feedback.trim().slice(0, 500) }
        : {}),
      ...(Array.isArray(rating.aspects) && rating.aspects.length > 0
        ? { aspects: rating.aspects.slice(0, 10) }
        : {}),
    };

    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, rating: cleanRating };
      }
      return o;
    });
    this.saveOrders(updated);

    updateDoc(doc(db, PUBLIC_TICKETS_COLLECTION, id), {
      rating: cleanRating,
      updatedAt: serverTimestamp(),
    }).catch((error) => {
      handleFirestoreError(error, OperationType.UPDATE, `${PUBLIC_TICKETS_COLLECTION}/${id}`);
    });
  },

  clearAllOrders() {
    this.saveOrders([]);
  },

  /**
   * Customer-side subscription: listens ONLY to the latest 5 order IDs created on this customer device
   * (zero blanket list queries, zero PII reads).
   */
  subscribeCustomerOrders(callback: (orders: StoreOrder[]) => void): () => void {
    if (typeof window === 'undefined') return () => {};

    const docUnsubs = new Map<string, () => void>();

    const syncListeners = () => {
      const myIds = getMyOrderIds().slice(0, 5);
      // Remove stale listeners
      for (const [id, unsub] of docUnsubs.entries()) {
        if (!myIds.includes(id)) {
          unsub();
          docUnsubs.delete(id);
        }
      }
      // Attach doc listener for each remembered customer order
      for (const orderId of myIds) {
        if (docUnsubs.has(orderId)) continue;
        const unsub = onSnapshot(
          doc(db, PUBLIC_TICKETS_COLLECTION, orderId),
          (snap) => {
            if (!snap.exists()) return;
            const localOrders = this.getOrders();
            const existingLocal = localOrders.find((o) => o.id === orderId);
            const mergedOrder = mapDocToOrder(orderId, snap.data(), null, existingLocal);

            const nextOrders = (
              existingLocal
                ? localOrders.map((o) => (o.id === orderId ? mergedOrder : o))
                : [mergedOrder, ...localOrders]
            ).sort((a, b) => b.timestamp - a.timestamp);

            this.saveOrders(nextOrders);
            callback(nextOrders);
          },
          (error) => {
            handleFirestoreError(
              error,
              OperationType.GET,
              `${PUBLIC_TICKETS_COLLECTION}/${orderId}`
            );
          }
        );
        docUnsubs.set(orderId, unsub);
      }
    };

    syncListeners();

    const handleIdsChanged = () => syncListeners();
    window.addEventListener('legend_my_order_ids_changed', handleIdsChanged);
    const unsubLocal = this.subscribe(callback);

    return () => {
      window.removeEventListener('legend_my_order_ids_changed', handleIdsChanged);
      unsubLocal();
      for (const unsub of docUnsubs.values()) {
        unsub();
      }
      docUnsubs.clear();
    };
  },

  /**
   * Staff-side real-time sync: attaches bounded live Firestore listeners (latest 200 tickets & contacts)
   * so CashierPOS / live queue never triggers unbounded historical collection reads.
   */
  subscribeStaffOrders(
    callback: (orders: StoreOrder[]) => void,
    onNewOrderCallback?: (order: StoreOrder) => void
  ): () => void {
    if (!auth.currentUser) {
      return this.subscribe(callback);
    }

    let ticketsMap = new Map<string, Record<string, any>>();
    let contactsMap = new Map<string, Record<string, any>>();
    let initialTicketsLoaded = false;
    const seenIds = new Set<string>();

    const emitMerged = () => {
      const localOrders = this.getOrders();
      const merged: StoreOrder[] = [];
      for (const [id, tData] of ticketsMap.entries()) {
        const contact = contactsMap.get(id) || null;
        const fallback = localOrders.find((o) => o.id === id);
        merged.push(mapDocToOrder(id, tData, contact, fallback));
      }
      merged.sort((a, b) => b.timestamp - a.timestamp);
      this.saveOrders(merged);
      callback(merged);
    };

    const ticketsQuery = query(
      collection(db, PUBLIC_TICKETS_COLLECTION),
      orderBy('timestamp', 'desc'),
      limit(200)
    );

    const contactsQuery = query(
      collection(db, ORDER_CONTACTS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(200)
    );

    const unsubTickets = onSnapshot(
      ticketsQuery,
      (snapshot) => {
        const newlyArrived: StoreOrder[] = [];
        const nextTickets = new Map<string, Record<string, any>>();

        snapshot.docs.forEach((d) => {
          const data = d.data();
          nextTickets.set(d.id, data);
          if (initialTicketsLoaded && !seenIds.has(d.id) && data.status === 'menunggu') {
            newlyArrived.push(
              mapDocToOrder(d.id, data, contactsMap.get(d.id) || null)
            );
          }
          seenIds.add(d.id);
        });

        initialTicketsLoaded = true;
        ticketsMap = nextTickets;
        emitMerged();

        if (onNewOrderCallback && newlyArrived.length > 0) {
          newlyArrived.forEach((ord) => onNewOrderCallback(ord));
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, PUBLIC_TICKETS_COLLECTION);
      }
    );

    const unsubContacts = onSnapshot(
      contactsQuery,
      (snapshot) => {
        const nextContacts = new Map<string, Record<string, any>>();
        snapshot.docs.forEach((d) => {
          nextContacts.set(d.id, d.data());
        });
        contactsMap = nextContacts;
        if (ticketsMap.size > 0) {
          emitMerged();
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, ORDER_CONTACTS_COLLECTION);
      }
    );

    return () => {
      unsubTickets();
      unsubContacts();
    };
  },

  /**
   * On-demand historical query for Owner / Super Admin Financial Reports.
   * Uses single-field Firestore range queries (zero composite index required) so 3,000+ holiday orders
   * can be audited accurately for any selected date range without bloating live listeners.
   */
  async fetchOrdersByDateRange(
    startMs: number | null,
    endMs: number | null
  ): Promise<StoreOrder[]> {
    const localOrders = this.getOrders();
    if (!auth.currentUser) {
      if (startMs === null && endMs === null) return localOrders;
      return localOrders.filter((o) => {
        const ts = Number(o.timestamp) || 0;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
        return true;
      });
    }

    try {
      const ticketsQuery =
        startMs !== null && endMs !== null
          ? query(
              collection(db, PUBLIC_TICKETS_COLLECTION),
              where('timestamp', '>=', startMs),
              where('timestamp', '<=', endMs),
              orderBy('timestamp', 'desc'),
              limit(4000)
            )
          : query(
              collection(db, PUBLIC_TICKETS_COLLECTION),
              orderBy('timestamp', 'desc'),
              limit(3500)
            );

      const contactsQuery =
        startMs !== null && endMs !== null
          ? query(
              collection(db, ORDER_CONTACTS_COLLECTION),
              where('createdAt', '>=', Timestamp.fromMillis(Math.max(0, startMs - 10 * 60 * 1000))),
              where('createdAt', '<=', Timestamp.fromMillis(endMs + 10 * 60 * 1000)),
              orderBy('createdAt', 'desc'),
              limit(4000)
            )
          : query(
              collection(db, ORDER_CONTACTS_COLLECTION),
              orderBy('createdAt', 'desc'),
              limit(3500)
            );

      const [ticketsSnap, contactsSnap] = await Promise.all([
        getDocs(ticketsQuery),
        getDocs(contactsQuery),
      ]);

      const contactsById = new Map<string, Record<string, any>>();
      contactsSnap.docs.forEach((d) => {
        contactsById.set(d.id, d.data());
      });

      const localById = new Map(localOrders.map((o) => [o.id, o]));
      const results: StoreOrder[] = ticketsSnap.docs.map((d) => {
        const contact = contactsById.get(d.id) || null;
        return mapDocToOrder(d.id, d.data(), contact, localById.get(d.id));
      });

      results.sort((a, b) => b.timestamp - a.timestamp);
      return results;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, PUBLIC_TICKETS_COLLECTION);
    }
  },

  // Local cross-tab sync fallback
  subscribe(callback: (orders: StoreOrder[]) => void) {
    if (typeof window === 'undefined') return () => {};

    const handleCustomEvent = (e: any) => {
      callback(e.detail || this.getOrders());
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        callback(this.getOrders());
      }
    };

    window.addEventListener('legend_orders_changed', handleCustomEvent);
    window.addEventListener('storage', handleStorageEvent);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        channel.onmessage = (evt) => {
          if (evt.data?.type === 'ORDERS_UPDATED') {
            callback(evt.data.orders || this.getOrders());
          }
        };
      } catch {
        // ignore
      }
    }

    return () => {
      window.removeEventListener('legend_orders_changed', handleCustomEvent);
      window.removeEventListener('storage', handleStorageEvent);
      if (channel) {
        channel.close();
      }
    };
  },

  onNewOrder(callback: (order: StoreOrder) => void) {
    if (typeof window === 'undefined') return () => {};

    const handleCustomNewOrder = (e: any) => {
      if (e.detail) {
        callback(e.detail);
      }
    };

    window.addEventListener('legend_new_order_added', handleCustomNewOrder);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        channel.onmessage = (evt) => {
          if (evt.data?.type === 'NEW_ORDER_ARRIVED' && evt.data.order) {
            callback(evt.data.order);
          }
        };
      } catch {
        // ignore
      }
    }

    return () => {
      window.removeEventListener('legend_new_order_added', handleCustomNewOrder);
      if (channel) {
        channel.close();
      }
    };
  },
};
