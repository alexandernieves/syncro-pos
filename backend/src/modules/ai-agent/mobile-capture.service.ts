import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export type MobileCaptureMode = 'inventory_load' | 'restock' | 'audit' | 'custom';

export interface MobileCaptureSession {
  token: string;
  userId: string;
  businessId: string;
  branchId: string;
  businessName: string;
  branchName: string;
  userName: string;
  createdAt: number;
  expiresAt: number;
  status: 'waiting' | 'uploaded' | 'consumed';
  imageDataUrl?: string;
  mode?: MobileCaptureMode;
  prompt?: string;
  autoSend?: boolean;
}

const SESSION_TTL_MS = 10 * 60_000;
const MAX_IMAGE_DATA_URL_LEN = 8_000_000;

const MODE_DEFAULT_PROMPTS: Record<Exclude<MobileCaptureMode, 'custom'>, string> = {
  inventory_load: 'Registra estos productos en el inventario',
  restock: 'Suma estas cantidades al inventario existente (ingreso de mercancía)',
  audit: 'Toma estas cantidades como conteo físico y finaliza la auditoría de inventario',
};

@Injectable()
export class MobileCaptureService {
  private readonly sessions = new Map<string, MobileCaptureSession>();

  constructor(private readonly prisma: PrismaService) {}

  private prune() {
    const now = Date.now();
    for (const [k, s] of this.sessions) {
      if (s.expiresAt < now || (s.status === 'consumed' && now - s.createdAt > 60_000)) {
        this.sessions.delete(k);
      }
    }
  }

  async createSession(input: {
    userId: string;
    businessId: string;
    branchId?: string | null;
    userName?: string | null;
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
    const session: MobileCaptureSession = {
      token,
      userId: input.userId,
      businessId: input.businessId,
      branchId: branch?.id || requestedBranchId || '',
      businessName: business?.name || 'Mi Negocio',
      branchName: branch?.name || 'Sucursal Principal',
      userName: String(input.userName || 'Usuario').trim() || 'Usuario',
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      status: 'waiting',
    };

    this.sessions.set(token, session);

    return {
      token,
      expiresAt: session.expiresAt,
      businessName: session.businessName,
      branchName: session.branchName,
      userName: session.userName,
    };
  }

  pollSession(token: string, actor: { userId: string; businessId: string }) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('El código QR expiró. Genera uno nuevo.');
    }
    if (session.userId !== actor.userId || session.businessId !== actor.businessId) {
      throw new ForbiddenException('No autorizado para consultar esta captura.');
    }

    if (session.status === 'uploaded' && session.imageDataUrl) {
      const payload = {
        status: 'uploaded' as const,
        imageDataUrl: session.imageDataUrl,
        mode: session.mode || 'inventory_load',
        prompt: session.prompt || MODE_DEFAULT_PROMPTS.inventory_load,
        autoSend: Boolean(session.autoSend),
      };
      // Free memory immediately once desktop picks up the image
      session.status = 'consumed';
      delete session.imageDataUrl;
      return payload;
    }

    return {
      status: session.status,
      expiresAt: session.expiresAt,
    };
  }

  getPublicInfo(token: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('Este código QR venció o ya no es válido. Genera uno nuevo en tu computadora.');
    }

    return {
      valid: true,
      businessName: session.businessName,
      branchName: session.branchName,
      userName: session.userName,
      status: session.status,
      expiresAt: session.expiresAt,
    };
  }

  uploadFromPhone(
    token: string,
    body: {
      imageDataUrl?: string;
      mode?: MobileCaptureMode;
      prompt?: string;
      autoSend?: boolean;
    },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('Este código QR venció. Genera uno nuevo en tu computadora.');
    }
    if (session.status === 'consumed') {
      throw new BadRequestException('Esta foto ya fue enviada a tu computadora. Escanea un nuevo QR para otra captura.');
    }

    const imageDataUrl = String(body?.imageDataUrl || '').trim();
    if (!imageDataUrl.startsWith('data:image/')) {
      throw new BadRequestException('Debes adjuntar una imagen válida.');
    }
    if (imageDataUrl.length > MAX_IMAGE_DATA_URL_LEN) {
      throw new BadRequestException('La imagen es demasiado pesada. Intenta nuevamente.');
    }

    const mode: MobileCaptureMode =
      body?.mode && ['inventory_load', 'restock', 'audit', 'custom'].includes(body.mode)
        ? body.mode
        : 'inventory_load';
    const rawPrompt = String(body?.prompt || '').trim().slice(0, 500);
    const resolvedPrompt =
      rawPrompt ||
      (mode !== 'custom' ? MODE_DEFAULT_PROMPTS[mode] : MODE_DEFAULT_PROMPTS.inventory_load);

    session.imageDataUrl = imageDataUrl;
    session.mode = mode;
    session.prompt = resolvedPrompt;
    session.autoSend = body?.autoSend !== false;
    session.status = 'uploaded';

    return {
      ok: true,
      businessName: session.businessName,
      branchName: session.branchName,
    };
  }
}
