"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, MessageCircle, Minus, Plus, Store, Truck } from "lucide-react";
import {
  deliveryCostFor,
  type CheckoutDelivery,
  type CheckoutField,
  type CheckoutFormConfig,
  type CheckoutLine,
  type OrderResult,
} from "@/lib/checkout-form";
import { formatBs, formatQuantity, formatUSD, whatsappLink } from "@/lib/format";
import { BuyButton, UrgencyBadge } from "@/components/checkout/buy-button";

type CheckoutFormProps = {
  businessId: string;
  storeName: string;
  config: CheckoutFormConfig;
  delivery: CheckoutDelivery;
  lines: CheckoutLine[];
  source: "buy_now" | "cart";
  exchangeRate?: number;
  showHeader?: boolean;
  /** Lets the buyer change the quantity of a single product (buy now). */
  onQuantityChange?: (quantity: number) => void;
  maxQuantity?: number;
  onSuccess?: (result: OrderResult) => void;
  /** Prefilled values for a signed-in customer. */
  initialValues?: Record<string, string>;
};

const inputClass =
  "w-full rounded-xl border border-ink-300 bg-surface px-3.5 py-2.5 text-sm text-ink-900 outline-none transition-all placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";

const ADDRESS_FIELDS = new Set(["address", "city", "reference"]);

