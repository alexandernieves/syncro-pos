"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, Loader2, MessageCircle, Package, Truck, XCircle } from "lucide-react";
import { formatQuantity, formatUSD, whatsappLink } from "@/lib/format";

type PublicOrder = {
  code: string;
  status: string;
  createdAt: string;
  customerName: string;
  deliveryMethod: "PICKUP" | "DELIVERY";
  address: string | null;
  subtotal: number;
  deliveryCost: number;
  total: number;
  rejectionReason: string | null;
  statusHistory: { status: string; at: string; note?: string }[] | null;
  storeName: string;
  storeSlug: string | null;
  storeWhatsapp: string | null;
  items: { productId: string | null; productName: string; variantName: string | null; image: string | null; quantity: number; price: number; subtotal: number }[];
};

const STATUS: Record<string, { label: string; description: string; icon: typeof Clock; className: string }> = {
  PENDIENTE: { label: "Recibido", description: "La tienda revisará tu pedido y te contactará para confirmarlo.", icon: Clock, className: "bg-amber-50 text-amber-700 border-amber-200" },
  APROBADO: { label: "Confirmado", description: "La tienda confirmó tu pedido y lo está preparando.", icon: CheckCircle2, className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  EN_CAMINO: { label: "En camino", description: "Tu pedido va en camino.", icon: Truck, className: "bg-blue-50 text-blue-700 border-blue-200" },
  ENTREGADO: { label: "Entregado", description: "¡Disfruta tu compra!", icon: Package, className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  RECHAZADO: { label: "No disponible", description: "La tienda no pudo procesar este pedido.", icon: XCircle, className: "bg-red-50 text-red-700 border-red-200" },
  CANCELADO: { label: "Cancelado", description: "Este pedido fue cancelado.", icon: XCircle, className: "bg-ink-100 text-ink-700 border-ink-200" },
};

export default function OrderStatusPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const searchParams = useSearchParams();
  const [phone, setPhone] = useState(searchParams.get("phone") || "");
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(searchParams.get("phone")));

  // State is only set after the request, so it can run from an effect.
  const lookup = useCallback(async (phoneToUse: string) => {
    if (!phoneToUse) return;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(code)}?phone=${encodeURIComponent(phoneToUse)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "No encontramos el pedido");
      setOrder(data);
      setError(null);
    } catch (e) {
      setOrder(null);
      setError(e instanceof Error ? e.message : "No encontramos el pedido");
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    const initial = searchParams.get("phone");
    // lookup only sets state after the request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initial) lookup(initial);
  }, [searchParams, lookup]);

  const status = order ? STATUS[order.status] ?? STATUS.PENDIENTE : null;

  return (
    <main className="min-h-screen bg-[#faf9f6] px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        <h1 className="text-2xl font-bold text-ink-900">Pedido {code.toUpperCase()}</h1>

        {!order && (
          <form
            onSubmit={(e) => { e.preventDefault(); setLoading(true); setError(null); lookup(phone); }}
            className="space-y-3 rounded-3xl border border-ink-200 bg-surface p-6 shadow-sm"
          >
            <label htmlFor="order-phone" className="block text-sm font-semibold text-ink-800">Escribe el teléfono que usaste en el pedido</label>
            <input id="order-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0414 123 4567" className="w-full rounded-xl border border-ink-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" disabled={loading || !phone} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-6 py-3 font-semibold text-white disabled:opacity-60">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />} Ver mi pedido
            </button>
          </form>
        )}

        {order && status && (
          <>
            <div className={`flex items-start gap-3 rounded-3xl border p-5 ${status.className}`}>
              <status.icon className="mt-0.5 h-6 w-6 shrink-0" />
              <div>
                <p className="font-bold">{status.label}</p>
                <p className="text-sm">{status.description}</p>
                {order.rejectionReason && <p className="mt-1 text-sm">Motivo: {order.rejectionReason}</p>}
              </div>
            </div>

            <section className="space-y-4 rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between text-sm">
                <span className="text-ink-500">Tienda</span>
                {order.storeSlug ? <Link href={`/tienda/${order.storeSlug}`} className="font-semibold text-ink-900 hover:text-brand-600">{order.storeName}</Link> : <span className="font-semibold">{order.storeName}</span>}
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-ink-500">Entrega</span>
                <span className="text-right text-ink-900">{order.deliveryMethod === "DELIVERY" ? `Delivery${order.address ? ` · ${order.address}` : ""}` : "Retiro en tienda"}</span>
              </div>
              <ul className="divide-y divide-ink-100 border-y border-ink-100">
                {order.items.map((item, i) => (
                  <li key={i} className="flex items-center gap-3 py-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-ink-200 bg-white">
                      {item.image && <img src={item.image} alt="" className="h-full w-full object-contain" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-sm font-medium text-ink-900">{item.productName}</p>
                      <p className="text-xs text-ink-500">{item.variantName ? `${item.variantName} · ` : ""}{formatQuantity(item.quantity, !Number.isInteger(item.quantity))} × {formatUSD(item.price)}</p>
                    </div>
                    <span className="text-sm font-semibold">{formatUSD(item.subtotal)}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between text-ink-600"><span>Subtotal</span><span>{formatUSD(order.subtotal)}</span></div>
                {order.deliveryMethod === "DELIVERY" && <div className="flex justify-between text-ink-600"><span>Delivery</span><span>{order.deliveryCost ? formatUSD(order.deliveryCost) : "Gratis / a convenir"}</span></div>}
                <div className="flex justify-between text-base font-bold text-ink-900"><span>Total a pagar al recibir</span><span>{formatUSD(order.total)}</span></div>
              </div>
            </section>

            {order.storeWhatsapp && (
              <a href={whatsappLink(order.storeWhatsapp, `Hola ${order.storeName}, te escribo por mi pedido ${order.code}.`)} target="_blank" rel="noopener noreferrer" className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-3 text-sm font-semibold text-white hover:brightness-95">
                <MessageCircle className="h-4 w-4" /> Escribir a la tienda
              </a>
            )}
          </>
        )}
      </div>
    </main>
  );
}
