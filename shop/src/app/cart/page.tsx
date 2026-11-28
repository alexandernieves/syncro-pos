"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Minus, Package, Plus, Store, Trash2 } from "lucide-react";
import { useCart, type CartItem } from "@/context/cart-context";
import { LottiePlayer } from "@/components/lottie-player";
import { emptyCartLottieAnimation } from "@/data/lottie-empty-cart";
import { formatQuantity, formatUSD } from "@/lib/format";

type StoreGroup = { businessId: string | null; storeName: string; items: CartItem[]; subtotal: number };

/** Each store approves and ships its own order, so the cart is checked out per store. */
function groupByStore(items: CartItem[]): StoreGroup[] {
  const groups = new Map<string, StoreGroup>();
  for (const item of items) {
    const key = item.businessId ?? "unknown";
    const group = groups.get(key) ?? { businessId: item.businessId ?? null, storeName: item.storeName ?? "Tienda", items: [], subtotal: 0 };
    group.items.push(item);
    group.subtotal += item.price * item.quantity;
    groups.set(key, group);
  }
  return [...groups.values()];
}

export default function CartPage() {
  const { items, totalPrice, setQuantity, removeLine, clearCart } = useCart();
  const groups = groupByStore(Object.values(items));

  return (
    <main className="min-h-screen bg-[#faf9f6] px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-8">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-600 transition hover:text-ink-900">
          <ArrowLeft className="h-4 w-4" /> Seguir comprando
        </Link>

        <div className="flex items-center justify-between border-b border-ink-200 pb-4">
          <h1 className="text-2xl font-extrabold text-ink-900 sm:text-3xl">Carrito de compras</h1>
          {groups.length > 0 && (
            <button type="button" onClick={clearCart} className="text-xs font-semibold text-red-500 hover:text-red-600 hover:underline">
              Vaciar carrito
            </button>
          )}
        </div>

        {groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center space-y-4 rounded-3xl border border-ink-200 bg-white p-10 text-center shadow-sm sm:p-14">
            <LottiePlayer animationData={emptyCartLottieAnimation} className="h-52 w-52 sm:h-60 sm:w-60" />
            <h2 className="text-xl font-extrabold text-ink-900 sm:text-2xl">Tu carrito está vacío</h2>
            <p className="max-w-sm text-sm leading-relaxed text-ink-600">Explora las tiendas de Syncro Shop y agrega los productos que quieras comprar.</p>
            <Link href="/" className="inline-flex items-center justify-center rounded-2xl bg-brand-500 px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-brand-600">
              Ver productos
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {groups.length > 1 && (
              <p className="rounded-2xl border border-ink-200 bg-white p-4 text-sm text-ink-600">
                Tienes productos de {groups.length} tiendas. Cada tienda prepara y entrega su propio pedido, así que finalizas la compra por separado.
              </p>
            )}

            {groups.map((group) => (
              <section key={group.businessId ?? "unknown"} className="overflow-hidden rounded-3xl border border-ink-200 bg-white shadow-sm">
                <header className="flex items-center gap-2 border-b border-ink-100 px-5 py-4">
                  <Store className="h-4 w-4 text-brand-500" />
                  <h2 className="font-bold text-ink-900">{group.storeName}</h2>
                  <span className="text-sm text-ink-500">· {group.items.length} {group.items.length === 1 ? "producto" : "productos"}</span>
                </header>

                <ul className="divide-y divide-ink-100">
                  {group.items.map((item) => {
                    const step = item.isWeighable ? 0.5 : 1;
                    return (
                      <li key={item.id} className="flex items-center gap-4 px-5 py-4">
                        <Link href={item.productId ? `/producto/${item.productId}` : "#"} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-ink-200 bg-white">
                          {item.image ? <img src={item.image} alt={item.title} className="h-full w-full object-contain" /> : <Package className="m-4 h-8 w-8 text-ink-300" />}
                        </Link>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 text-sm font-semibold text-ink-900">{item.title}</p>
                          <p className="text-xs text-ink-500">
                            {item.variantName ? `${item.variantName} · ` : ""}{formatUSD(item.price)}{item.isWeighable ? " / kg" : ""}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-ink-900 sm:hidden">{formatUSD(item.price * item.quantity)}</p>
                        </div>
                        <div className="flex items-center rounded-full border border-ink-300">
                          <button type="button" aria-label="Menos" onClick={() => setQuantity(item.id, item.quantity - step)} className="p-2 text-ink-700"><Minus className="h-3.5 w-3.5" /></button>
                          <span className="min-w-12 text-center text-sm font-semibold">{formatQuantity(item.quantity, Boolean(item.isWeighable))}</span>
                          <button type="button" aria-label="Más" disabled={item.maxQuantity !== undefined && item.quantity + step > item.maxQuantity} onClick={() => setQuantity(item.id, item.quantity + step)} className="p-2 text-ink-700 disabled:text-ink-300"><Plus className="h-3.5 w-3.5" /></button>
                        </div>
                        <p className="hidden w-20 text-right text-sm font-bold text-ink-900 sm:block">{formatUSD(item.price * item.quantity)}</p>
                        <button type="button" aria-label={`Quitar ${item.title}`} onClick={() => removeLine(item.id)} className="rounded-full p-2 text-ink-400 hover:bg-red-50 hover:text-red-500">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <footer className="flex flex-col gap-3 border-t border-ink-100 bg-ink-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-ink-600">
                    Subtotal <span className="text-lg font-bold text-ink-900">{formatUSD(group.subtotal)}</span>
                    <span className="block text-xs text-ink-500">El delivery se calcula al finalizar. Pagas al recibir.</span>
                  </p>
                  {group.businessId ? (
                    <Link href={`/checkout/${group.businessId}`} className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-500 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-600">
                      Finalizar compra{groups.length > 1 ? ` con ${group.storeName}` : ""} <ArrowRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <p className="text-xs text-red-600">Vuelve a agregar estos productos desde su página para poder comprarlos.</p>
                  )}
                </footer>
              </section>
            ))}

            {groups.length > 1 && (
              <p className="text-right text-sm text-ink-600">
                Total de todas las tiendas: <span className="font-bold text-ink-900">{formatUSD(totalPrice)}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
