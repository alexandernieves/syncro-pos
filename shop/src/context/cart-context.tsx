"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

/**
 * One cart line. `id` is the line key: the variant id when the product was
 * added from its detail page, or the product id when added from a card (the
 * server then uses the first visible variant).
 */
export type CartItem = {
  id: string;
  title: string;
  price: number;
  image?: string;
  quantity: number;
  productId?: string;
  variantId?: string;
  variantName?: string;
  businessId?: string;
  storeName?: string;
  /** Stock available at the publication branch when the item was added. */
  maxQuantity?: number;
  /** Sold by weight: quantity accepts decimals. */
  isWeighable?: boolean;
};

type AddableItem = Omit<CartItem, "quantity"> & { quantity?: number };

type CartContextType = {
  items: Record<string, CartItem>;
  totalCount: number;
  totalPrice: number;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  toggleCart: () => void;
  /** Adds `item.quantity` (default 1) units to the line. */
  addItem: (item: AddableItem, autoOpen?: boolean) => void;
  /** Removes one unit; the line disappears at zero. */
  removeItem: (id: string) => void;
  setQuantity: (id: string, quantity: number) => void;
  removeLine: (id: string) => void;
  getItemQuantity: (id: string) => number;
  clearCart: () => void;
};

const STORAGE_KEY = "syncro-shop-cart";
const CartContext = createContext<CartContextType | undefined>(undefined);

function clampQuantity(quantity: number, item: Pick<CartItem, "maxQuantity" | "isWeighable">) {
  const rounded = item.isWeighable ? Math.round(quantity * 100) / 100 : Math.round(quantity);
  const max = item.maxQuantity !== undefined && item.maxQuantity > 0 ? item.maxQuantity : Infinity;
  return Math.max(0, Math.min(rounded, max));
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Record<string, CartItem>>({});
  const [hydrated, setHydrated] = useState(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);

  // Guest carts live in the browser so they survive reloads. Read after mount:
  // the server render has no access to localStorage.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time load from browser storage
      if (saved) setItems(JSON.parse(saved));
    } catch {
      // Storage unavailable: start with an empty cart.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Storage unavailable: the cart still works for this visit.
    }
  }, [items, hydrated]);

  const openCart = () => setIsOpen(true);
  const closeCart = () => setIsOpen(false);
  const toggleCart = () => setIsOpen((prev) => !prev);

  const addItem = (item: AddableItem, autoOpen = true) => {
    const { quantity: addQuantity = 1, ...line } = item;
    setItems((prev) => {
      const existing = prev[line.id];
      const merged = { ...existing, ...line };
      const quantity = clampQuantity((existing?.quantity || 0) + addQuantity, merged);
      if (quantity <= 0) return prev;
      return { ...prev, [line.id]: { ...merged, quantity } };
    });
    if (autoOpen) setIsOpen(true);
  };

  const setQuantity = (id: string, quantity: number) => {
    setItems((prev) => {
      const existing = prev[id];
      if (!existing) return prev;
      const next = clampQuantity(quantity, existing);
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: { ...existing, quantity: next } };
    });
  };

  const removeItem = (id: string) => {
    const existing = items[id];
    if (!existing) return;
    setQuantity(id, existing.quantity - 1);
  };

  const removeLine = (id: string) => {
    setItems((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const getItemQuantity = (id: string) => items[id]?.quantity || 0;
  const clearCart = () => setItems({});

  // Weighed products count as one item, not as kilos.
  const totalCount = Object.values(items).reduce((sum, item) => sum + (item.isWeighable ? 1 : item.quantity), 0);
  const totalPrice = Object.values(items).reduce((sum, item) => sum + item.price * item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        totalCount,
        totalPrice,
        isOpen,
        openCart,
        closeCart,
        toggleCart,
        addItem,
        removeItem,
        setQuantity,
        removeLine,
        getItemQuantity,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