export function CheckoutForm({
  businessId, storeName, config, delivery, lines, source, exchangeRate = 0, showHeader = true,
  onQuantityChange, maxQuantity, onSuccess, initialValues,
}: CheckoutFormProps) {
  const [values, setValues] = useState<Record<string, string | boolean>>(initialValues ?? {});
  const [deliveryMethod, setDeliveryMethod] = useState<"PICKUP" | "DELIVERY">(delivery.pickupEnabled ? "PICKUP" : "DELIVERY");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderResult | null>(null);
  const [honeypot, setHoneypot] = useState("");

  const subtotal = useMemo(() => lines.reduce((sum, l) => sum + l.price * l.quantity, 0), [lines]);
  const deliveryCost = deliveryCostFor(delivery, subtotal, deliveryMethod);
  const total = subtotal + deliveryCost;
  const belowMinimum = delivery.minOrderAmount > 0 && subtotal < delivery.minOrderAmount;
  const showBs = exchangeRate > 1;
  const visibleFields = config.fields.filter(
    (f) => f.enabled && !(f.builtin && ADDRESS_FIELDS.has(f.builtin) && deliveryMethod === "PICKUP"),
  );
  const isRequired = (f: CheckoutField) => f.required || (deliveryMethod === "DELIVERY" && (f.builtin === "address" || f.builtin === "city"));

  const setValue = (id: string, value: string | boolean) => setValues((prev) => ({ ...prev, [id]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (belowMinimum || lines.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })),
          values,
          deliveryMethod,
          website: honeypot,
          source,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(Array.isArray(data.message) ? data.message.join(". ") : data.message || "No pudimos registrar tu pedido. Intenta de nuevo.");
        return;
      }
      setResult(data as OrderResult);
      onSuccess?.(data as OrderResult);
    } catch {
      setError("No hay conexión. Revisa tu internet e intenta de nuevo.");
    } finally {
      setSubmitting(false);
    }
  };

  if (result) return <OrderSuccess result={result} phone={String(values.phone || "")} storeName={storeName} />;


  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {showHeader && (
        <div>
          <h2 className="text-xl font-bold text-ink-900">{config.title}</h2>
          {config.subtitle && <p className="mt-1 text-sm text-ink-600">{config.subtitle}</p>}
        </div>
      )}

      {config.showSummary && (
        <div className="space-y-3 rounded-2xl bg-ink-50 p-4">
          {lines.map((line) => (
            <div key={line.variantId ?? line.productId} className="flex items-center gap-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-ink-200 bg-white">
                {line.image && <img src={line.image} alt="" className="h-full w-full object-contain" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 text-sm font-medium text-ink-900">{line.name}</p>
                <p className="text-xs text-ink-500">
                  {line.variantName ? `${line.variantName} · ` : ""}
                  {formatQuantity(line.quantity, Boolean(line.isWeighable))} × {formatUSD(line.price)}
                </p>
              </div>
              {onQuantityChange && config.showQuantity && lines.length === 1 ? (
                <div className="flex items-center rounded-full border border-ink-300 bg-white">
                  {(() => {
                    const step = line.isWeighable ? 0.5 : 1;
                    return (
                      <>
                        <button type="button" aria-label="Menos" disabled={line.quantity <= step} onClick={() => onQuantityChange(line.quantity - step)} className="p-1.5 text-ink-700 disabled:text-ink-300"><Minus className="h-3.5 w-3.5" /></button>
                        <span className="w-8 text-center text-sm font-semibold">{line.quantity}</span>
                        <button type="button" aria-label="Más" disabled={maxQuantity !== undefined && line.quantity + step > maxQuantity} onClick={() => onQuantityChange(line.quantity + step)} className="p-1.5 text-ink-700 disabled:text-ink-300"><Plus className="h-3.5 w-3.5" /></button>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <span className="text-sm font-semibold text-ink-900">{formatUSD(line.price * line.quantity)}</span>
              )}
            </div>
          ))}
          <div className="space-y-1 border-t border-ink-200 pt-3 text-sm">
            <div className="flex justify-between text-ink-600"><span>Subtotal</span><span>{formatUSD(subtotal)}</span></div>
            {deliveryMethod === "DELIVERY" && (
              <div className="flex justify-between text-ink-600">
                <span>Delivery</span>
                <span>{delivery.deliveryCostMode === "TO_AGREE" ? "A convenir" : deliveryCost === 0 ? "Gratis" : formatUSD(deliveryCost)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-bold text-ink-900">
              <span>Total a pagar al recibir</span>
              <span>{formatUSD(total)}</span>
            </div>
            {showBs && <p className="text-right text-xs text-ink-500">{formatBs(total, exchangeRate)}</p>}
          </div>
        </div>
      )}

      {belowMinimum && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          El pedido mínimo en {storeName} es de {formatUSD(delivery.minOrderAmount)}. Te faltan {formatUSD(delivery.minOrderAmount - subtotal)}.
        </p>
      )}

      {delivery.pickupEnabled && delivery.deliveryEnabled ? (
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-ink-800">¿Cómo quieres recibirlo?</legend>
          <div className="grid grid-cols-2 gap-2">
            {([
              ["PICKUP", "Retiro en tienda", "Gratis", Store],
              ["DELIVERY", "Delivery", delivery.deliveryCostMode === "TO_AGREE" ? "Costo a convenir" : deliveryCostFor(delivery, subtotal, "DELIVERY") === 0 ? "Gratis" : formatUSD(delivery.deliveryCost), Truck],
            ] as const).map(([method, label, hint, Icon]) => (
              <label key={method} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-all ${deliveryMethod === method ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/20" : "border-ink-300 hover:border-ink-500"}`}>
                <input type="radio" name="deliveryMethod" value={method} checked={deliveryMethod === method} onChange={() => setDeliveryMethod(method)} className="sr-only" />
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${deliveryMethod === method ? "text-brand-600" : "text-ink-500"}`} />
                <span>
                  <span className="block text-sm font-semibold text-ink-900">{label}</span>
                  <span className="block text-xs text-ink-500">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          {deliveryMethod === "PICKUP" && delivery.address && <p className="text-xs text-ink-500">Retiras en: {delivery.address}</p>}
          {deliveryMethod === "DELIVERY" && delivery.deliveryTime && <p className="text-xs text-ink-500">{delivery.deliveryTime}</p>}
        </fieldset>
      ) : (
        <p className="flex items-center gap-2 text-sm text-ink-600">
          {delivery.deliveryEnabled ? <Truck className="h-4 w-4 text-brand-500" /> : <Store className="h-4 w-4 text-brand-500" />}
          {delivery.deliveryEnabled ? "Esta tienda entrega a domicilio." : `Retiro en tienda${delivery.address ? `: ${delivery.address}` : ""}.`}
        </p>
      )}

      <div className="space-y-4">
        {visibleFields.map((field) => (
          <FieldInput key={field.id} field={field} required={isRequired(field)} value={values[field.id]} onChange={(v) => setValue(field.id, v)} />
        ))}
      </div>

      {/* Honeypot: hidden from people, bots fill it */}
      <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <UrgencyBadge text={config.urgencyText} />
      <BuyButton type="submit" config={config} disabled={belowMinimum || lines.length === 0} loading={submitting}>
        {submitting ? "Enviando pedido..." : `${config.submitLabel} · ${formatUSD(total)}`}
      </BuyButton>
      <p className="text-center text-xs text-ink-500">{config.buttonSubtext || "Pagas al recibir tu pedido. No necesitas crear una cuenta."}</p>
    </form>
  );
}

function FieldInput({ field, required, value, onChange }: {
  field: CheckoutField; required: boolean; value: string | boolean | undefined; onChange: (value: string | boolean) => void;
}) {
  const id = `checkout-${field.id}`;
  const label = (
    <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink-800">
      {field.label}
      {required ? <span className="text-brand-600"> *</span> : <span className="font-normal text-ink-400"> (opcional)</span>}
    </label>
  );
  const help = field.help ? <p className="mt-1 text-xs text-ink-500">{field.help}</p> : null;
  const text = typeof value === "string" ? value : "";

  if (field.type === "checkbox") {
    return (
      <div>
        <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-800">
          <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} required={required} className="mt-0.5 h-4 w-4 accent-brand-500" />
          <span>{field.label}{required && <span className="text-brand-600"> *</span>}</span>
        </label>
        {help}
      </div>
    );
  }
  if (field.type === "yesno") {
    return (
      <div>
        {label}
        <div className="flex gap-2">
          {[["si", "Sí"], ["no", "No"]].map(([v, l]) => (
            <button key={v} type="button" onClick={() => onChange(v)} className={`flex-1 rounded-xl border px-4 py-2 text-sm font-medium ${text === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-ink-300 text-ink-700"}`}>
              {l}
            </button>
          ))}
        </div>
        {help}
      </div>
    );
  }
  if (field.type === "select") {
    return (
      <div>
        {label}
        <select id={id} value={text} onChange={(e) => onChange(e.target.value)} required={required} className={inputClass}>
          <option value="">Selecciona una opción</option>
          {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        {help}
      </div>
    );
  }
  if (field.type === "textarea") {
    return (
      <div>
        {label}
        <textarea id={id} value={text} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} required={required} rows={2} className={inputClass} />
        {help}
      </div>
    );
  }
  const htmlType = field.type === "tel" ? "tel" : field.type === "email" ? "email" : field.type === "number" ? "number" : "text";
  const autoComplete = field.builtin === "name" ? "name" : field.builtin === "phone" ? "tel" : field.builtin === "email" ? "email" : field.builtin === "address" ? "street-address" : undefined;
  return (
    <div>
      {label}
      <input id={id} type={htmlType} inputMode={field.type === "tel" ? "tel" : undefined} autoComplete={autoComplete} value={text} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} required={required} className={inputClass} />
      {help}
    </div>
  );
}

function OrderSuccess({ result, phone, storeName }: { result: OrderResult; phone: string; storeName: string }) {
  const phoneDigits = phone.replace(/\D/g, "");
  return (
    <div className="space-y-5 text-center">
      <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" strokeWidth={1.6} />
      <div>
        <h2 className="text-xl font-bold text-ink-900">¡Pedido recibido!</h2>
        <p className="mt-1 text-sm text-ink-600">{result.successMessage}</p>
      </div>
      <div className="rounded-2xl bg-ink-50 p-4 text-left text-sm">
        <div className="flex justify-between"><span className="text-ink-500">Número de pedido</span><span className="font-bold text-ink-900">{result.code}</span></div>
        <div className="mt-1 flex justify-between"><span className="text-ink-500">Tienda</span><span className="text-ink-900">{storeName}</span></div>
        <div className="mt-1 flex justify-between"><span className="text-ink-500">Entrega</span><span className="text-ink-900">{result.deliveryMethod === "DELIVERY" ? "Delivery" : "Retiro en tienda"}</span></div>
        <div className="mt-1 flex justify-between"><span className="text-ink-500">Total a pagar al recibir</span><span className="font-bold text-ink-900">{formatUSD(result.total)}</span></div>
      </div>
      <div className="flex flex-col gap-2">
        {result.whatsappAfterOrder && result.storeWhatsapp && (
          <a
            href={whatsappLink(result.storeWhatsapp, `Hola ${storeName}, acabo de hacer el pedido ${result.code} en Syncro Shop por ${formatUSD(result.total)}.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-3 text-sm font-semibold text-white hover:brightness-95"
          >
            <MessageCircle className="h-4 w-4" /> Avisar a la tienda por WhatsApp
          </a>
        )}
        <Link href={`/pedido/${result.code}${phoneDigits ? `?phone=${phoneDigits}` : ""}`} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
          Ver el estado de mi pedido
        </Link>
      </div>
    </div>
  );
}
