import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { resolveRuntimeAiKey } from '../syncro-admin/ai-runtime-keys';
import { ProductsService } from '../products/products.service';
import { InventoryService } from '../inventory/inventory.service';

export interface PosScannerPendingScan {
  scanId: string;
  code: string;
  scannedAt: number;
  found: boolean;
}

export interface PosScannerPendingAddProduct {
  scanId: string;
  productId: string;
  variantId?: string;
  quantity: number;
  addedAt: number;
}

export interface PosScannerPendingCatalogUpdate {
  updateId: string;
  type: 'barcode-linked' | 'barcode-unlinked' | 'restock' | 'reconcile';
  updatedAt: number;
}

export interface PosScannerSession {
  token: string;
  userId: string;
  businessId: string;
  branchId: string;
  businessName: string;
  branchName: string;
  userName: string;
  alwaysOn: boolean;
  scannerOpen: boolean;
  themeId: string;
  phoneConnected: boolean;
  createdAt: number;
  expiresAt: number;
  pendingScans: PosScannerPendingScan[];
  pendingAddProducts: PosScannerPendingAddProduct[];
  pendingCatalogUpdates: PosScannerPendingCatalogUpdate[];
}

const SESSION_TTL_MS = 12 * 60 * 60_000;
const MAX_PENDING_SCANS = 50;
const MAX_PHOTO_DATA_URL_LEN = 4_500_000;
const PHOTO_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.0-flash',
];

const stripAccentsLower = (s: string) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const stripLeadingZeros = (s: string) => s.trim().replace(/^0+/, '');

function sameBarcode(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const rawA = a.trim();
  const rawB = b.trim();
  if (!rawA || !rawB) return false;
  const cleanA = stripLeadingZeros(rawA) || '0';
  const cleanB = stripLeadingZeros(rawB) || '0';
  if (cleanA.toLowerCase() === cleanB.toLowerCase()) return true;
  if (cleanA.length >= 12 && cleanB.length >= 12) {
    return cleanA.endsWith(cleanB) || cleanB.endsWith(cleanA);
  }
  return false;
}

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
  const [d1, d2, d3, d4, d5, d6, check] = digits.slice(1).split('');
  let upcA11 = '';
  if (d6 === '0' || d6 === '1' || d6 === '2') upcA11 = `${ns}${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === '3') upcA11 = `${ns}${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === '4') upcA11 = `${ns}${d1}${d2}${d3}${d4}00000${d5}`;
  else upcA11 = `${ns}${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  return gs1CheckDigit(upcA11) === Number(check);
};

const isTrivialSequence = (code: string): boolean => {
  if (/^(.)\1+$/.test(code)) return true;
  if (/^\d+$/.test(code) && ('01234567890123456789'.includes(code) || '98765432109876543210'.includes(code))) {
    return true;
  }
  return false;
};

/** Exact same 1D validation rules used by the physical laser gun in the POS frontend. */
export function validateLinearBarcode(raw: string):
  | { ok: true; code: string; format: string }
  | { ok: false; code: string; reason: string } {
  const code = String(raw || '').trim();
  if (!code || /\s/.test(code)) {
    return { ok: false, code, reason: `Código inválido ("${code}"). Vuelve a escanearlo.` };
  }
  if (code.length < 6 || code.length > 48) {
    return {
      ok: false,
      code,
      reason: `Lectura incompleta (${code}). Un código de barras válido requiere al menos 6 caracteres.`,
    };
  }
  if (isTrivialSequence(code)) {
    return { ok: false, code, reason: `Código inválido (${code}). Vuelve a pasar el producto.` };
  }

  if (/^\d+$/.test(code)) {
    if (code.length === 13) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: 'EAN-13' }
        : { ok: false, code, reason: `Código EAN-13 inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 12) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: 'UPC-A' }
        : { ok: false, code, reason: `Código UPC-A inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 14) {
      return isValidGs1Mod10(code)
        ? { ok: true, code, format: 'ITF-14' }
        : { ok: false, code, reason: `Código ITF-14 inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 8) {
      if (isValidGs1Mod10(code)) return { ok: true, code, format: 'EAN-8' };
      if (isValidUpcE8(code)) return { ok: true, code, format: 'UPC-E' };
      return { ok: false, code, reason: `Código EAN-8 / UPC-E inválido o lectura dañada (${code}). Pásalo de nuevo.` };
    }
    if (code.length === 6 && /^[01]\d{5}$/.test(code)) {
      return { ok: true, code, format: 'UPC-E' };
    }
    return { ok: true, code, format: 'Code 128' };
  }

  if (/^[A-Z0-9\-.$/+%]{6,48}$/.test(code) && /\d/.test(code)) {
    return { ok: true, code, format: 'Code 39' };
  }
  if (/^[A-Za-z0-9\-._$/+%]{6,48}$/.test(code) && /\d/.test(code)) {
    return { ok: true, code, format: 'Code 128' };
  }

  return { ok: false, code, reason: `Formato de código no válido (${code}). Vuelve a enfocarlo.` };
}

