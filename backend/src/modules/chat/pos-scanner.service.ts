import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface PosScannerPendingScan {
  scanId: string;
  code: string;
  scannedAt: number;
  found: boolean;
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
  phoneConnected: boolean;
  createdAt: number;
  expiresAt: number;
  pendingScans: PosScannerPendingScan[];
}

const SESSION_TTL_MS = 12 * 60 * 60_000;
const MAX_PENDING_SCANS = 50;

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

  constructor(private readonly prisma: PrismaService) {}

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
      phoneConnected: false,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      pendingScans: [],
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
    };
  }

  setState(
    token: string,
    actor: { userId: string; businessId: string },
    body: { alwaysOn?: boolean; scannerOpen?: boolean },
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
    session.expiresAt = Date.now() + SESSION_TTL_MS;

    return {
      ok: true,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      active: session.alwaysOn || session.scannerOpen,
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
    return {
      active: session.alwaysOn || session.scannerOpen,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
      phoneConnected: session.phoneConnected,
      scans,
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
}
