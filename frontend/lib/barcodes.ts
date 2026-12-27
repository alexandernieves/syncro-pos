/**
 * Helpers compartidos para comparar, buscar y validar códigos de barras
 * (principales y secundarios) de forma consistente entre el POS y el catálogo.
 */

export type BarcodeVariantLike = {
  id?: string;
  name?: string | null;
  sku?: string | null;
  barcode?: string | null;
  secondaryBarcodes?: string[] | null;
};

export type BarcodeProductLike = {
  id: string;
  name: string;
  variants?: BarcodeVariantLike[];
};

const stripZeros = (s: string) => s.trim().replace(/^0+/, "");

/** Compara dos códigos ignorando espacios, ceros iniciales y prefijo UPC/EAN-13. */
export function sameBarcode(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const rawA = a.trim();
  const rawB = b.trim();
  if (!rawA || !rawB) return false;
  const cleanA = stripZeros(rawA) || "0";
  const cleanB = stripZeros(rawB) || "0";
  if (cleanA.toLowerCase() === cleanB.toLowerCase()) return true;
  if (cleanA.length >= 12 && cleanB.length >= 12) {
    return cleanA.endsWith(cleanB) || cleanB.endsWith(cleanA);
  }
  return false;
}

/** Verifica si una variante coincide con el texto/código buscado en SKU, código principal o secundarios. */
export function variantMatchesQuery(v: BarcodeVariantLike, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return false;
  if (v.sku?.toLowerCase().includes(q)) return true;
  if (v.barcode?.toLowerCase().includes(q)) return true;
  if (q.length >= 3 && sameBarcode(v.barcode, q)) return true;
  return !!v.secondaryBarcodes?.some(
    (sb) => sb?.toLowerCase().includes(q) || (q.length >= 3 && sameBarcode(sb, q)),
  );
}

/** Devuelve el producto/variante dueño de `code` dentro del catálogo, si existe en otro ítem. */
export function findBarcodeOwner<T extends BarcodeProductLike>(
  products: T[],
  code: string,
  opts?: { excludeVariantId?: string; excludeProductId?: string },
): { product: T; variant: BarcodeVariantLike } | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  for (const product of products) {
    if (opts?.excludeProductId && product.id === opts.excludeProductId) continue;
    for (const variant of product.variants ?? []) {
      if (opts?.excludeVariantId && variant.id && variant.id === opts.excludeVariantId) continue;
      if (
        sameBarcode(variant.barcode, trimmed) ||
        variant.secondaryBarcodes?.some((sb) => sameBarcode(sb, trimmed))
      ) {
        return { product, variant };
      }
    }
  }
  return null;
}

export type BarcodeFormat =
  | "EAN-13"
  | "EAN-8"
  | "UPC-A"
  | "UPC-E"
  | "ITF-14"
  | "Code 128"
  | "Code 39";

export type BarcodeValidationResult =
  | { ok: true; code: string; format: BarcodeFormat }
  | { ok: false; code: string; reason: string };

const gs1CheckDigit = (digitsWithoutCheck: string): number => {
  let sum = 0;
  for (let i = digitsWithoutCheck.length - 1, pos = 0; i >= 0; i--, pos++) {
    const d = digitsWithoutCheck.charCodeAt(i) - 48;
    sum += d * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
};

const isValidGs1Mod10 = (digits: string): boolean => {
  if (!/^\d+$/.test(digits) || digits.length < 2) return false;
  return gs1CheckDigit(digits.slice(0, -1)) === Number(digits[digits.length - 1]);
};

const isValidUpcE8 = (digits: string): boolean => {
  if (!/^[01]\d{7}$/.test(digits)) return false;
  const ns = digits[0];
  const [d1, d2, d3, d4, d5, d6, check] = digits.slice(1).split("");
  let upcA11 = "";
  if (d6 === "0" || d6 === "1" || d6 === "2") upcA11 = `${ns}${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === "3") upcA11 = `${ns}${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === "4") upcA11 = `${ns}${d1}${d2}${d3}${d4}00000${d5}`;
  else upcA11 = `${ns}${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  return gs1CheckDigit(upcA11) === Number(check);
};

const isTrivialSequence = (code: string): boolean => {
  if (/^(.)\1+$/.test(code)) return true;
  if (/^\d+$/.test(code) && ("01234567890123456789".includes(code) || "98765432109876543210".includes(code))) {
    return true;
  }
  return false;
};

/**
 * Valida códigos lineales (1D) según estándares:
 * EAN-13, EAN-8, UPC-A, UPC-E, ITF-14, Code 128 y Code 39.
 * Rechaza lecturas cortadas (< 6 chars), secuencias triviales y dígitos verificadores GS1 corruptos.
 */
export function validateLinearBarcode(raw: string): BarcodeValidationResult {
  const code = raw.trim();
  if (!code || /\s/.test(code)) {
    return { ok: false, code, reason: `Código inválido ("${code}"). Vuelve a pasarlo por la pistola.` };
  }
  if (code.length < 6 || code.length > 48) {
    return {
      ok: false,
      code,
      reason: `Lectura incompleta (${code}). Un código de barras válido requiere al menos 6 caracteres.`,
    };
  }
  if (isTrivialSequence(code)) {
    return { ok: false, code, reason: `Código inválido (${code}). Vuelve a pasar el producto por la pistola.` };
  }

  if (/^\d+$/.test(code)) {
    if (code.length === 13) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: "EAN-13" }
        : { ok: false, code, reason: `Código EAN-13 inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 12) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: "UPC-A" }
        : { ok: false, code, reason: `Código UPC-A inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 14) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: "ITF-14" }
        : { ok: false, code, reason: `Código ITF-14 inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 8) {
      if (isValidGs1Mod10(code)) return { ok: true, code, format: "EAN-8" };
      if (isValidUpcE8(code)) return { ok: true, code, format: "UPC-E" };
      return { ok: false, code, reason: `Código EAN-8 / UPC-E inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 6 && /^[01]\d{5}$/.test(code)) {
      return { ok: true, code, format: "UPC-E" };
    }
    // Code 128 numérico de lotes/etiquetas internas (7, 9-11 o 15+ dígitos)
    return { ok: true, code, format: "Code 128" };
  }

  // Code 39 (A-Z, 0-9, -.$/+%) y Code 128 alfanumérico (GS1-128 / lotes con al menos un dígito)
  if (/^[A-Z0-9\-.$/+%]{6,48}$/.test(code) && /\d/.test(code)) {
    return { ok: true, code, format: "Code 39" };
  }
  if (/^[A-Za-z0-9\-._$/+%]{6,48}$/.test(code) && /\d/.test(code)) {
    return { ok: true, code, format: "Code 128" };
  }

  return { ok: false, code, reason: `Formato de código no válido (${code}). Pásalo de nuevo por la pistola.` };
}

/** Devuelve true si la entrada parece un intento de código de barras (solo dígitos o mezcla alfanumérica con dígitos). */
export function isBarcodeAttempt(raw: string): boolean {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return false;
  return /^\d+$/.test(s) || (/^[A-Za-z0-9\-._$/+%]{4,}$/.test(s) && /\d{2,}/.test(s));
}
