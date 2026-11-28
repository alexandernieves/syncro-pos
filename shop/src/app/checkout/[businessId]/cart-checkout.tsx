"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import type { CheckoutLine, PublicCheckout } from "@/lib/checkout-form";

type CartCheckoutProps = {
  businessId: string;
  storeName: string;
  checkout: PublicCheckout;
  exchangeRate: number;
  initialValues?: Record<string, string>;
};

/** Checkout of the cart lines that belong to one store. */
export function CartCheckout({ businessId, storeName, checkout, exchangeRate, initialValues }: CartCheckoutProps) {
  const { items, removeLine } = useCart();
  const [hydrated, setHydrated] = useState(false);
  const [placed, setPlaced] = useState(false);
  // The cart lives in localStorage: wait for the browser before deciding it is empty.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- mount flag
  useEffect(() => setHydrated(true), []);

  const storeItems = useMemo(() => Object.values(items).filter((i) => i.businessId === businessId), [items, businessId]);
  // Freeze the lines once the order is placed so the summary survives clearing the cart.
  const [placedLines, setPlacedLines] = useState<CheckoutLine[] | null>(null);
  const lines: CheckoutLine[] = placedLines ?? storeItems.map((i) => ({
    productId: i.productId ?? i.id,
    variantId: i.variantId,
    name: i.title,
    variantName: i.variantName,
    image: i.image,
    price: i.price,
    quantity: i.quantity,
    isWeighable: i.isWeighable,
  }));

  return (
    <main className="min-h-screen bg-[#faf9f6] px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        {!placed && (
          <Link href="/cart" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft className="h-4 w-4" /> Volver al carrito
          </Link>
        )}
        <div className="rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm md:p-8">
          {!placed && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">Pedido a {storeName}</p>}
          {!hydrated ? (
            <div className="h-64 animate-pulse rounded-2xl bg-ink-100" />
          ) : lines.length === 0 ? (
            <div className="space-y-3 py-8 text-center">
              <p className="font-semibold text-ink-900">No tienes productos de {storeName} en el carrito.</p>
              <Link href="/cart" className="text-sm font-semibold text-brand-600">Ir al carrito</Link>
            </div>
          ) : (
            <CheckoutForm
              businessId={businessId}
              storeName={storeName}
              config={checkout.form}
              delivery={checkout.delivery}
              lines={lines}
              source="cart"
              exchangeRate={exchangeRate}
              initialValues={initialValues}
              onSuccess={() => {
                setPlacedLines(lines);
                setPlaced(true);
                storeItems.forEach((i) => removeLine(i.id));
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}
