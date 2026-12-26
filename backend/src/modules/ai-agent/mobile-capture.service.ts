import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AiAgentService } from './ai-agent.service';

export type MobileCaptureMode = 'inventory_load' | 'restock' | 'audit' | 'custom';

export interface MobileCaptureBatch {
  batchId: string;
  images: string[];
  mode: MobileCaptureMode;
  prompt: string;
  autoSend: boolean;
  validationSummary?: string;
}

export interface MobileCaptureResult {
  batchId: string;
  state: 'queued' | 'processing' | 'completed' | 'error';
  summary?: string;
}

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
  pendingBatches: MobileCaptureBatch[];
  lastResult: MobileCaptureResult | null;
}

const SESSION_TTL_MS = 15 * 60_000;
const MAX_IMAGES_PER_BATCH = 5;
const MAX_IMAGE_DATA_URL_LEN = 8_000_000;

const MODE_DEFAULT_PROMPTS: Record<Exclude<MobileCaptureMode, 'custom'>, string> = {
  inventory_load: 'Registra estos productos en el inventario',
  restock: 'Suma estas cantidades al inventario existente (ingreso de mercancía)',
  audit: 'Toma estas cantidades como conteo físico y finaliza la auditoría de inventario',
};

@Injectable()
export class MobileCaptureService {
  private readonly sessions = new Map<string, MobileCaptureSession>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => AiAgentService))
    private readonly aiAgent: AiAgentService,
  ) {}

  private prune() {
    const now = Date.now();
    for (const [k, s] of this.sessions) {
      if (s.expiresAt < now) {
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
      pendingBatches: [],
      lastResult: null,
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

    const batch = session.pendingBatches.shift();
    if (batch) {
      session.lastResult = {
        batchId: batch.batchId,
        state: 'processing',
        summary: batch.validationSummary || 'Procesando foto(s) en Nubi...',
      };
      return {
        status: 'uploaded' as const,
        batchId: batch.batchId,
        images: batch.images,
        imageDataUrl: batch.images[0],
        mode: batch.mode,
        prompt: batch.prompt,
        autoSend: batch.autoSend,
      };
    }

    return {
      status: 'waiting' as const,
      expiresAt: session.expiresAt,
    };
  }

  reportResult(
    token: string,
    actor: { userId: string; businessId: string },
    body: { batchId?: string; ok?: boolean; summary?: string },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session) return { ok: false };
    if (session.userId !== actor.userId || session.businessId !== actor.businessId) {
      throw new ForbiddenException('No autorizado.');
    }

    session.lastResult = {
      batchId: String(body?.batchId || session.lastResult?.batchId || ''),
      state: body?.ok === false ? 'error' : 'completed',
      summary: String(body?.summary || '').trim().slice(0, 600),
    };
    return { ok: true };
  }

  getPublicInfo(token: string) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('Este código QR venció. Genera uno nuevo en tu computadora.');
    }

    return {
      valid: true,
      businessName: session.businessName,
      branchName: session.branchName,
      userName: session.userName,
      expiresAt: session.expiresAt,
      lastResult: session.lastResult,
    };
  }

  async uploadFromPhone(
    token: string,
    body: {
      imageDataUrl?: string;
      images?: string[];
      mode?: MobileCaptureMode;
      prompt?: string;
      autoSend?: boolean;
      forceOverride?: boolean;
    },
  ) {
    this.prune();
    const session = this.sessions.get(String(token || '').trim());
    if (!session || session.expiresAt < Date.now()) {
      throw new NotFoundException('Este código QR venció. Genera uno nuevo en tu computadora.');
    }

    const rawImages = Array.isArray(body?.images) && body.images.length
      ? body.images
      : body?.imageDataUrl
        ? [body.imageDataUrl]
        : [];

    const images = rawImages
      .slice(0, MAX_IMAGES_PER_BATCH)
      .map((u) => String(u || '').trim())
      .filter((u) => u.startsWith('data:image/'));

    if (!images.length) {
      throw new BadRequestException('Debes adjuntar al menos una foto válida.');
    }
    if (images.some((u) => u.length > MAX_IMAGE_DATA_URL_LEN)) {
      throw new BadRequestException('Una de las fotos es demasiado pesada. Intenta nuevamente.');
    }

    const mode: MobileCaptureMode =
      body?.mode && ['inventory_load', 'restock', 'audit', 'custom'].includes(body.mode)
        ? body.mode
        : 'inventory_load';

    const validation = await this.aiAgent.validateInventoryImages({
      businessId: session.businessId,
      businessName: session.businessName,
      mode,
      images,
    });

    const canPass = validation.valid || (Boolean(body?.forceOverride) && validation.allowOverride);
    if (!canPass) {
      return {
        ok: false,
        validation,
        businessName: session.businessName,
        branchName: session.branchName,
      };
    }

    const rawPrompt = String(body?.prompt || '').trim().slice(0, 500);
    const resolvedPrompt =
      rawPrompt ||
      (mode !== 'custom' ? MODE_DEFAULT_PROMPTS[mode] : MODE_DEFAULT_PROMPTS.inventory_load);

    const batchId = randomBytes(12).toString('base64url');
    session.expiresAt = Date.now() + SESSION_TTL_MS; // refresh session TTL on active multi-use
    session.pendingBatches.push({
      batchId,
      images,
      mode,
      prompt: resolvedPrompt,
      autoSend: body?.autoSend !== false,
      validationSummary: validation.title,
    });
    session.lastResult = {
      batchId,
      state: 'queued',
      summary: `${images.length} ${images.length === 1 ? 'foto enviada' : 'fotos enviadas'} a Nubi Desktop`,
    };

    return {
      ok: true,
      batchId,
      validation,
      businessName: session.businessName,
      branchName: session.branchName,
    };
  }
}
