"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, MessageCircle, Minus, PhoneCall, Plus, ShieldCheck, Store, Truck } from "lucide-react";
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
import { GpsLocationPicker } from "@/components/checkout/gps-location-picker";

type CheckoutFormProps = {
  businessId: string;
  storeName: string;
  config: CheckoutFormConfig;
  delivery: CheckoutDelivery;
  lines: CheckoutLine[];
  source: "buy_now" | "cart";
  exchangeRate?: number;
  showHeader?: boolean;
  onQuantityChange?: (quantity: number) => void;
  maxQuantity?: number;
  onSuccess?: (result: OrderResult) => void;
  initialValues?: Record<string, string>;
};

// 16px (text-base) on mobile prevents iOS Safari auto-zoom on input focus
const inputClass =
  "w-full rounded-xl border border-ink-300 bg-surface px-3.5 py-3 text-base sm:py-2.5 sm:text-sm text-ink-900 outline-none transition-all placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";

const ADDRESS_FIELDS = new Set(["address", "city", "reference"]);

const CONTACT_PREFS = [
  { id: "Llámenme ahora", label: "Llámenme ya", icon: PhoneCall },
  { id: "Confirmar por WhatsApp", label: "Solo WhatsApp", icon: MessageCircle },
  { id: "Llamar en la tarde", label: "En la tarde", icon: Clock },
] as const;

