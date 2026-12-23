import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { toPng } from "html-to-image";
import { InvoiceDocument } from "@/components/invoice/invoice-document";
import { API_URL } from "@/lib/constants";
import type { InvoiceDesign } from "./design";
import { type InvoiceBusiness, type InvoiceData, PAYMENT_LABELS, invoiceNumber, paymentAmountLabel } from "./types";

const IMAGE_LAYOUT: Record<InvoiceDesign["paper"], { width: number; padding: number }> = {
  "80": { width: 380, padding: 20 },
  "58": { width: 300, padding: 16 },
  a4: { width: 820, padding: 40 },
};

const TRANSPARENT_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** Renders the invoice off screen, in color, and returns it as a PNG data URL. */
export async function renderInvoiceImage(data: InvoiceData, design: InvoiceDesign, business: InvoiceBusiness) {
  const { width, padding } = IMAGE_LAYOUT[design.paper];
  const host = document.createElement("div");
  // Off screen wrapper; the capture is of the inner page so the offset isn't copied
  host.style.cssText = "position:fixed;left:-10000px;top:0;";
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        <div data-paper style={{ width, padding, background: "#fff" }}>
          <InvoiceDocument data={data} design={design} business={business} ink="color" />
        </div>,
      ),
    );
    const page = host.firstElementChild as HTMLElement;
    await Promise.all(
      Array.from(page.querySelectorAll("img")).map((img) =>
        img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 3000); }),
      ),
    );
    // A logo that can't be read (another domain without CORS) is left out instead of failing
    return await toPng(page, { pixelRatio: 2, backgroundColor: "#ffffff", imagePlaceholder: TRANSPARENT_PIXEL, cacheBust: true });
  } finally {
    root.unmount();
    host.remove();
  }
}

const money = (n: number) => `$${n.toFixed(2)}`;
const bs = (n: number) => `Bs ${n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Text that goes with the image; also used for the wa.me fallback. */
export function invoiceCaption(data: InvoiceData, design: InvoiceDesign, business: InvoiceBusiness, withDetail = false) {
  const firstName = data.clientName && !/consumidor/i.test(data.clientName) ? data.clientName.trim().split(/\s+/)[0] : "";
  const lines = [
    `${firstName ? `Hola ${firstName}, gracias` : "Gracias"} por tu compra en *${business.name}*.`,
    `${design.documentTitle} N.º ${invoiceNumber(data)}`,
  ];
  if (withDetail) {
    lines.push("", ...data.items.map((i) => `• ${i.quantity} x ${i.name}: ${money(i.subtotal)}`));
    if (data.payments.length) lines.push("", ...data.payments.map((p) => `${PAYMENT_LABELS[p.method] ?? p.method}: ${paymentAmountLabel(p.amount, p.currency, p.amountCurrency)}`));
    if (data.change > 0) lines.push(`Vuelto: ${paymentAmountLabel(data.change, data.changeCurrency, data.changeAmount)}`);
  }
  lines.push(`Total: *${money(data.total)}*${data.exchangeRate > 1 ? ` (${bs(data.total * data.exchangeRate)})` : ""}`);
  if (design.footerText) lines.push("", design.footerText);
  return lines.join("\n");
}

function normalizeWaPhone(phone: string): string {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && (digits.startsWith("4") || digits.startsWith("2"))) {
    digits = `58${digits}`;
  }
  return digits;
}

function buildDirectWhatsAppUrl(phone: string, text: string): string {
  const clean = normalizeWaPhone(phone);
  const encoded = encodeURIComponent(text);
  if (typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) {
    return `https://wa.me/${clean}?text=${encoded}`;
  }
  return `https://web.whatsapp.com/send?phone=${clean}&text=${encoded}`;
}

function openWhatsAppTab(url: string) {
  const win = window.open(url, "syncro-whatsapp-web");
  if (win) {
    try { win.opener = null; } catch { /* cross-origin */ }
    win.focus?.();
  }
}

/** Opens WhatsApp Desktop (or direct WhatsApp Web chat) with the invoice text. */
export function openInvoiceInWhatsApp(phone: string, data: InvoiceData, design: InvoiceDesign, business: InvoiceBusiness) {
  const cleanPhone = normalizeWaPhone(phone);
  const text = invoiceCaption(data, design, business, true);
  if (typeof window !== "undefined") {
    openWhatsAppTab(buildDirectWhatsAppUrl(cleanPhone, text));
  }
}

export type WhatsAppInvoiceResult = {
  whatsappInvoiceStatus: "SENT" | "FAILED" | null;
  whatsappInvoiceTo: string | null;
  whatsappInvoiceSentAt: string | null;
  whatsappInvoiceError: string | null;
  deliveryMode?: "api" | "desktop-auto" | "desktop-paste" | "browser";
  needsAccessibility?: boolean;
  clipboardCopied?: boolean;
  imageDataUrl?: string;
};

