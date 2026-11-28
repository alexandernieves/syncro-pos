"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { CatalogCard } from "@/lib/catalog";

type FavoritesContextType = {
  favorites: CatalogCard[];
  count: number;
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (product: CatalogCard) => void;
  removeFavorite: (productId: string) => void;
  clearFavorites: () => void;
};

const STORAGE_KEY = "syncro-shop-favorites-v1";
const FavoritesContext = createContext<FavoritesContextType | undefined>(undefined);

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const [favorites, setFavorites] = useState<CatalogCard[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time load from browser storage
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      // Storage unavailable
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      // Storage unavailable
    }
  }, [favorites, hydrated]);

  const isFavorite = (productId: string) => favorites.some((p) => p.id === productId);

  const toggleFavorite = (product: CatalogCard) => {
    setFavorites((prev) => {
      if (prev.some((p) => p.id === product.id)) {
        return prev.filter((p) => p.id !== product.id);
      }
      return [product, ...prev].slice(0, 60);
    });
  };

  const removeFavorite = (productId: string) => {
    setFavorites((prev) => prev.filter((p) => p.id !== productId));
  };

  const clearFavorites = () => setFavorites([]);

  return (
    <FavoritesContext.Provider
      value={{
        favorites,
        count: favorites.length,
        isFavorite,
        toggleFavorite,
        removeFavorite,
        clearFavorites,
      }}
    >
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error("useFavorites must be used within FavoritesProvider");
  return ctx;
}

