import { CartItem } from '../App';
import { isQrisPayment } from './restoInfo';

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
const SYNC_CHANNEL_NAME = 'legend_resto_sync_channel';

// Helper to get channel if supported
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

export const OrderStore = {
  getOrders(): StoreOrder[] {
    if (typeof window === 'undefined') return [];
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) {
        return [];
      }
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
      const channel = getBroadcastChannel();
      if (channel) {
        channel.postMessage({ type: 'ORDERS_UPDATED', orders });
        channel.close();
      }
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('legend_orders_changed', { detail: orders }));
      }, 0);
    } catch (e) {
      console.warn('Failed to save orders:', e);
    }
  },

  addOrder(order: Omit<StoreOrder, 'id' | 'timestamp' | 'status' | 'isPaid'> & Partial<StoreOrder>): StoreOrder {
    const orders = this.getOrders();
    const newOrder: StoreOrder = {
      ...order,
      id: order.id || `ord-${Date.now()}`,
      timestamp: order.timestamp || Date.now(),
      status: order.status || 'menunggu',
      isPaid: order.isPaid ?? false,
    };

    const updated = [newOrder, ...orders];
    this.saveOrders(updated);

    // Notify listeners specifically of this new order asynchronously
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
        reason: 'Pesanan QRIS belum dikonfirmasi terbayar! Verifikasi pembayaran QRIS terlebih dahulu sebelum dimasak.',
      };
    }

    const updated = orders.map((o) => {
      if (o.id === id) {
        const isPaid = status === 'lunas' ? true : o.isPaid;
        return { ...o, status, isPaid };
      }
      return o;
    });
    this.saveOrders(updated);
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
          tableTransferHistory: [...history, record],
        };
        return updatedOrder;
      }
      return o;
    });

    if (updatedOrder) {
      this.saveOrders(updated);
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
    let cancelledOrder: StoreOrder | null = null;
    const updated = orders.map((o) => {
      if (o.id === id) {
        cancelledOrder = {
          ...o,
          status: 'batal' as OrderStatus,
          cancelReason: reason || 'Dibatalkan oleh kasir / pelanggan',
        };
        return cancelledOrder;
      }
      return o;
    });

    if (cancelledOrder) {
      this.saveOrders(updated);
      try {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('legend_order_cancelled', {
              detail: { order: cancelledOrder, reason },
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
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, isPaid: !o.isPaid };
      }
      return o;
    });
    this.saveOrders(updated);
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
  },

  deleteOrder(id: string) {
    const orders = this.getOrders();
    const updated = orders.filter((o) => o.id !== id);
    this.saveOrders(updated);
  },

  submitRating(id: string, rating: OrderRating) {
    const orders = this.getOrders();
    const updated = orders.map((o) => {
      if (o.id === id) {
        return { ...o, rating };
      }
      return o;
    });
    this.saveOrders(updated);
  },

  clearAllOrders() {
    this.saveOrders([]);
  },

  // Listen to cross-window sync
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

  // Listen specifically to newly incoming orders from any table or window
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
