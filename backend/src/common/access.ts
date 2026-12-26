import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { lookup } from 'dns/promises';
import { isIP } from 'net';

export type AuthUser = {
  id?: string | null;
  cu?: string;
  email?: string;
  role?: string | null;
  permissions?: string[] | null;
  branchIds?: string[] | null;
  businessId?: string | null;
};

const OWNER_ROLES = new Set(['ownerpos', 'owner', 'admin', 'superadmin']);
const LEGACY_MANAGER_ROLES = new Set([...OWNER_ROLES, 'manager', 'gerente', 'supervisor']);

export function isSyncroTeam(user?: AuthUser | null): boolean {
  return String(user?.role || '').trim().toLowerCase() === 'syncropos';
}

export function isClientAccount(user?: AuthUser | null): boolean {
  return String(user?.role || '').trim().toLowerCase() === 'client';
}

export function isOwnerRole(user?: AuthUser | null): boolean {
  return OWNER_ROLES.has(String(user?.role || '').trim().toLowerCase());
}

/** Matches frontend `isPosOnlyUser` in `lib/auth-helpers.ts`. */
export function isPosOnlyUser(user?: AuthUser | null): boolean {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  const perms = Array.isArray(user.permissions)
    ? user.permissions.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
    : [];
  if (role === 'pos') return true;
  if (perms.includes('pos') && !perms.some((p) => p !== 'pos')) return true;
  if (role === 'cajero' && perms.length === 0) return true;
  return false;
}

export function hasPrivilege(user: AuthUser | undefined | null, ...needed: string[]): boolean {
  if (!user) return false;
  if (isSyncroTeam(user)) return true;
  if (isClientAccount(user)) return false;

  const role = String(user.role || '').trim().toLowerCase();
  if (OWNER_ROLES.has(role)) return true;

  const perms = Array.isArray(user.permissions)
    ? user.permissions.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
    : [];
  if (perms.includes('all')) return true;
  if (needed.some((n) => perms.includes(n.toLowerCase()))) return true;
  if (perms.length === 0 && LEGACY_MANAGER_ROLES.has(role)) return true;
  return false;
}

export function assertStaff(
  user: AuthUser | undefined | null,
  message = 'Solo el personal autorizado del comercio puede acceder',
): asserts user is AuthUser {
  if (!user || isClientAccount(user)) {
    throw new ForbiddenException(message);
  }
}

export function assertPrivilege(user: AuthUser | undefined | null, ...needed: string[]) {
  assertStaff(user);
  if (!hasPrivilege(user, ...needed)) {
    throw new ForbiddenException('No tienes permisos suficientes para esta operación');
  }
}

export function assertManager(
  user: AuthUser | undefined | null,
  message = 'Solo el dueño o un administrador puede realizar esta acción',
) {
  assertStaff(user);
  if (!isOwnerRole(user) && !hasPrivilege(user, 'configuracion')) {
    throw new ForbiddenException(message);
  }
}

function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

/** Prevents SSRF on user-supplied image URLs by allowing only public HTTP(S) destinations. */
export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new BadRequestException('URL de imagen inválida');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Solo se permiten URLs http o https');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BadRequestException('Destino de URL no permitido');
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new BadRequestException('Destino de URL no permitido');
    return parsed;
  }
  try {
    const resolved = await lookup(host, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
      throw new BadRequestException('Destino de URL no permitido');
    }
  } catch (err) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException('No se pudo resolver el host de la imagen');
  }
  return parsed;
}
