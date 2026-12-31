import Dexie, { Table } from 'dexie';

export interface LocalProduct {
  id: string;
  name: string;
  totalStock: number;
  image?: string;
  isPublishedOnSyncroShop?: boolean;
  isFeaturedOnSyncroShop?: boolean;
  syncroShopBranchId?: string | null;
  syncroShopBranchName?: string | null;
  description?: string;
  categoryId?: string | null;
  supplierId?: string | null;
  isWeighable?: boolean;
  specifications?: { label: string; value: string }[];
  categoryName?: string;
  category?: { id: string; name: string };
  variants: any[]; // Store variants as array
  lastUpdated: number;
}

export interface LocalClient {
  id: string;
  name: string;
  documentId?: string;
  phone?: string | null;
  email?: string | null;
  walletBalance?: number;
  creditLimit?: number;
  currentDebt?: number;
  hasAccount?: boolean;
  isSuspended?: boolean;
}

export interface PendingSale {
  id?: number;
  data: any;        // The sale payload
  status: 'pending' | 'syncing' | 'failed';
  createdAt: number;
  errorMessage?: string;
}

export type OfflineActionKind =
  | 'CREATE_CLIENT'
  | 'CREATE_PRODUCT'
  | 'CREATE_CATEGORY'
  | 'CREATE_SUPPLIER'
  | 'LINK_BARCODE'
  | 'INVENTORY_RESTOCK_BULK'
  | 'INVENTORY_RECONCILE'
  | 'GENERIC_REQUEST';

export interface PendingAction {
  id?: number;
  kind: OfflineActionKind;
  payload: any;
  localRefId?: string;
  status: 'pending' | 'syncing' | 'failed';
  createdAt: number;
  errorMessage?: string;
}

export class SyncroDB extends Dexie {
  products!: Table<LocalProduct>;
  clients!: Table<LocalClient>;
  pendingSales!: Table<PendingSale>;
  pendingActions!: Table<PendingAction>;
  cache!: Table<{ key: string; value: any; expiresAt?: number }>;

  constructor() {
    super('SyncroPOS');
    this.version(1).stores({
      products: 'id, name, categoryName', // Primary key and indexable props
      clients: 'id, name, documentId',
      pendingSales: '++id, status, createdAt',
      cache: 'key'
    });
    this.version(2).stores({
      products: 'id, name, categoryName',
      clients: 'id, name, documentId',
      pendingSales: '++id, status, createdAt',
      pendingActions: '++id, kind, status, createdAt',
      cache: 'key'
    });
  }
}

export const db = new SyncroDB();

export async function saveLocalCache(key: string, value: any): Promise<void> {
  try {
    await db.cache.put({ key, value, expiresAt: Date.now() });
  } catch {
    /* ignore IndexedDB quota/private-mode errors */
  }
}

export async function readLocalCache<T = any>(key: string): Promise<T | null> {
  try {
    const row = await db.cache.get(key);
    return (row?.value as T) ?? null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineAction(
  kind: OfflineActionKind,
  payload: any,
  localRefId?: string,
): Promise<number | undefined> {
  return db.pendingActions.add({
    kind,
    payload,
    localRefId,
    status: 'pending',
    createdAt: Date.now(),
  });
}

/** Updates local IndexedDB product/variant stocks after an offline sale, restock, or physical count. */
export async function applyLocalStockChanges(
  changes: { variantId: string; mode: 'delta' | 'set'; quantity: number }[],
): Promise<void> {
  if (!changes.length) return;
  try {
    const map = new Map(changes.map((c) => [c.variantId, c]));
    await db.transaction('rw', db.products, async () => {
      const all = await db.products.toArray();
      const updated: LocalProduct[] = [];
      for (const p of all) {
        let touched = false;
        const nextVariants = (p.variants || []).map((v: any) => {
          const ch = map.get(v.id);
          if (!ch) return v;
          touched = true;
          const prev = Number(v.stock || 0);
          const next = ch.mode === 'set' ? Math.max(0, ch.quantity) : Math.max(0, prev + ch.quantity);
          return { ...v, stock: next };
        });
        if (touched) {
          const totalStock = nextVariants.reduce((sum: number, v: any) => sum + Number(v.stock || 0), 0);
          updated.push({ ...p, totalStock, variants: nextVariants, lastUpdated: Date.now() });
        }
      }
      if (updated.length) await db.products.bulkPut(updated);
    });
  } catch {
    /* ignore local stock mirror errors */
  }
}
