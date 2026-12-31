"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { API_URL } from "@/lib/constants"
import { db } from "@/lib/db";
import { toast } from "sonner";

const API = API_URL;

export function useSync() {
  const [isOnline, setIsOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const pullInFlightRef = useRef<Promise<void> | null>(null);

  // Update online status
  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    setIsOnline(navigator.onLine);
    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, []);

  // Sync pending sales to server
  const syncPendingSales = useCallback(async () => {
    if (!navigator.onLine || syncing) return;
    
    const pending = await db.pendingSales
      .where("status")
      .equals("pending")
      .toArray();

    if (pending.length === 0) return;

    setSyncing(true);
    const token = localStorage.getItem("token");

    for (const sale of pending) {
      try {
        await db.pendingSales.update(sale.id!, { status: "syncing" });
        
        const res = await fetch(`${API}/sales`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify(sale.data)
        });

        if (res.ok) {
          await db.pendingSales.delete(sale.id!);
          console.log(`[Sync] Sale ${sale.id} synced successfully`);
        } else {
          const err = await res.json();
          await db.pendingSales.update(sale.id!, { 
            status: "pending", 
            errorMessage: err.message || "Server Error" 
          });
        }
      } catch (error) {
        await db.pendingSales.update(sale.id!, { status: "pending" });
        break; // Network error or something, stop queue
      }
    }
    setSyncing(false);
  }, [syncing]);

  // Sync data whenever status goes online
  useEffect(() => {
    if (isOnline) {
      syncPendingSales();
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

          // Update Local DB in one transaction
          await db.transaction("rw", [db.products, db.clients], async () => {
            const serverProductIds = products.map((p: any) => p.id);
            const serverClientIds = clients.map((c: any) => c.id);

            await Promise.all([
              db.products.where("id").noneOf(serverProductIds).delete(),
              db.clients.where("id").noneOf(serverClientIds).delete(),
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
    syncPendingSales, 
    pullRemoteData 
  };
}
