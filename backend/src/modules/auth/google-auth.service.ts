import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { AuthService } from './auth.service';

interface OAuthStatePayload {
  nonce: string;
  origin: string;
  remember: boolean;
  exp: number;
}

interface ExchangeRecord {
  access_token: string;
  user: any;
  isNewUser: boolean;
  remember: boolean;
  exp: number;
}

const STATE_TTL_MS = 10 * 60_000;
const EXCHANGE_TTL_MS = 2 * 60_000;

@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);
  private readonly exchanges = new Map<string, ExchangeRecord>();

  constructor(private readonly authService: AuthService) {}

  private credentials() {
    const clientId = (process.env.GOOGLE_AUTH_CLIENT_ID || process.env.GOOGLE_CALENDAR_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_AUTH_CLIENT_SECRET || process.env.GOOGLE_CALENDAR_CLIENT_SECRET || '').trim();
    return { clientId, clientSecret };
  }

  isConfigured() {
    const { clientId, clientSecret } = this.credentials();
    return Boolean(clientId && clientSecret);
  }

  private signingSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('[GoogleAuthService] JWT_SECRET is not set');
    return secret;
  }

  private signState(payloadB64: string) {
    return createHmac('sha256', this.signingSecret())
      .update(`gauth:${payloadB64}`)
      .digest('base64url');
  }

  private requestOrigin(req: Request): string | null {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (!rawHost) return null;
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';
    const cleanHost = rawHost.replace(/\.(?=(:\d+)?$)/, '');
    return `${proto}://${cleanHost}`;
  }

  private isAllowedOrigin(candidate: string, req: Request): string | null {
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      const origin = u.origin.replace(/\.(?=(:\d+)?$)/, '');
      const hostname = u.hostname.toLowerCase();

      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        return origin;
      }

      const reqOrig = this.requestOrigin(req);
      if (reqOrig && origin === reqOrig) return origin;

      const allowed = (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim().replace(/\.(?=(:\d+)?$)/, ''))
        .filter(Boolean);
      if (allowed.includes(origin)) return origin;

      const configuredRedirect = process.env.GOOGLE_AUTH_REDIRECT_URI || process.env.GOOGLE_CALENDAR_REDIRECT_URI;
      if (configuredRedirect) {
        try {
          if (new URL(configuredRedirect).origin === origin) return origin;
        } catch {
          // ignore malformed env URL
        }
      }

      if (origin.endsWith('.onrender.com')) return origin;
      return null;
    } catch {
      return null;
    }
  }

  resolveFrontendOrigin(req: Request, rawOrigin?: string): string {
    if (rawOrigin) {
      const checked = this.isAllowedOrigin(rawOrigin, req);
      if (checked) return checked;
    }
    const configuredRedirect = process.env.GOOGLE_AUTH_REDIRECT_URI || process.env.GOOGLE_CALENDAR_REDIRECT_URI;
    if (configuredRedirect) {
      try {
        return new URL(configuredRedirect).origin;
      } catch {
        // ignore
      }
    }
    const reqOrig = this.requestOrigin(req);
    if (reqOrig) {
      try {
        const u = new URL(reqOrig);
        // Local dev: backend runs on :9000 while frontend runs on :3000
        if ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && u.port === '9000') {
          return `${u.protocol}//${u.hostname}:3000`;
        }
        return reqOrig;
      } catch {
        // ignore
      }
    }
    return 'http://localhost:3000';
  }

  resolveRedirectUri(req: Request): string {
    if (process.env.GOOGLE_AUTH_REDIRECT_URI?.trim()) {
      return process.env.GOOGLE_AUTH_REDIRECT_URI.trim();
    }
    if (process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim()) {
      const derived = process.env.GOOGLE_CALENDAR_REDIRECT_URI.trim().replace(
        /\/syncro-admin\/finance-nubi\/google\/callback$/,
        '/auth/google/callback',
      );
      if (derived !== process.env.GOOGLE_CALENDAR_REDIRECT_URI.trim()) {
        return derived;
      }
    }
    const reqOrig = this.requestOrigin(req) || 'http://localhost:9000';
    const u = new URL(reqOrig);
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    return isLocal
      ? `${u.origin}/auth/google/callback`
      : `${u.origin}/api/auth/google/callback`;
  }

  buildAuthUrl(req: Request, rawOrigin?: string, remember?: boolean): { url: string; frontendOrigin: string } {
    const frontendOrigin = this.resolveFrontendOrigin(req, rawOrigin);
    const { clientId } = this.credentials();
    if (!this.isConfigured()) {
      throw new BadRequestException('Falta configurar GOOGLE_AUTH_CLIENT_ID y GOOGLE_AUTH_CLIENT_SECRET en el servidor.');
    }

    const payload: OAuthStatePayload = {
      nonce: randomBytes(16).toString('hex'),
      origin: frontendOrigin,
      remember: Boolean(remember),
      exp: Date.now() + STATE_TTL_MS,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const state = `${payloadB64}.${this.signState(payloadB64)}`;

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', this.resolveRedirectUri(req));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('state', state);

    return { url: url.toString(), frontendOrigin };
  }

  parseState(rawState?: string): OAuthStatePayload {
    const [payloadB64, sig] = String(rawState || '').split('.');
    if (!payloadB64 || !sig) {
      throw new BadRequestException('Estado de autenticación inválido.');
    }
    const expected = this.signState(payloadB64);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Firma de autenticación inválida.');
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as OAuthStatePayload;
    if (!parsed?.exp || parsed.exp < Date.now() || !parsed.origin) {
      throw new BadRequestException('La solicitud con Google expiró. Intenta nuevamente.');
    }
    return parsed;
  }

  async handleCallback(req: Request, code: string, stateRaw: string): Promise<{ redirectUrl: string }> {
    const parsedState = this.parseState(stateRaw);
    const frontendOrigin = this.resolveFrontendOrigin(req, parsedState.origin);
    const { clientId, clientSecret } = this.credentials();

    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google Auth no está configurado en el servidor.');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: this.resolveRedirectUri(req),
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const tokenJson = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenJson?.access_token) {
      this.logger.warn(`Google token exchange failed: ${tokenRes.status}`);
      throw new UnauthorizedException('Google no pudo validar el inicio de sesión.');
    }

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    const info = await infoRes.json().catch(() => null);
    if (!infoRes.ok || !info?.email) {
      throw new UnauthorizedException('No se pudo obtener el correo de Google.');
    }
    if (info.email_verified !== true) {
      throw new UnauthorizedException('Tu cuenta de Google debe tener el correo verificado.');
    }

    const authResult = await this.authService.loginOrRegisterWithGoogle({
      email: String(info.email),
      name: typeof info.name === 'string' ? info.name : undefined,
      givenName: typeof info.given_name === 'string' ? info.given_name : undefined,
      picture: typeof info.picture === 'string' ? info.picture : undefined,
    });

    const exchangeCode = randomBytes(24).toString('base64url');
    this.pruneExchanges();
    this.exchanges.set(exchangeCode, {
      access_token: authResult.access_token,
      user: authResult.user,
      isNewUser: authResult.isNewUser,
      remember: parsedState.remember,
      exp: Date.now() + EXCHANGE_TTL_MS,
    });

    return {
      redirectUrl: `${frontendOrigin}/login/?google_code=${encodeURIComponent(exchangeCode)}`,
    };
  }

  exchangeCode(code: string) {
    this.pruneExchanges();
    const key = String(code || '').trim();
    if (!key) throw new BadRequestException('Código de sesión inválido.');
    const record = this.exchanges.get(key);
    this.exchanges.delete(key); // single-use
    if (!record || record.exp < Date.now()) {
      throw new UnauthorizedException('El enlace de acceso expiró. Intenta nuevamente con Google.');
    }
    return {
      access_token: record.access_token,
      user: record.user,
      isNewUser: record.isNewUser,
      remember: record.remember,
    };
  }

  private pruneExchanges() {
    const now = Date.now();
    for (const [k, v] of this.exchanges) {
      if (v.exp < now) this.exchanges.delete(k);
    }
  }
}
