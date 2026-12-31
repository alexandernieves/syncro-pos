"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { API_URL } from "@/lib/constants";
import { db, type PendingAction } from "@/lib/db";

const API = API_URL;

export function useSync() {
  const [isOnline, setIsOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const pullInFlightRef = useRef<Promise<void> | null>(null);
  const syncInFlightRef = useRef<boolean>(false);

  const refreshPendingCount = useCallback(async () => {
    try {
      const [salesCount, actionsCount] = await Promise.all([
        db.pendingSales.where("status").anyOf("pending", "syncing", "failed").count(),
        db.pendingActions.where("status").anyOf("pending", "syncing", "failed").count(),
      ]);
      setPendingCount(salesCount + actionsCount);
    } catch {
      /* ignore */
    }
  }, []);

  // Update online status
  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    setIsOnline(navigator.onLine);
    void refreshPendingCount();
    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, [refreshPendingCount]);

  /** Remaps offline temporary IDs inside queued sales/actions once the server assigns real UUIDs. */
  const remapOfflineClientId = async (tempId: string, realId: string) => {
    await db.transaction("rw", [db.clients, db.pendingSales], async () => {
      await db.clients.delete(tempId);
      const queuedSales = await db.pendingSales.toArray();
      for (const s of queuedSales) {
        if (s.data?.clientId === tempId) {
          await db.pendingSales.update(s.id!, { data: { ...s.data, clientId: realId } });
        }
      }
    });
  };

  const remapOfflineProductIds = async (
    tempProductId: string,
    tempVariantId: string | undefined,
    created: any,
  ) => {
    const realVariantId = created?.variants?.[0]?.id;
    await db.transaction("rw", [db.products, db.pendingActions, db.pendingSales], async () => {
      await db.products.delete(tempProductId);
      if (tempVariantId && realVariantId) {
        const actions = await db.pendingActions.toArray();
        for (const a of actions) {
          if (a.payload?.variantId === tempVariantId) {
            await db.pendingActions.update(a.id!, { payload: { ...a.payload, variantId: realVariantId } });
          } else if (Array.isArray(a.payload?.items)) {
            let changed = false;
            const nextItems = a.payload.items.map((it: any) => {
              if (it?.variantId === tempVariantId) {
                changed = true;
                return { ...it, variantId: realVariantId };
              }
              return it;
            });
            if (changed) await db.pendingActions.update(a.id!, { payload: { ...a.payload, items: nextItems } });
          }
        }
        const sales = await db.pendingSales.toArray();
        for (const s of sales) {
          if (!Array.isArray(s.data?.items)) continue;
          let changed = false;
          const nextItems = s.data.items.map((it: any) => {
            if (it?.variantId === tempVariantId) {
              changed = true;
              return { ...it, variantId: realVariantId };
            }
            return it;
          });
          if (changed) await db.pendingSales.update(s.id!, { data: { ...s.data, items: nextItems } });
        }
      }
    });
  };

  const syncSingleAction = async (action: PendingAction, token: string): Promise<"ok" | "retry" | "drop"> => {
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const { kind, payload, localRefId } = action;

    if (kind === "CREATE_CLIENT") {
      const res = await fetch(`${API}/clients`, { method: "POST", headers, body: JSON.stringify(payload) });
      if (res.ok) {
        const created = await res.json();
        await db.clients.put({
          id: created.id,
          name: created.name,
          documentId: created.documentId,
          phone: created.phone || null,
          email: created.email || null,
          walletBalance: created.walletBalance || 0,
          creditLimit: created.creditLimit || 0,
          currentDebt: created.currentDebt || 0,
          hasAccount: created.hasAccount || false,
          isSuspended: created.isSuspended || false,
        });
        if (localRefId && created.id) await remapOfflineClientId(localRefId, created.id);
        return "ok";
      }
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "CREATE_PRODUCT") {
      const res = await fetch(`${API}/products/quick-create`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: payload.name,
          price: payload.price,
          stock: payload.stock,
          barcodes: payload.barcodes || [],
        }),
      });
      if (res.ok) {
        const created = await res.json().catch(() => null);
        if (localRefId && created) {
          await remapOfflineProductIds(localRefId, payload.tempVariantId, created);
        }
        return "ok";
      }
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "CREATE_CATEGORY") {
      const res = await fetch(`${API}/categories`, { method: "POST", headers, body: JSON.stringify(payload) });
      if (res.ok) return "ok";
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "CREATE_SUPPLIER") {
      const res = await fetch(`${API}/suppliers`, { method: "POST", headers, body: JSON.stringify(payload) });
      if (res.ok) return "ok";
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "LINK_BARCODE") {
      const res = await fetch(`${API}/products/variants/${payload.variantId}/barcodes`, {
        method: "POST",
        headers,
        body: JSON.stringify({ barcode: payload.barcode }),
      });
      if (res.ok || res.status === 400 || res.status === 409) return "ok";
      return "retry";
    }

    if (kind === "INVENTORY_RESTOCK_BULK") {
      const res = await fetch(`${API}/inventory/restock-bulk`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) return "ok";
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "INVENTORY_RECONCILE") {
      const res = await fetch(`${API}/inventory/reconcile`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) return "ok";
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    if (kind === "GENERIC_REQUEST") {
      const res = await fetch(`${API}${payload.path}`, {
        method: payload.method || "POST",
        headers,
        body: payload.body !== undefined ? JSON.stringify(payload.body) : undefined,
      });
      if (res.ok) return "ok";
      if (res.status >= 400 && res.status < 500) return "drop";
      return "retry";
    }

    return "drop";
  };

  // Sync queued mutations + pending sales to server in order
  const syncPendingSales = useCallback(async () => {
    if (!navigator.onLine || syncInFlightRef.current) return;

    const token = localStorage.getItem("token");
    if (!token) return;

    syncInFlightRef.current = true;
    setSyncing(true);
    let syncedAnything = false;

    try {
      // 1. Drain pending actions (clients, products, barcode links, stock adjustments) first
      const actions = await db.pendingActions.where("status").anyOf("pending", "syncing").sortBy("createdAt");
      for (const action of actions) {
        try {
          await db.pendingActions.update(action.id!, { status: "syncing" });
          const outcome = await syncSingleAction(action, token);
          if (outcome === "ok" || outcome === "drop") {
            await db.pendingActions.delete(action.id!);
            if (outcome === "ok") syncedAnything = true;
          } else {
            await db.pendingActions.update(action.id!, { status: "pending" });
            break;
          }
        } catch {
          await db.pendingActions.update(action.id!, { status: "pending" });
          break;
        }
      }

      // 2. Drain pending sales
      const pending = await db.pendingSales.where("status").anyOf("pending", "syncing").sortBy("createdAt");
      for (const sale of pending) {
        try {
          await db.pendingSales.update(sale.id!, { status: "syncing" });

          const res = await fetch(`${API}/sales`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(sale.data),
          });

          if (res.ok) {
            await db.pendingSales.delete(sale.id!);
            syncedAnything = true;
          } else {
            const err = await res.json().catch(() => ({}));
            await db.pendingSales.update(sale.id!, {
              status: res.status >= 400 && res.status < 500 ? "failed" : "pending",
              errorMessage: err.message || "Server Error",
            });
          }
        } catch {
          await db.pendingSales.update(sale.id!, { status: "pending" });
          break;
        }
      }

      if (syncedAnything) {
        window.dispatchEvent(new Event("nubi:data-changed"));
      }
    } finally {
      syncInFlightRef.current = false;
      setSyncing(false);
      await refreshPendingCount();
    }
  }, [refreshPendingCount]);

  // Sync data whenever status goes online
  useEffect(() => {
    if (isOnline) {
      void syncPendingSales();
    }
  }, [isOnline, syncPendingSales]);

  // Function to perform a "fresh" pull of products and clients (deduplicated + timeout-safe for slow connections)
  const pullRemoteData = useCallback(async (forcedBranchId?: string | null) => {
    if (pullInFlightRef.current) return pullInFlightRef.current;

    const run = (async () => {
      const token = localStorage.getItem("token");
      if (!token || !navigator.onLine) return;

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 20000);
      try {
        let currentBranchId = localStorage.getItem("currentBranchId") || "";
        if (forcedBranchId !== undefined) {
          currentBranchId = forcedBranchId || "";
        }

        const pUrl = currentBranchId ? `${API}/products?branchId=${currentBranchId}` : `${API}/products`;

        const [pRes, cRes] = await Promise.all([
          fetch(pUrl, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }),
          fetch(`${API}/clients`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }),
        ]);

        if (pRes.ok && cRes.ok) {
          const [products, clients] = await Promise.all([pRes.json(), cRes.json()]);

          await db.transaction("rw", [db.products, db.clients], async () => {
            // Preserve unsynced offline records while pruning deleted server records
            const serverProductIds = products.map((p: any) => p.id);
            const serverClientIds = clients.map((c: any) => c.id);

            await Promise.all([
              db.products.filter((p) => !p.id.startsWith("offline-prod-") && !serverProductIds.includes(p.id)).delete(),
              db.clients.filter((c) => !c.id.startsWith("offline-client-") && !serverClientIds.includes(c.id)).delete(),
              db.products.bulkPut(products.map((p: any) => ({
                id: p.id,
                name: p.name,
                totalStock: p.totalStock,
                image: p.image,
                isPublishedOnSyncroShop: p.isPublishedOnSyncroShop || false,
                isFeaturedOnSyncroShop: p.isFeaturedOnSyncroShop || false,
                syncroShopBranchId: p.syncroShopBranchId || null,
                syncroShopBranchName: p.syncroShopBranch?.name || null,
                description: p.description || "",
                categoryId: p.categoryId || null,
                supplierId: p.supplierId || null,
                isWeighable: p.isWeighable || false,
                specifications: p.specifications || [],
                categoryName: p.category?.name,
                category: p.category ? { id: p.category.id, name: p.category.name } : undefined,
                variants: p.variants || [],
                lastUpdated: Date.now(),
              }))),
              db.clients.bulkPut(clients.map((c: any) => ({
                id: c.id,
                name: c.name,
                documentId: c.documentId,
                phone: c.phone || null,
                email: c.email || null,
                walletBalance: c.walletBalance || 0,
                creditLimit: c.creditLimit || 0,
                currentDebt: c.currentDebt || 0,
                hasAccount: c.hasAccount || false,
                isSuspended: c.isSuspended || false,
              }))),
            ]);
          });
        }
      } catch (e) {
        console.error("[Sync] Error pulling data:", e);
      } finally {
        window.clearTimeout(timeout);
        pullInFlightRef.current = null;
      }
    })();

    pullInFlightRef.current = run;
    return run;
  }, []);

  return {
    isOnline,
    syncing,
    pendingCount,
    refreshPendingCount,
    syncPendingSales,
    pullRemoteData,
  };
}
