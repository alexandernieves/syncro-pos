import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

export type AiKeyKind = 'gemini' | 'openrouter' | 'fish';
export type AiKeySource = 'panel' | 'env' | 'none';

const SCOPE = 'system:ai-keys';
const CACHE_TTL_MS = 30_000;

type StoredKeys = {
  geminiEnc?: string | null;
  openrouterEnc?: string | null;
  fishEnc?: string | null;
  updatedAt?: string;
};

let cache: { at: number; keys: Partial<Record<AiKeyKind, string>> } | null = null;

function deriveMasterKey(): Buffer | null {
  const secret =
    process.env.JWT_SECRET?.trim() ||
    process.env.SYNCRO_FINANCE_WHATSAPP_WEBHOOK_SECRET?.trim() ||
    '';
  if (!secret) return null;
  return scryptSync(secret, 'syncro-ai-runtime-keys-v1', 32);
}

function encryptValue(plain: string): string {
  const master = deriveMasterKey();
  if (!master) throw new Error('Falta secreto maestro del servidor para cifrar la clave.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', master, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptValue(token: string | null | undefined): string {
  if (!token || !token.startsWith('v1:')) return '';
  const master = deriveMasterKey();
  if (!master) return '';
  try {
    const [, ivB64, tagB64, dataB64] = token.split(':');
    const decipher = createDecipheriv('aes-256-gcm', master, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8').trim();
  } catch {
    return '';
  }
}

function envKeyOf(kind: AiKeyKind): string {
  if (kind === 'gemini') return process.env.GEMINI_API_KEY?.trim() || '';
  if (kind === 'openrouter') return process.env.OPENROUTER_API_KEY?.trim() || '';
  return process.env.FISH_AUDIO_API_KEY?.trim() || '';
}

async function loadPanelKeys(prisma: PrismaService): Promise<Partial<Record<AiKeyKind, string>>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.keys;
  }
  try {
    const row = await prisma.centralFinancePlan.findUnique({ where: { scope: SCOPE } });
    const data = (row?.data ?? {}) as StoredKeys;
    const keys: Partial<Record<AiKeyKind, string>> = {
      gemini: decryptValue(data.geminiEnc) || undefined,
      openrouter: decryptValue(data.openrouterEnc) || undefined,
      fish: decryptValue(data.fishEnc) || undefined,
    };
    cache = { at: Date.now(), keys };
    return keys;
  } catch {
    return {};
  }
}

export function getCachedRuntimeAiKey(kind: AiKeyKind): string {
  const fromPanel = cache?.keys?.[kind]?.trim();
  return fromPanel || envKeyOf(kind);
}

export async function resolveRuntimeAiKey(prisma: PrismaService, kind: AiKeyKind): Promise<string> {
  const panel = await loadPanelKeys(prisma);
  return panel[kind]?.trim() || envKeyOf(kind);
}

export async function getRuntimeAiKeysStatus(prisma: PrismaService): Promise<
  Record<AiKeyKind, { configured: boolean; source: AiKeySource }>
> {
  const panel = await loadPanelKeys(prisma);
  const statusOf = (kind: AiKeyKind) => {
    if (panel[kind]?.trim()) return { configured: true, source: 'panel' as const };
    if (envKeyOf(kind)) return { configured: true, source: 'env' as const };
    return { configured: false, source: 'none' as const };
  };
  return {
    gemini: statusOf('gemini'),
    openrouter: statusOf('openrouter'),
    fish: statusOf('fish'),
  };
}

export async function saveSystemAiKeys(
  prisma: PrismaService,
  input: { geminiApiKey?: string; openrouterApiKey?: string; fishAudioApiKey?: string },
) {
  const existing = await prisma.centralFinancePlan.findUnique({ where: { scope: SCOPE } });
  const prev = (existing?.data ?? {}) as StoredKeys;
  const next: StoredKeys = { ...prev, updatedAt: new Date().toISOString() };

  const applyField = (raw: string | undefined, target: 'geminiEnc' | 'openrouterEnc' | 'fishEnc') => {
    if (raw === undefined) return;
    const trimmed = raw.trim();
    next[target] = trimmed ? encryptValue(trimmed) : null;
  };

  applyField(input.geminiApiKey, 'geminiEnc');
  applyField(input.openrouterApiKey, 'openrouterEnc');
  applyField(input.fishAudioApiKey, 'fishEnc');

  await prisma.centralFinancePlan.upsert({
    where: { scope: SCOPE },
    create: { scope: SCOPE, data: next as unknown as Prisma.InputJsonObject },
    update: { data: next as unknown as Prisma.InputJsonObject },
  });
  cache = null;
  await loadPanelKeys(prisma);
  return getRuntimeAiKeysStatus(prisma);
}