export function CheckoutForm({
  businessId, storeName, config, delivery, lines, source, exchangeRate = 0, showHeader = true,
  onQuantityChange, maxQuantity, onSuccess, initialValues,
}: CheckoutFormProps) {
  const [values, setValues] = useState<Record<string, string | boolean>>(initialValues ?? {});
  const [deliveryMethod, setDeliveryMethod] = useState<"PICKUP" | "DELIVERY">(
    delivery.deliveryEnabled ? "DELIVERY" : "PICKUP",
  );
  const [contactPref, setContactPref] = useState<string>("Llámenme ahora");
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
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
  const isRequired = (f: CheckoutField) =>
    f.required || (deliveryMethod === "DELIVERY" && (f.builtin === "address" || f.builtin === "city"));

  const setValue = (id: string, value: string | boolean) => setValues((prev) => ({ ...prev, [id]: value }));

  const handleGpsChange = (
    coords: { lat: number; lng: number } | null,
    resolved?: { address?: string; city?: string },
  ) => {
    setGpsCoords(coords);
    if (resolved) {
      const addrField = config.fields.find((f) => f.builtin === "address");
      const cityField = config.fields.find((f) => f.builtin === "city");
      setValues((prev) => ({
        ...prev,
        ...(addrField && resolved.address && !String(prev[addrField.id] || "").trim()
          ? { [addrField.id]: resolved.address }
          : {}),
        ...(cityField && resolved.city && !String(prev[cityField.id] || "").trim()
          ? { [cityField.id]: resolved.city }
          : {}),
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (belowMinimum || lines.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const payloadValues: Record<string, string | boolean | number> = {
        ...values,
        _contactPref: contactPref,
        ...(gpsCoords ? { _gpsLat: gpsCoords.lat, _gpsLng: gpsCoords.lng } : {}),
      };
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })),
          values: payloadValues,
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

  if (result) {
    const phoneField = config.fields.find((f) => f.builtin === "phone");
    const phoneVal = String((phoneField ? values[phoneField.id] : values.phone) || "");
    return <OrderSuccess result={result} phone={phoneVal} storeName={storeName} contactPref={contactPref} />;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {showHeader && (
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Sin tarjeta · Pagas solo al recibir
          </div>
          <h2 className="text-xl font-extrabold text-ink-900">{config.title || "Completa tu pedido"}</h2>
          {config.subtitle && <p className="text-xs sm:text-sm text-ink-600">{config.subtitle}</p>}
        </div>
      )}

      {config.showSummary && (
        <div className="space-y-3 rounded-2xl border border-ink-200/80 bg-ink-50/80 p-3.5">
          {lines.map((line) => (
            <div key={line.variantId ?? line.productId} className="flex items-center gap-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-ink-200 bg-white">
                {line.image && <img src={line.image} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 text-sm font-bold text-ink-900">{line.name}</p>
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
                        <button type="button" aria-label="Menos" disabled={line.quantity <= step} onClick={() => onQuantityChange(line.quantity - step)} className="p-2 text-ink-700 disabled:text-ink-300"><Minus className="h-3.5 w-3.5" /></button>
                        <span className="w-7 text-center text-sm font-bold">{line.quantity}</span>
                        <button type="button" aria-label="Más" disabled={maxQuantity !== undefined && line.quantity + step > maxQuantity} onClick={() => onQuantityChange(line.quantity + step)} className="p-2 text-ink-700 disabled:text-ink-300"><Plus className="h-3.5 w-3.5" /></button>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <span className="text-sm font-bold text-ink-900">{formatUSD(line.price * line.quantity)}</span>
              )}
            </div>
          ))}
          <div className="space-y-1 border-t border-ink-200 pt-2.5 text-sm">
            <div className="flex justify-between text-xs text-ink-600"><span>Subtotal</span><span>{formatUSD(subtotal)}</span></div>
            {deliveryMethod === "DELIVERY" && (
              <div className="flex justify-between text-xs text-ink-600">
                <span>Delivery</span>
                <span className="font-semibold text-emerald-700">
                  {delivery.deliveryCostMode === "TO_AGREE" ? "A convenir" : deliveryCost === 0 ? "Gratis" : formatUSD(deliveryCost)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-black text-ink-900">
              <span>Total a pagar al recibir</span>
              <span className="text-brand-600">{formatUSD(total)}</span>
            </div>
            {showBs && <p className="text-right text-xs text-ink-500">{formatBs(total, exchangeRate)} (BCV)</p>}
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
          <legend className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-500">¿Cómo quieres recibirlo?</legend>
          <div className="grid grid-cols-2 gap-2">
            {([
              ["DELIVERY", "Delivery", delivery.deliveryCostMode === "TO_AGREE" ? "A convenir" : deliveryCostFor(delivery, subtotal, "DELIVERY") === 0 ? "Gratis" : formatUSD(delivery.deliveryCost), Truck],
              ["PICKUP", "Retiro en tienda", "Gratis", Store],
            ] as const).map(([method, label, hint, Icon]) => (
              <label key={method} className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 transition-all ${deliveryMethod === method ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/20" : "border-ink-200 bg-white hover:border-ink-400"}`}>
                <input type="radio" name="deliveryMethod" value={method} checked={deliveryMethod === method} onChange={() => setDeliveryMethod(method)} className="sr-only" />
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${deliveryMethod === method ? "text-brand-600" : "text-ink-400"}`} />
                <span>
                  <span className="block text-sm font-bold text-ink-900">{label}</span>
                  <span className="block text-[11px] font-medium text-ink-500">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          {deliveryMethod === "PICKUP" && delivery.address && <p className="text-xs text-ink-500">Retiras en: {delivery.address}</p>}
          {deliveryMethod === "DELIVERY" && delivery.deliveryTime && <p className="text-xs text-ink-500">{delivery.deliveryTime}</p>}
        </fieldset>
      ) : (
        <p className="flex items-center gap-2 text-xs font-semibold text-ink-600">
          {delivery.deliveryEnabled ? <Truck className="h-4 w-4 text-brand-500" /> : <Store className="h-4 w-4 text-brand-500" />}
          {delivery.deliveryEnabled ? "Esta tienda entrega a domicilio." : `Retiro en tienda${delivery.address ? `: ${delivery.address}` : ""}.`}
        </p>
      )}

      {/* 1-Tap Contact Preference for Call Center */}
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-wider text-ink-500">¿Cómo prefieres confirmar?</p>
        <div className="grid grid-cols-3 gap-1.5">
          {CONTACT_PREFS.map(({ id, label, icon: Icon }) => {
            const active = contactPref === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setContactPref(id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-bold transition active:scale-95 ${
                  active
                    ? "border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500/20"
                    : "border-ink-200 bg-white text-ink-600 hover:border-ink-300"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? "text-brand-600" : "text-ink-400"}`} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1-Tap Optional GPS Map for Delivery */}
      {deliveryMethod === "DELIVERY" && (
        <GpsLocationPicker coords={gpsCoords} onChange={handleGpsChange} />
      )}

      <div className="space-y-3.5">
        {visibleFields.map((field) => (
          <FieldInput key={field.id} field={field} required={isRequired(field)} value={values[field.id]} onChange={(v) => setValue(field.id, v)} />
        ))}
      </div>

      {/* Honeypot: hidden from people, bots fill it */}
      <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <UrgencyBadge text={config.urgencyText} />
      <BuyButton type="submit" config={config} disabled={belowMinimum || lines.length === 0} loading={submitting}>
        {submitting ? "Confirmando pedido..." : `${config.submitLabel || "CONFIRMAR MI PEDIDO"} · ${formatUSD(total)}`}
      </BuyButton>
      <p className="text-center text-xs text-ink-500">
        {config.buttonSubtext || "No pagas nada ahora · Te contactamos para confirmar tu entrega."}
      </p>
    </form>
  );
}

function FieldInput({ field, required, value, onChange }: {
  field: CheckoutField; required: boolean; value: string | boolean | undefined; onChange: (value: string | boolean) => void;
}) {
  const id = `checkout-${field.id}`;
  const label = (
    <label htmlFor={id} className="mb-1 block text-xs font-bold text-ink-800">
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
            <button key={v} type="button" onClick={() => onChange(v)} className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-semibold ${text === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-ink-300 text-ink-700"}`}>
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
  const isPhoneField = field.type === "tel" || field.builtin === "phone";
  if (isPhoneField) {
    return (
      <div>
        {label}
        <div className="flex items-stretch overflow-hidden rounded-xl border border-[#d6cfc2] bg-surface transition-all focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
          <div className="flex shrink-0 items-center gap-1.5 border-r border-[#d6cfc2] bg-[#f6efe4] px-3 text-sm font-extrabold text-ink-900 select-none">
            <svg viewBox="0 0 32 32" className="h-4 w-4 shrink-0 fill-[#25D366]" aria-hidden="true">
              <path d="M16.004 2.667C8.64 2.667 2.667 8.64 2.667 16c0 2.353.614 4.651 1.78 6.677L2.667 29.333l6.827-1.789A13.27 13.27 0 0 0 16.004 29.333C23.368 29.333 29.333 23.364 29.333 16c0-7.36-5.965-13.333-13.329-13.333zm7.768 18.841c-.324.912-1.894 1.741-2.611 1.852-.667.101-1.512.144-2.441-.153-.563-.18-1.287-.419-2.212-.819-3.892-1.682-6.433-5.611-6.628-5.871-.194-.26-1.584-2.108-1.584-4.021s1.001-2.852 1.357-3.241c.356-.389.777-.487 1.036-.487.259 0 .519.003.745.013.239.011.56-.091.876.668.324.778 1.101 2.692 1.199 2.887.097.194.162.421.032.681-.13.259-.194.421-.389.648-.194.227-.409.508-.583.681-.194.194-.396.405-.17.794.227.389 1.008 1.662 2.164 2.692 1.487 1.326 2.741 1.737 3.13 1.931.389.194.616.162.842-.097.227-.259.972-1.135 1.231-1.524.259-.389.519-.324.875-.194.356.13 2.268 1.07 2.657 1.264.389.194.648.292.745.454.097.162.097.94-.227 1.852z" />
            </svg>
            <span>+58</span>
          </div>
          <input
            id={id}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={text}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder || "412 123 4567"}
            required={required}
            className="min-w-0 flex-1 bg-transparent px-3.5 py-3 text-base sm:py-2.5 sm:text-sm text-ink-900 outline-none placeholder:text-ink-400"
          />
        </div>
        {help}
      </div>
    );
  }
  const htmlType = field.type === "email" ? "email" : field.type === "number" ? "number" : "text";
  const autoComplete = field.builtin === "name" ? "name" : field.builtin === "email" ? "email" : field.builtin === "address" ? "street-address" : undefined;
  return (
    <div>
      {label}
      <input
        id={id}
        type={htmlType}
        inputMode={field.type === "number" ? "decimal" : undefined}
        autoComplete={autoComplete}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        required={required}
        className={inputClass}
      />
      {help}
    </div>
  );
}

function OrderSuccess({ result, phone, storeName, contactPref }: { result: OrderResult; phone: string; storeName: string; contactPref: string }) {
  const phoneDigits = phone.replace(/\D/g, "");
  return (
    <div className="space-y-5 py-2 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
        <CheckCircle2 className="h-10 w-10" strokeWidth={2} />
      </div>
      <div>
        <h2 className="text-2xl font-black text-ink-900">¡Pedido recibido!</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
          {phone
            ? `Nuestro equipo te contactará pronto al ${phone} (${contactPref}) para confirmar tu envío.`
            : result.successMessage}
        </p>
      </div>
      <div className="rounded-2xl border border-ink-200 bg-ink-50 p-4 text-left text-sm space-y-1.5">
        <div className="flex justify-between"><span className="text-ink-500">Código</span><span className="font-extrabold text-ink-900">{result.code}</span></div>
        <div className="flex justify-between"><span className="text-ink-500">Tienda</span><span className="font-semibold text-ink-900">{storeName}</span></div>
        <div className="flex justify-between"><span className="text-ink-500">Entrega</span><span className="text-ink-900">{result.deliveryMethod === "DELIVERY" ? "Delivery" : "Retiro en tienda"}</span></div>
        <div className="flex justify-between border-t border-ink-200 pt-2"><span className="font-semibold text-ink-700">Total al recibir</span><span className="text-base font-black text-emerald-700">{formatUSD(result.total)}</span></div>
      </div>
      <div className="flex flex-col gap-2.5">
        {result.whatsappAfterOrder && result.storeWhatsapp && (
          <a
            href={whatsappLink(result.storeWhatsapp, `Hola ${storeName}, acabo de hacer el pedido ${result.code} en Syncro Shop por ${formatUSD(result.total)} (${contactPref}).`)}
            target="_blank"
            rel="noopener noreferrer"
            className="ss-anim-shine inline-flex items-center justify-center gap-2 rounded-xl border-b-[4px] border-[#189445] bg-[#25D366] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:brightness-95 active:translate-y-[2px] active:border-b-[2px]"
          >
            <MessageCircle className="h-4 w-4" /> Confirmar ahora por WhatsApp
          </a>
        )}
        <Link href={`/pedido/${result.code}${phoneDigits ? `?phone=${phoneDigits}` : ""}`} className="py-1 text-sm font-bold text-brand-600 hover:text-brand-700">
          Ver estado de mi pedido →
        </Link>
      </div>
    </div>
  );
}