@Injectable()
export class PosScannerService {
  private readonly sessions = new Map<string, PosScannerSession>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly productsService: ProductsService,
    private readonly inventoryService: InventoryService,
  ) {}

  private prune() {
    const now = Date.now();
    for (const [k, s] of this.sessions) {
      if (s.expiresAt < now) {
        this.sessions.delete(k);
      }
    }
  }

  getSessionForSocket(token: string): PosScannerSession | null {
    this.prune();
    const s = this.sessions.get(String(token || '').trim());
    if (!s || s.expiresAt < Date.now()) return null;
    s.expiresAt = Date.now() + SESSION_TTL_MS;
    return s;
  }

  setPhoneConnected(token: string, connected: boolean) {
    const s = this.sessions.get(String(token || '').trim());
    if (!s) return;
    s.phoneConnected = connected;
    if (connected) s.expiresAt = Date.now() + SESSION_TTL_MS;
  }

  async createSession(input: {
    userId: string;
    businessId: string;
    branchId?: string | null;
    userName?: string | null;
    alwaysOn?: boolean;
    scannerOpen?: boolean;
    themeId?: string | null;
  }) {
    if (!input.userId || !input.businessId) {
      throw new BadRequestException('Sesión de usuario inválida.');
    }
    this.prune();

    const business = await this.prisma.business.findUnique({
      where: { id: input.businessId },
      select: { name: true },
    });

    const requestedBranchId = String(input.branchId || '').trim();
    const branch = requestedBranchId
      ? await this.prisma.branch.findFirst({
          where: { id: requestedBranchId, businessId: input.businessId },
          select: { id: true, name: true },
        })
      : await this.prisma.branch.findFirst({
          where: { businessId: input.businessId },
          orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
          select: { id: true, name: true },
        });

    const token = randomBytes(24).toString('base64url');
    const now = Date.now();
    const session: PosScannerSession = {
      token,
      userId: input.userId,
      businessId: input.businessId,
      branchId: branch?.id || requestedBranchId || '',
      businessName: business?.name || 'Mi Negocio',
      branchName: branch?.name || 'Sucursal Principal',
      userName: String(input.userName || 'Usuario').trim() || 'Usuario',
      alwaysOn: Boolean(input.alwaysOn),
      scannerOpen: input.scannerOpen !== false,
      themeId: String(input.themeId || 'syncro').trim() || 'syncro',
      phoneConnected: false,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      pendingScans: [],
      pendingAddProducts: [],
      pendingCatalogUpdates: [],
    };
    this.sessions.set(token, session);

    return {
      token,
      expiresAt: session.expiresAt,
      businessName: session.businessName,
      branchName: session.branchName,
      userName: session.userName,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      themeId: session.themeId,
    };
  }

  setState(
    token: string,
    actor: { userId: string; businessId: string },
    body: { alwaysOn?: boolean; scannerOpen?: boolean; themeId?: string | null },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión del escáner móvil expiró.');
    }
    if (session.userId !== actor.userId || session.businessId !== actor.businessId) {
      throw new ForbiddenException('No autorizado.');
    }
    if (typeof body?.alwaysOn === 'boolean') session.alwaysOn = body.alwaysOn;
    if (typeof body?.scannerOpen === 'boolean') session.scannerOpen = body.scannerOpen;
    if (typeof body?.themeId === 'string' && body.themeId.trim()) session.themeId = body.themeId.trim();
    session.expiresAt = Date.now() + SESSION_TTL_MS;

    return {
      ok: true,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      active: session.alwaysOn || session.scannerOpen,
      themeId: session.themeId,
      phoneConnected: session.phoneConnected,
    };
  }

  pollScans(token: string, actor: { userId: string; businessId: string }) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión del escáner móvil expiró.');
    }
    if (session.userId !== actor.userId || session.businessId !== actor.businessId) {
      throw new ForbiddenException('No autorizado.');
    }
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const scans = session.pendingScans.splice(0, session.pendingScans.length);
    const addProducts = session.pendingAddProducts.splice(0, session.pendingAddProducts.length);
    const catalogUpdates = session.pendingCatalogUpdates.splice(0, session.pendingCatalogUpdates.length);
    return {
      active: session.alwaysOn || session.scannerOpen,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      phoneConnected: session.phoneConnected,
      scans,
      addProducts,
      catalogUpdates,
    };
  }

  getPublicInfo(token: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('Este código QR venció. Genera uno nuevo en el POS.');
    }
    return {
      valid: true,
      businessName: session.businessName,
      branchName: session.branchName,
      userName: session.userName,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      active: session.alwaysOn || session.scannerOpen,
      themeId: session.themeId,
      expiresAt: session.expiresAt,
    };
  }

  private async findCatalogMatch(businessId: string, rawCode: string) {
    const code = rawCode.trim();
    if (!code) return null;

    // Fast direct hit first (SKU, primary barcode, or secondaryBarcodes)
    const direct = await this.prisma.productVariant.findFirst({
      where: {
        product: { businessId },
        OR: [
          { barcode: { equals: code, mode: 'insensitive' } },
          { sku: { equals: code, mode: 'insensitive' } },
          { secondaryBarcodes: { has: code } },
        ],
      },
      select: {
        id: true,
        price: true,
        product: { select: { id: true, name: true } },
      },
    });
    if (direct) {
      return {
        productId: direct.product.id,
        productName: direct.product.name,
        price: Number(direct.price || 0),
        variantId: direct.id,
      };
    }

    // Leading-zero / UPC-A <-> EAN-13 fallback matching POS findByCode
    const stripped = stripLeadingZeros(code) || '0';
    if (code.length >= 6) {
      const variants = await this.prisma.productVariant.findMany({
        where: { product: { businessId } },
        select: {
          id: true,
          sku: true,
          barcode: true,
          secondaryBarcodes: true,
          price: true,
          product: { select: { id: true, name: true } },
        },
      });
      for (const v of variants) {
        if (
          sameBarcode(v.sku, code) ||
          sameBarcode(v.barcode, code) ||
          (Array.isArray(v.secondaryBarcodes) && v.secondaryBarcodes.some((sb) => sameBarcode(sb, code))) ||
          (v.barcode && (stripLeadingZeros(v.barcode) || '0').toLowerCase() === stripped.toLowerCase())
        ) {
          return {
            productId: v.product.id,
            productName: v.product.name,
            price: Number(v.price || 0),
            variantId: v.id,
          };
        }
      }
    }
    return null;
  }

  async submitScan(token: string, rawCode: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }

    if (!session.alwaysOn && !session.scannerOpen) {
      return {
        ok: false,
        paused: true,
        reason: 'El escáner en el POS está en pausa. Activa "Escáner siempre activo" o abre Escanear producto en tu PC.',
      };
    }

    const code = String(rawCode || '').trim();
    if (!code) {
      return {
        ok: false,
        invalid: true,
        reason: 'Código vacío. Vuelve a enfocar la etiqueta.',
      };
    }

    const match = await this.findCatalogMatch(session.businessId, code);
    let format: string | undefined;
    if (!match) {
      const check = validateLinearBarcode(code);
      if (!check.ok) {
        return {
          ok: false,
          invalid: true,
          reason: check.reason,
        };
      }
      format = check.format;
    }

    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const scanId = randomBytes(8).toString('base64url');
    const scannedAt = Date.now();
    const pending: PosScannerPendingScan = {
      scanId,
      code,
      scannedAt,
      found: Boolean(match),
    };
    session.pendingScans.push(pending);
    if (session.pendingScans.length > MAX_PENDING_SCANS) {
      session.pendingScans.splice(0, session.pendingScans.length - MAX_PENDING_SCANS);
    }

    return {
      ok: true,
      scanId,
      code,
      scannedAt,
      found: Boolean(match),
      format,
      product: match ? { id: match.productId, name: match.productName, price: match.price } : null,
      message: match ? `Leído: ${match.productName}` : 'Código nuevo enviado a Lista de espera del POS',
    };
  }

  async searchByPhoto(token: string, imageDataUrl: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }

    const rawImg = String(imageDataUrl || '').trim();
    const matchImg = rawImg.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!matchImg || rawImg.length > MAX_PHOTO_DATA_URL_LEN) {
      throw new BadRequestException('Toma una foto válida del producto (máx 4 MB).');
    }

    const geminiKey = (await resolveRuntimeAiKey(this.prisma, 'gemini')) || process.env.GEMINI_API_KEY?.trim() || '';
    if (!geminiKey) {
      throw new BadRequestException('No hay clave de IA (Gemini) configurada para búsqueda visual.');
    }

    const products = await this.prisma.product.findMany({
      where: { businessId: session.businessId },
      select: {
        id: true,
        name: true,
        description: true,
        image: true,
        category: { select: { name: true } },
        variants: {
          select: { id: true, name: true, price: true, stock: true, sku: true },
          take: 3,
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 1800,
    });

    if (!products.length) {
      return {
        ok: true,
        detectedDescription: 'No hay productos en este negocio todavía.',
        keywords: [],
        matches: [],
      };
    }

    const catalogLines = products
      .map((p, idx) => {
        const cat = p.category?.name ? ` | ${p.category.name}` : '';
        const desc = p.description ? ` (${String(p.description).replace(/\s+/g, ' ').slice(0, 40)})` : '';
        return `${idx}|${p.name}${desc}${cat}`;
      })
      .join('\n');

    const prompt =
      `Eres el buscador visual de inventario para el comercio "${session.businessName}" en Syncro POS.\n` +
      `El cajero enfocó con su teléfono un PRODUCTO FÍSICO. Muchos productos del inventario NO tienen foto y pueden tener nombres abreviados o sin tildes.\n` +
      `1. Identifica qué producto es en la foto (marca, tipo de producto, sabor/aroma, presentación, peso/volumen, color, material o uso).\n` +
      `2. Relaciónalo con la lista real del catálogo (usa ÚNICAMENTE los índices numéricos de la izquierda).\n` +
      `3. Si la foto es MUY precisa e inequívoca (por ejemplo lees claramente la marca, variante y tamaño exacto y corresponde a UN ÚNICO producto específico del catálogo sin ambigüedad con otros tamaños o sabores), marca "exactMatch": true y devuelve SOLO ese 1 producto en "matches" con confidence "alta". Si hay duda entre varios productos o presentaciones, marca "exactMatch": false y lista hasta 5 candidatos.\n` +
      `Catálogo (${products.length} productos):\n${catalogLines}\n\n` +
      `Responde SOLO en JSON válido con esta forma exacta:\n` +
      `{\n` +
      `  "exactMatch": boolean,\n` +
      `  "detectedDescription": "qué ves en la foto en 1 frase corta en español",\n` +
      `  "keywords": ["3 a 6 palabras clave cortas en español para buscar si hace falta"],\n` +
      `  "matches": [\n` +
      `    { "index": 0, "confidence": "alta" | "media" | "baja", "reason": "motivo breve en español (máx 10 palabras)" }\n` +
      `  ]\n` +
      `}\n` +
      `Si nada se parece, devuelve "exactMatch": false y "matches": [].`;

    let exactMatch = false;
    let detectedDescription = '';
    let keywords: string[] = [];
    let aiMatches: Array<{ index: number; confidence: 'alta' | 'media' | 'baja'; reason: string }> = [];

    for (const model of PHOTO_GEMINI_MODELS) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: prompt },
                    { inlineData: { mimeType: matchImg[1], data: matchImg[2] } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 700,
                responseMimeType: 'application/json',
              },
            }),
            signal: AbortSignal.timeout(16_000),
          },
        );
        if (!res.ok) continue;
        const json = await res.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || '';
        const cleaned = rawText.replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(cleaned);
        exactMatch = Boolean(parsed?.exactMatch);
        detectedDescription = String(parsed?.detectedDescription || '').trim().slice(0, 180);
        keywords = Array.isArray(parsed?.keywords)
          ? parsed.keywords.map((k: any) => String(k || '').trim()).filter(Boolean).slice(0, 6)
          : [];
        aiMatches = Array.isArray(parsed?.matches)
          ? parsed.matches
              .map((m: any) => ({
                index: Number(m?.index),
                confidence: (m?.confidence === 'alta' || m?.confidence === 'media' ? m.confidence : 'baja') as 'alta' | 'media' | 'baja',
                reason: String(m?.reason || '').trim().slice(0, 120),
              }))
              .filter((m: any) => Number.isInteger(m.index) && m.index >= 0 && m.index < products.length)
              .slice(0, 6)
          : [];
        break;
      } catch {
        continue;
      }
    }

    const seenProductIds = new Set<string>();
    const results: Array<{
      productId: string;
      variantId: string;
      name: string;
      price: number;
      stock: number;
      sku: string;
      image: string | null;
      categoryName: string | null;
      confidence: 'alta' | 'media' | 'baja';
      reason: string;
    }> = [];

    const toCard = (p: (typeof products)[number], confidence: 'alta' | 'media' | 'baja', reason: string) => {
      const firstVar = p.variants?.[0];
      if (!firstVar || seenProductIds.has(p.id)) return;
      seenProductIds.add(p.id);
      results.push({
        productId: p.id,
        variantId: firstVar.id,
        name: p.name,
        price: Number(firstVar.price || 0),
        stock: Number(firstVar.stock ?? 0),
        sku: firstVar.sku || '',
        image: p.image || null,
        categoryName: p.category?.name || null,
        confidence,
        reason,
      });
    };

    for (const m of aiMatches) {
      toCard(products[m.index], m.confidence, m.reason || 'Coincidencia visual');
    }

    // If the photo is unmistakably precise, keep ONLY that single exact item and auto-add it to the POS cart immediately
    if (exactMatch && results.length >= 1 && results[0].confidence === 'alta') {
      const exactProduct = results[0];
      const addedScan = await this.addProductFromPhone(token, {
        productId: exactProduct.productId,
        variantId: exactProduct.variantId,
        quantity: 1,
      });
      return {
        ok: true,
        exactMatch: true,
        autoAdded: Boolean(addedScan?.ok),
        addedScan,
        detectedDescription: detectedDescription || exactProduct.name,
        keywords,
        matches: [exactProduct],
      };
    }

    // Fallback keyword reinforcement across the full catalog when AI returned few candidates
    if (results.length < 4 && keywords.length > 0) {
      const normKeywords = keywords.map(stripAccentsLower).filter((k) => k.length >= 3);
      const scored = products
        .filter((p) => !seenProductIds.has(p.id))
        .map((p) => {
          const hay = stripAccentsLower(`${p.name} ${p.category?.name || ''} ${p.description || ''}`);
          const hits = normKeywords.filter((k) => hay.includes(k)).length;
          return { p, hits };
        })
        .filter((x) => x.hits > 0)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 5 - results.length);
      for (const s of scored) {
        toCard(s.p, 'baja', 'Relacionado por nombre/categoría');
      }
    }

    session.expiresAt = Date.now() + SESSION_TTL_MS;
    return {
      ok: true,
      exactMatch: false,
      autoAdded: false,
      detectedDescription: detectedDescription || 'Producto analizado',
      keywords,
      matches: results,
    };
  }

  async searchCatalogText(token: string, rawQuery: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    const q = stripAccentsLower(rawQuery).trim();
    const words = q.split(/\s+/).filter(Boolean);
    if (!words.length) return { ok: true, matches: [] };

    const products = await this.prisma.product.findMany({
      where: { businessId: session.businessId },
      select: {
        id: true,
        name: true,
        image: true,
        category: { select: { name: true } },
        variants: {
          select: { id: true, price: true, stock: true, sku: true, barcode: true },
          take: 1,
        },
      },
      take: 1800,
    });

    const matches = products
      .filter((p) => {
        const hay = stripAccentsLower(`${p.name} ${p.category?.name || ''} ${p.variants?.[0]?.sku || ''} ${p.variants?.[0]?.barcode || ''}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 12)
      .map((p) => ({
        productId: p.id,
        variantId: p.variants?.[0]?.id || '',
        name: p.name,
        price: Number(p.variants?.[0]?.price || 0),
        stock: Number(p.variants?.[0]?.stock ?? 0),
        sku: p.variants?.[0]?.sku || '',
        image: p.image || null,
        categoryName: p.category?.name || null,
        confidence: 'media' as const,
        reason: 'Búsqueda en inventario',
      }))
      .filter((m) => Boolean(m.variantId));

    return { ok: true, matches };
  }

  async addProductFromPhone(
    token: string,
    body: { productId?: string; variantId?: string; quantity?: number },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }

    const productId = String(body?.productId || '').trim();
    if (!productId) throw new BadRequestException('Producto inválido.');

    const product = await this.prisma.product.findFirst({
      where: { id: productId, businessId: session.businessId },
      select: {
        id: true,
        name: true,
        variants: { select: { id: true, price: true }, take: 5 },
      },
    });
    if (!product || !product.variants.length) {
      throw new NotFoundException('Producto no encontrado en el catálogo.');
    }

    const variant =
      (body?.variantId && product.variants.find((v) => v.id === body.variantId)) ||
      product.variants[0];
    const quantity = Math.max(1, Math.min(999, Number(body?.quantity) || 1));

    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const scanId = randomBytes(8).toString('base64url');
    const addedAt = Date.now();
    session.pendingAddProducts.push({
      scanId,
      productId: product.id,
      variantId: variant.id,
      quantity,
      addedAt,
    });
    if (session.pendingAddProducts.length > MAX_PENDING_SCANS) {
      session.pendingAddProducts.splice(0, session.pendingAddProducts.length - MAX_PENDING_SCANS);
    }

    return {
      ok: true,
      scanId,
      productId: product.id,
      variantId: variant.id,
      quantity,
      addedAt,
      productName: product.name,
      price: Number(variant.price || 0),
    };
  }

  private async resolveSessionBranchId(session: PosScannerSession): Promise<string> {
    if (session.branchId) return session.branchId;
    const branch = await this.prisma.branch.findFirst({
      where: { businessId: session.businessId },
      orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
      select: { id: true, name: true },
    });
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    session.branchId = branch.id;
    session.branchName = branch.name;
    return branch.id;
  }

  private enqueueCatalogUpdate(
    session: PosScannerSession,
    type: PosScannerPendingCatalogUpdate['type'],
  ) {
    const evt: PosScannerPendingCatalogUpdate = {
      updateId: randomBytes(8).toString('base64url'),
      type,
      updatedAt: Date.now(),
    };
    session.pendingCatalogUpdates.push(evt);
    if (session.pendingCatalogUpdates.length > MAX_PENDING_SCANS) {
      session.pendingCatalogUpdates.splice(0, session.pendingCatalogUpdates.length - MAX_PENDING_SCANS);
    }
    return evt;
  }

  async getCatalogForPhone(token: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const branchId = session.branchId || undefined;

    const rawProducts = await this.prisma.product.findMany({
      where: { businessId: session.businessId },
      select: {
        id: true,
        name: true,
        image: true,
        category: { select: { id: true, name: true } },
        variants: {
          select: {
            id: true,
            name: true,
            price: true,
            stock: true,
            minStock: true,
            sku: true,
            barcode: true,
            secondaryBarcodes: true,
            ...(branchId
              ? { inventory: { where: { branchId }, select: { quantity: true }, take: 1 } }
              : {}),
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
      take: 2500,
    });

    const products = rawProducts
      .filter((p) => p.variants.length > 0)
      .map((p) => ({
        id: p.id,
        name: p.name,
        image: p.image || null,
        category: p.category ? { id: p.category.id, name: p.category.name } : null,
        variants: p.variants.map((v: any) => ({
          id: v.id,
          name: v.name || 'Principal',
          price: Number(v.price || 0),
          stock:
            branchId && Array.isArray(v.inventory) && v.inventory[0] !== undefined
              ? Number(v.inventory[0].quantity ?? 0)
              : Number(v.stock ?? 0),
          minStock: Number(v.minStock ?? 5),
          sku: v.sku || '',
          barcode: v.barcode || '',
          secondaryBarcodes: Array.isArray(v.secondaryBarcodes) ? v.secondaryBarcodes : [],
        })),
      }));

    return { ok: true, branchId: session.branchId, products };
  }

  async linkBarcodeFromPhone(token: string, body: { variantId?: string; barcode?: string }) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    const variantId = String(body?.variantId || '').trim();
    const barcode = String(body?.barcode || '').trim();
    if (!variantId || !barcode) throw new BadRequestException('Variante y código requeridos.');

    const updated = await this.productsService.linkBarcode(variantId, barcode, {
      id: session.userId,
      businessId: session.businessId,
    });
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const catalogUpdate = this.enqueueCatalogUpdate(session, 'barcode-linked');

    return {
      ok: true,
      variantId,
      productId: updated.product?.id,
      barcode,
      assignedField: (updated as any).assignedField,
      catalogUpdate,
    };
  }

  async unlinkBarcodeFromPhone(token: string, body: { variantId?: string; barcode?: string }) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    const variantId = String(body?.variantId || '').trim();
    const barcode = String(body?.barcode || '').trim();
    if (!variantId || !barcode) throw new BadRequestException('Variante y código requeridos.');

    const updated = await this.productsService.unlinkBarcode(variantId, barcode, {
      id: session.userId,
      businessId: session.businessId,
    });
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const catalogUpdate = this.enqueueCatalogUpdate(session, 'barcode-unlinked');

    return {
      ok: true,
      variantId,
      productId: updated.product?.id,
      barcode,
      catalogUpdate,
    };
  }

  async restockBulkFromPhone(
    token: string,
    body: { items?: Array<{ variantId: string; quantity: number }> },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    const branchId = await this.resolveSessionBranchId(session);
    const items = Array.isArray(body?.items) ? body.items : [];
    await this.inventoryService.assertOwned(
      { businessId: session.businessId },
      branchId,
      items.map((i) => i?.variantId),
    );
    const res = await this.inventoryService.restockMany(branchId, items, session.userId);
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const catalogUpdate = this.enqueueCatalogUpdate(session, 'restock');
    return { ok: true, ...res, catalogUpdate };
  }

  async reconcileFromPhone(
    token: string,
    body: { items?: Array<{ variantId: string; quantity: number }> },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('La sesión QR venció. Genera un nuevo QR en tu computadora.');
    }
    const branchId = await this.resolveSessionBranchId(session);
    const items = Array.isArray(body?.items) ? body.items : [];
    await this.inventoryService.assertOwned(
      { businessId: session.businessId },
      branchId,
      items.map((i) => i?.variantId),
    );
    const res = await this.inventoryService.reconcile({ branchId, items }, session.userId);
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    const catalogUpdate = this.enqueueCatalogUpdate(session, 'reconcile');
    return { ok: true, updated: Array.isArray(res) ? res.length : 0, catalogUpdate };
  }
}
