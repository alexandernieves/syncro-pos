import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { financeNubiSecret } from './finance-nubi-transport';

export type GoogleCalendarTokenData = {
  refreshToken: string;
  accessToken?: string;
  expiresAt?: number;
  email?: string | null;
  scopes?: string[];
};

export type EmailSummary = {
  id: string;
  threadId?: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
};

export type EmailAttachmentInfo = {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
};

export type EmailDetail = EmailSummary & {
  to: string;
  body: string;
  attachments: EmailAttachmentInfo[];
};

export type CalendarEventInput = {
  summary: string;
  date: string; // YYYY-MM-DD
  startTime?: string | null; // HH:mm (optional -> all-day if omitted)
  durationMinutes?: number;
  description?: string | null;
};

const TIMEZONE = 'America/Caracas';
const SCOPE = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

@Injectable()
export class FinanceGoogleCalendarService {
  private readonly logger = new Logger(FinanceGoogleCalendarService.name);

  constructor(private readonly prisma: PrismaService) {}

  isConfigured() {
    return Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET);
  }

  private redirectUri() {
    if (process.env.GOOGLE_CALENDAR_REDIRECT_URI) return process.env.GOOGLE_CALENDAR_REDIRECT_URI;
    const root =
      process.env.SYNCRO_FINANCE_WHATSAPP_BACKEND_URL ??
      process.env.BACKEND_WEBHOOK_URL?.replace(/\/whatsapp\/webhook\/?$/, '') ??
      process.env.BACKEND_URL;
    if (!root) throw new ServiceUnavailableException('Configura GOOGLE_CALENDAR_REDIRECT_URI en el backend');
    return new URL('/syncro-admin/finance-nubi/google/callback', root).toString();
  }

  private signState(payload: string) {
    const secret = process.env.JWT_SECRET || financeNubiSecret();
    return createHmac('sha256', secret).update(`gcal:${payload}`).digest('base64url');
  }

  buildAuthUrl(userId: string) {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException('Falta configurar GOOGLE_CALENDAR_CLIENT_ID y GOOGLE_CALENDAR_CLIENT_SECRET en el servidor.');
    }
    const payload = Buffer.from(JSON.stringify({ userId, exp: Date.now() + 10 * 60_000 })).toString('base64url');
    const state = `${payload}.${this.signState(payload)}`;
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', process.env.GOOGLE_CALENDAR_CLIENT_ID!);
    url.searchParams.set('redirect_uri', this.redirectUri());
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('state', state);
    return url.toString();
  }

  async handleCallback(code: string, state: string) {
    if (!this.isConfigured()) throw new ServiceUnavailableException('Google Calendar no está configurado');
    const [payload, sig] = String(state || '').split('.');
    if (!payload || !sig) throw new BadRequestException('Estado OAuth inválido');
    const expected = this.signState(payload);
    if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      throw new BadRequestException('Firma OAuth inválida');
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { userId?: string; exp?: number };
    if (!parsed.userId || !parsed.exp || parsed.exp < Date.now()) {
      throw new BadRequestException('El enlace de conexión venció. Intenta de nuevo desde Syncro.');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,
        redirect_uri: this.redirectUri(),
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const tokenJson = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenJson?.access_token) {
      throw new BadRequestException('Google no pudo completar la autorización.');
    }

    let email: string | null = null;
    try {
      const info = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (info.ok) {
        const userInfo = await info.json();
        if (typeof userInfo?.email === 'string') email = userInfo.email;
      }
    } catch {
      // Optional email display
    }

    const scope = `personal:${parsed.userId}`;
    const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope } });
    const data = (existing?.data ?? { income: 0, grocery: 0, dining: 0, reserve: 0, payday1: 15, payday2: 31, obligations: [], debts: [] }) as Record<string, any>;
    const prevRefresh = data.googleCalendar?.refreshToken;
    const refreshToken = tokenJson.refresh_token || prevRefresh;
    if (!refreshToken) {
      throw new BadRequestException('Google no devolvió refresh_token. Revoca el acceso previo en tu cuenta Google e intenta de nuevo.');
    }

    const prevScopes = Array.isArray((data.googleCalendar as any)?.scopes)
      ? ((data.googleCalendar as any).scopes as string[])
      : [];
    const grantedScopes: string[] = typeof tokenJson.scope === 'string'
      ? tokenJson.scope.split(/\s+/).map((s: string) => s.trim()).filter(Boolean)
      : prevScopes;

    const googleCalendar: GoogleCalendarTokenData = {
      refreshToken,
      accessToken: tokenJson.access_token,
      expiresAt: Date.now() + Math.max(60, Number(tokenJson.expires_in ?? 3500) - 120) * 1000,
      email,
      scopes: grantedScopes,
    };

    const updated = { ...data, googleCalendar };
    await this.prisma.centralFinancePlan.upsert({
      where: { scope },
      create: { scope, data: updated as Prisma.InputJsonObject },
      update: { data: updated as Prisma.InputJsonObject },
    });
    return {
      email,
      gmailConnected: grantedScopes.some(s => s.includes('gmail')),
      sheetsConnected: grantedScopes.some(s => s.includes('spreadsheets') || s.includes('drive')),
    };
  }

  async getStatus(userId: string) {
    const scope = `personal:${userId}`;
    const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope } });
    const gcal = (existing?.data as Record<string, any> | null)?.googleCalendar as GoogleCalendarTokenData | undefined;
    const scopes = Array.isArray(gcal?.scopes) ? gcal.scopes : [];
    const connected = Boolean(gcal?.refreshToken);
    const gmailConnected = connected && scopes.some(s => s.includes('gmail'));
    const sheetsConnected = connected && scopes.some(s => s.includes('spreadsheets') || s.includes('drive'));
    return {
      configured: this.isConfigured(),
      connected,
      gmailConnected,
      sheetsConnected,
      email: gcal?.email ?? null,
    };
  }

  async disconnect(userId: string) {
    const scope = `personal:${userId}`;
    const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope } });
    if (!existing) return { ok: true };
    const data = { ...((existing.data ?? {}) as Record<string, any>) };
    delete data.googleCalendar;
    await this.prisma.centralFinancePlan.update({
      where: { scope },
      data: { data: data as Prisma.InputJsonObject },
    });
    return { ok: true };
  }

  private async getAccessToken(userId: string): Promise<string | null> {
    if (!this.isConfigured()) return null;
    const scope = `personal:${userId}`;
    const existing = await this.prisma.centralFinancePlan.findUnique({ where: { scope } });
    const data = (existing?.data ?? {}) as Record<string, any>;
    const gcal = data.googleCalendar as GoogleCalendarTokenData | undefined;
    if (!gcal?.refreshToken) return null;
    if (gcal.accessToken && gcal.expiresAt && gcal.expiresAt > Date.now()) {
      return gcal.accessToken;
    }
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,
        refresh_token: gcal.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.access_token) {
      this.logger.warn(`Google Calendar token refresh failed for user ${userId}`);
      return null;
    }
    const updated = {
      ...data,
      googleCalendar: {
        ...gcal,
        accessToken: json.access_token,
        expiresAt: Date.now() + Math.max(60, Number(json.expires_in ?? 3500) - 120) * 1000,
      },
    };
    await this.prisma.centralFinancePlan.update({
      where: { scope },
      data: { data: updated as Prisma.InputJsonObject },
    });
    return json.access_token as string;
  }

  async createEvent(userId: string, input: CalendarEventInput): Promise<{ id: string; htmlLink?: string }> {
    const token = await this.getAccessToken(userId);
    if (!token) {
      throw new Error('Tu Google Calendar aún no está conectado. Conéctalo en Syncro Central → Finanzas → Nubi WhatsApp.');
    }
    const duration = Math.max(15, Math.min(480, Math.round(input.durationMinutes ?? 60)));
    let start: Record<string, string>;
    let end: Record<string, string>;
    if (input.startTime && /^\d{2}:\d{2}$/.test(input.startTime)) {
      const startIso = `${input.date}T${input.startTime}:00-04:00`;
      const endMs = Date.parse(startIso) + duration * 60_000;
      const endParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date(endMs));
      const p = (type: string) => endParts.find(x => x.type === type)?.value ?? '00';
      const endIso = `${p('year')}-${p('month')}-${p('day')}T${p('hour')}:${p('minute')}:00-04:00`;
      start = { dateTime: startIso, timeZone: TIMEZONE };
      end = { dateTime: endIso, timeZone: TIMEZONE };
    } else {
      const nextDay = new Date(Date.parse(`${input.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      start = { date: input.date };
      end = { date: nextDay };
    }

    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: input.summary.slice(0, 200),
        description: input.description?.slice(0, 500) || 'Agendado por Nubi Finanzas',
        start,
        end,
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.id) {
      throw new Error('Google Calendar no pudo crear el evento. Intenta reconectar tu cuenta.');
    }
    return { id: json.id, htmlLink: json.htmlLink };
  }

  async updateEvent(userId: string, eventId: string, input: CalendarEventInput): Promise<{ id: string }> {
    const token = await this.getAccessToken(userId);
    if (!token) {
      throw new Error('Tu Google Calendar no está conectado.');
    }
    const duration = Math.max(15, Math.min(480, Math.round(input.durationMinutes ?? 60)));
    let start: Record<string, string>;
    let end: Record<string, string>;
    if (input.startTime && /^\d{2}:\d{2}$/.test(input.startTime)) {
      const startIso = `${input.date}T${input.startTime}:00-04:00`;
      const endMs = Date.parse(startIso) + duration * 60_000;
      const endParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date(endMs));
      const p = (type: string) => endParts.find(x => x.type === type)?.value ?? '00';
      const endIso = `${p('year')}-${p('month')}-${p('day')}T${p('hour')}:${p('minute')}:00-04:00`;
      start = { dateTime: startIso, timeZone: TIMEZONE };
      end = { dateTime: endIso, timeZone: TIMEZONE };
    } else {
      const nextDay = new Date(Date.parse(`${input.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      start = { date: input.date };
      end = { date: nextDay };
    }
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary: input.summary.slice(0, 200),
        ...(input.description ? { description: input.description.slice(0, 500) } : {}),
        start,
        end,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.id) throw new Error('Google Calendar no pudo reprogramar el evento.');
    return { id: json.id };
  }

  async deleteEvent(userId: string, eventId: string): Promise<void> {
    const token = await this.getAccessToken(userId);
    if (!token) throw new Error('Tu Google Calendar no está conectado.');
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      throw new Error('Google Calendar no pudo cancelar el evento.');
    }
  }

  async listUpcomingEvents(userId: string, days = 14): Promise<{ id: string; summary: string; start: string }[]> {
    const token = await this.getAccessToken(userId);
    if (!token) return [];
    const now = new Date();
    const max = new Date(now.getTime() + days * 86_400_000);
    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    url.searchParams.set('timeMin', now.toISOString());
    url.searchParams.set('timeMax', max.toISOString());
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', '20');
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    if (!res?.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.items) ? json.items : [];
    return items.map((item: any) => ({
      id: String(item.id || ''),
      summary: String(item.summary || 'Evento sin título'),
      start: String(item.start?.dateTime || item.start?.date || ''),
    }));
  }

  private decodeBase64Url(data?: string): string {
    if (!data) return '';
    try {
      const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
      return Buffer.from(normalized, 'base64').toString('utf8');
    } catch {
      return '';
    }
  }

  private extractEmailBody(payload: any): string {
    if (!payload) return '';
    if (payload.mimeType === 'text/plain' && payload.body?.data) {
      return this.decodeBase64Url(payload.body.data).trim();
    }
    const parts = Array.isArray(payload.parts) ? payload.parts : [];
    for (const part of parts) {
      const plain = this.extractEmailBody(part);
      if (plain && part.mimeType !== 'text/html') return plain;
    }
    if (payload.mimeType === 'text/html' && payload.body?.data) {
      return this.decodeBase64Url(payload.body.data)
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    for (const part of parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        return this.extractEmailBody(part);
      }
    }
    return payload.body?.data ? this.decodeBase64Url(payload.body.data).trim() : '';
  }

  private async requireGmailToken(userId: string): Promise<string> {
    const status = await this.getStatus(userId);
    if (!status.connected) {
      throw new Error('Tu cuenta Google aún no está conectada. Conéctala en Syncro → Nubi AI.');
    }
    if (!status.gmailConnected) {
      throw new Error('Falta autorizar el permiso de Gmail. Ve a Syncro / PWA → Nubi AI y pulsa "Reconectar Google (Calendar + Gmail)".');
    }
    const token = await this.getAccessToken(userId);
    if (!token) {
      throw new Error('La sesión de Google venció. Reconecta tu cuenta en Syncro → Nubi AI.');
    }
    return token;
  }

  private parseGmailError(status: number, bodyText: string): string {
    if (status === 403 && /disabled|has not been used/i.test(bodyText)) {
      return 'Falta activar "Gmail API" en tu proyecto de Google Cloud Console (APIs y servicios → Biblioteca → Gmail API).';
    }
    if (status === 401 || status === 403) {
      return 'Permiso de Gmail insuficiente o vencido. Reconecta Google en Syncro → Nubi AI.';
    }
    return `Gmail respondió ${status}: ${bodyText.slice(0, 180)}`;
  }

  async searchEmails(userId: string, query = '', maxResults = 8): Promise<EmailSummary[]> {
    const token = await this.requireGmailToken(userId);
    const limit = Math.max(1, Math.min(20, Math.round(maxResults || 8)));
    const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    listUrl.searchParams.set('maxResults', String(limit));
    if (query.trim()) listUrl.searchParams.set('q', query.trim());

    const listRes = await fetch(listUrl.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!listRes.ok) {
      throw new Error(this.parseGmailError(listRes.status, await listRes.text().catch(() => '')));
    }
    const listJson = await listRes.json().catch(() => null);
    const ids: { id: string; threadId?: string }[] = Array.isArray(listJson?.messages) ? listJson.messages : [];
    if (!ids.length) return [];

    const details: Array<EmailSummary | null> = await Promise.all(
      ids.slice(0, limit).map(async (item): Promise<EmailSummary | null> => {
        const msgUrl = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}`);
        msgUrl.searchParams.set('format', 'metadata');
        for (const header of ['From', 'Subject', 'Date']) msgUrl.searchParams.append('metadataHeaders', header);
        const res = await fetch(msgUrl.toString(), {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        if (!res?.ok) return null;
        const json = await res.json().catch(() => null);
        const headers: { name?: string; value?: string }[] = Array.isArray(json?.payload?.headers) ? json.payload.headers : [];
        const h = (name: string) => headers.find(x => x.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
        const labels: string[] = Array.isArray(json?.labelIds) ? json.labelIds : [];
        return {
          id: String(json?.id || item.id),
          threadId: json?.threadId ? String(json.threadId) : item.threadId,
          from: h('From'),
          subject: h('Subject') || '(Sin asunto)',
          date: h('Date'),
          snippet: String(json?.snippet || ''),
          unread: labels.includes('UNREAD'),
        };
      }),
    );

    return details.filter((d): d is EmailSummary => d !== null);
  }

  private extractEmailAttachments(payload: any, out: EmailAttachmentInfo[] = []): EmailAttachmentInfo[] {
    if (!payload) return out;
    if (payload.body?.attachmentId && payload.filename) {
      out.push({
        attachmentId: String(payload.body.attachmentId),
        filename: String(payload.filename),
        mimeType: String(payload.mimeType || 'application/octet-stream'),
        size: Number(payload.body.size || 0),
      });
    }
    const parts = Array.isArray(payload.parts) ? payload.parts : [];
    for (const part of parts) {
      this.extractEmailAttachments(part, out);
    }
    return out;
  }

  async readEmail(userId: string, messageId: string): Promise<EmailDetail> {
    const token = await this.requireGmailToken(userId);
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      throw new Error(this.parseGmailError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json();
    const headers: { name?: string; value?: string }[] = Array.isArray(json?.payload?.headers) ? json.payload.headers : [];
    const h = (name: string) => headers.find(x => x.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
    const labels: string[] = Array.isArray(json?.labelIds) ? json.labelIds : [];
    const body = (this.extractEmailBody(json?.payload) || String(json?.snippet || '')).slice(0, 6000);
    const attachments = this.extractEmailAttachments(json?.payload).slice(0, 10);
    return {
      id: String(json?.id || messageId),
      threadId: json?.threadId ? String(json.threadId) : undefined,
      from: h('From'),
      to: h('To'),
      subject: h('Subject') || '(Sin asunto)',
      date: h('Date'),
      snippet: String(json?.snippet || ''),
      unread: labels.includes('UNREAD'),
      body,
      attachments,
    };
  }

  async getEmailAttachment(userId: string, messageId: string, attachmentId: string): Promise<{ base64: string; size: number }> {
    const token = await this.requireGmailToken(userId);
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(18_000) },
    );
    if (!res.ok) {
      throw new Error(this.parseGmailError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json().catch(() => null);
    const raw = typeof json?.data === 'string' ? json.data : '';
    if (!raw) throw new Error('El adjunto está vacío o no se pudo descargar.');
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    return { base64, size: Number(json?.size || base64.length) };
  }

  private async requireSheetsToken(userId: string): Promise<string> {
    const status = await this.getStatus(userId);
    if (!status.connected) {
      throw new Error('Tu cuenta Google aún no está conectada. Conéctala en Syncro / PWA → Nubi AI.');
    }
    if (!status.sheetsConnected) {
      throw new Error('Falta autorizar Google Sheets y Drive. Pulsa "Reconectar Google" en Syncro / PWA → Nubi AI.');
    }
    const token = await this.getAccessToken(userId);
    if (!token) throw new Error('La sesión de Google venció. Reconecta tu cuenta en Nubi AI.');
    return token;
  }

  private parseSheetsError(status: number, bodyText: string): string {
    if (status === 403 && /disabled|has not been used/i.test(bodyText)) {
      return 'Falta activar "Google Sheets API" (y "Google Drive API") en Google Cloud Console → Biblioteca.';
    }
    if (status === 401 || status === 403) {
      return 'Permiso de Google Sheets insuficiente o vencido. Reconecta Google en Nubi AI.';
    }
    return `Google Sheets respondió ${status}: ${bodyText.slice(0, 180)}`;
  }

  async createSpreadsheet(
    userId: string,
    input: { title: string; sheetTitle?: string; headers: string[]; rows: (string | number | boolean)[][] },
  ): Promise<{ spreadsheetId: string; url: string; rowCount: number }> {
    const token = await this.requireSheetsToken(userId);
    const title = String(input.title || 'Reporte Syncro').trim().slice(0, 120);
    const sheetTitle = String(input.sheetTitle || 'Datos').trim().slice(0, 50) || 'Datos';

    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: sheetTitle, gridProperties: { frozenRowCount: 1 } } }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!createRes.ok) {
      throw new Error(this.parseSheetsError(createRes.status, await createRes.text().catch(() => '')));
    }
    const created = await createRes.json();
    const spreadsheetId = String(created.spreadsheetId);
    const url = String(created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`);
    const sheetId = Number(created.sheets?.[0]?.properties?.sheetId ?? 0);

    const values = [input.headers, ...(Array.isArray(input.rows) ? input.rows : [])];
    if (values.length) {
      const range = encodeURIComponent(`'${sheetTitle.replace(/'/g, "''")}'!A1`);
      const putRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!putRes.ok) {
        throw new Error(this.parseSheetsError(putRes.status, await putRes.text().catch(() => '')));
      }
      // Bold header row cleanly
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: [{
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: { userEnteredFormat: { textFormat: { bold: true } } },
              fields: 'userEnteredFormat.textFormat.bold',
            },
          }],
        }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }

    return { spreadsheetId, url, rowCount: Array.isArray(input.rows) ? input.rows.length : 0 };
  }

  async readSpreadsheet(userId: string, spreadsheetId: string, range = 'A1:Z100'): Promise<{ range: string; values: unknown[][] }> {
    const token = await this.requireSheetsToken(userId);
    const cleanId = String(spreadsheetId || '').trim();
    if (!cleanId) throw new Error('Falta el spreadsheetId de Google Sheets.');
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(range)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) },
    );
    if (!res.ok) {
      throw new Error(this.parseSheetsError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json();
    return { range: String(json?.range || range), values: Array.isArray(json?.values) ? json.values : [] };
  }

  async appendSpreadsheetRows(userId: string, spreadsheetId: string, rows: (string | number | boolean)[][], range = 'A1') {
    const token = await this.requireSheetsToken(userId);
    const cleanId = String(spreadsheetId || '').trim();
    if (!cleanId || !Array.isArray(rows) || !rows.length) throw new Error('Falta spreadsheetId o filas a agregar.');
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: rows }),
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!res.ok) {
      throw new Error(this.parseSheetsError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json().catch(() => null);
    return { updatedRows: Number(json?.updates?.updatedRows ?? rows.length) };
  }

  private encodeMimeEmail(input: { to: string; subject: string; body: string }): string {
    const to = String(input.to || '').replace(/[\r\n]+/g, ' ').trim();
    const subject = String(input.subject || '').replace(/[\r\n]+/g, ' ').trim();
    const body = String(input.body || '').trim();
    if (!to || !subject || !body) {
      throw new Error('Indica destinatario (to), asunto (subject) y cuerpo (body) del correo.');
    }
    const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
    const mime = [
      `To: ${to}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      body,
    ].join('\r\n');
    return Buffer.from(mime, 'utf8').toString('base64url');
  }

  async createEmailDraft(userId: string, input: { to: string; subject: string; body: string }): Promise<{ id: string }> {
    const token = await this.requireGmailToken(userId);
    const raw = this.encodeMimeEmail(input);
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { raw } }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      throw new Error(this.parseGmailError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json().catch(() => null);
    return { id: String(json?.id || 'draft') };
  }

  async sendEmail(userId: string, input: { to: string; subject: string; body: string }): Promise<{ id: string }> {
    const token = await this.requireGmailToken(userId);
    const raw = this.encodeMimeEmail(input);
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      throw new Error(this.parseGmailError(res.status, await res.text().catch(() => '')));
    }
    const json = await res.json().catch(() => null);
    return { id: String(json?.id || 'sent') };
  }
}