export class WhatsAppInvoiceError extends Error {
  /** The business's WhatsApp isn't connected: offer to open WhatsApp instead. */
  notConnected: boolean;
  constructor(message: string, notConnected: boolean) {
    super(message);
    this.notConnected = notConnected;
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(header || "")?.[1] || "image/png";
  const bin = atob(b64 || "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function copyImageDataUrlToBrowserClipboard(dataUrl: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
      return false;
    }
    const blob = dataUrlToBlob(dataUrl);
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Renders the invoice PNG and sends it directly as an inline WhatsApp photo when the business has
 * WhatsApp linked in Syncro (/whatsapp/invoices/:saleId). Otherwise copies the PNG cleanly to the
 * clipboard (for Cmd+V/Ctrl+V) and opens WhatsApp Web with the clean receipt text (no ugly links).
 */
export async function sendInvoiceWhatsApp(
  saleId: string,
  phone: string,
  data: InvoiceData,
  design: InvoiceDesign,
  business: InvoiceBusiness,
): Promise<WhatsAppInvoiceResult> {
  const cleanPhone = normalizeWaPhone(phone);
  if (!cleanPhone || cleanPhone.length < 7) {
    throw new WhatsAppInvoiceError("Número de WhatsApp inválido", false);
  }

  const image = await renderInvoiceImage(data, design, business);
  const shortCaption = invoiceCaption(data, design, business, false);
  const token =
    (typeof window !== "undefined" && (localStorage.getItem("token") || sessionStorage.getItem("token"))) || "";

  // 1. Try direct server-side photo delivery first (sends photo + caption inline like Ph Químicos)
  if (token && saleId && /^[0-9a-f-]{36}$/i.test(saleId)) {
    try {
      const res = await fetch(`${API_URL}/whatsapp/invoices/${saleId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          image,
          caption: shortCaption,
          phone: `+${cleanPhone}`,
          fileName: `factura-${saleId.slice(-8)}.png`,
        }),
      });
      if (res.ok) {
        const record = await res.json().catch(() => null);
        return {
          whatsappInvoiceStatus: record?.whatsappInvoiceStatus ?? "SENT",
          whatsappInvoiceTo: record?.whatsappInvoiceTo ?? `+${cleanPhone}`,
          whatsappInvoiceSentAt: record?.whatsappInvoiceSentAt ?? new Date().toISOString(),
          whatsappInvoiceError: null,
          deliveryMode: "api",
          imageDataUrl: image,
        };
      }
      // 409 = WhatsApp not connected via QR -> fall back cleanly to WhatsApp Web + clipboard photo
      if (res.status !== 409) {
        const err = await res.json().catch(() => null);
        throw new WhatsAppInvoiceError(err?.message || "No se pudo enviar la factura por WhatsApp", false);
      }
    } catch (e) {
      if (e instanceof WhatsAppInvoiceError) throw e;
    }
  }

  // 2. Clean WhatsApp Web fallback: copy PNG to clipboard and prefill clean caption (no URL link)
  const clipboardCopied = await copyImageDataUrlToBrowserClipboard(image);
  const fullText = invoiceCaption(data, design, business, true);
  if (typeof window !== "undefined") {
    openWhatsAppTab(buildDirectWhatsAppUrl(cleanPhone, fullText));
  }

  return {
    whatsappInvoiceStatus: "SENT",
    whatsappInvoiceTo: `+${cleanPhone}`,
    whatsappInvoiceSentAt: new Date().toISOString(),
    whatsappInvoiceError: null,
    deliveryMode: "browser",
    clipboardCopied,
    imageDataUrl: image,
  };
}

/** Invoice data rebuilt from a sale saved on the server (for resending from the history). */
export function saleToInvoiceData(sale: any, settings: any): InvoiceData {
  const payments = (sale.payments || []).map((p: any) => ({ method: p.method, amount: Number(p.amount) || 0, reference: p.reference || undefined, currency: p.currency ?? null, amountCurrency: p.amountCurrency ?? null }));
  const paid = payments.reduce((s: number, p: { amount: number }) => s + p.amount, 0);
  const rate = Number(payments.find((p: any) => p.exchangeRate)?.exchangeRate) || Number(settings?.exchangeRate) || 1;
  return {
    saleId: sale.id,
    date: new Date(sale.createdAt),
    businessName: settings?.businessName || "",
    branchName: sale.branch?.name || null,
    clientName: sale.client?.name || "Consumidor final",
    clientDocument: sale.client?.documentId || null,
    clientPhone: sale.client?.phone || null,
    cashierName: sale.user?.name || null,
    items: (sale.items || []).map((i: any) => ({
      name: i.variant?.product?.name || i.waitlist?.name || i.description || "Producto",
      code: i.variant?.barcode || i.variant?.sku || null,
      quantity: Number(i.quantity) || 0,
      price: Number(i.price) || 0,
      discount: Number(i.discountAmt) || 0,
      subtotal: Number(i.subtotal) || 0,
    })),
    subtotal: Number(sale.subtotal) || 0,
    discount: Number(sale.discountAmt) || 0,
    taxRate: Number(settings?.taxRate ?? 16),
    tax: Number(sale.taxAmount) || 0,
    igtf: Number(sale.igtfAmount) || 0,
    total: Number(sale.total) || 0,
    exchangeRate: rate,
    payments,
    change: sale.changeUsd != null ? Number(sale.changeUsd) : Math.max(0, Math.round((paid - (Number(sale.total) || 0)) * 100) / 100),
    changeCurrency: sale.changeCurrency ?? null,
    changeAmount: sale.changeAmount ?? null,
  };
}
