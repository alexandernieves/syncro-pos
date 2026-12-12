import { Controller, Get, Logger, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Koenyx's WhatsApp inbox inside Syncro (Clientes → Inbox de WhatsApp).
 *
 * The browser never sees the API key (KOENYX_API_KEY, server env only): it asks this endpoint,
 * behind Syncro's login, for a short-lived token (12 h) minted server-to-server for the signed-in
 * user's email, and puts it in the iframe's hash.
 *
 * One API key belongs to ONE Koenyx organization, and this server hosts many businesses, so the
 * inbox is only on for the businesses listed in KOENYX_BUSINESS_IDS (golden rule: a business
 * never sees another one's chats).
 */
const TIMEOUT_MS = 10_000;

@Controller('inbox')
@UseGuards(JwtAuthGuard)
export class InboxController {
  private readonly logger = new Logger('KoenyxInbox');

  constructor(private readonly prisma: PrismaService) {}

  private enabledFor(user: any) {
    const ids = (process.env.KOENYX_BUSINESS_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
    return !!process.env.KOENYX_API_KEY && !!user?.businessId && user.role !== 'client' && user.role !== 'syncropos' && ids.includes(user.businessId);
  }

  /** Whether this business has the inbox (the menu item shows only then). */
  @Get('status')
  status(@Req() req: any) {
    return { enabled: this.enabledFor(req.user) };
  }

  /** A fresh embed token for the signed-in user. Status and body are passed through as Koenyx sends them. */
  @Get('token')
  async token(@Req() req: any, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    if (!this.enabledFor(req.user)) {
      return res.status(403).json({ message: 'El inbox de WhatsApp no está activo para este negocio.' });
    }
    // The identity comes from Syncro's session, never from the browser
    const user = await this.prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true, name: true } });
    if (!user?.email) return res.status(403).json({ message: 'Tu usuario no tiene correo.' });

    const base = (process.env.KOENYX_URL || 'https://app.theandeans.com').replace(/\/+$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(`${base}/api/public/v1/embed/sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.KOENYX_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, name: user.name || undefined }),
        signal: ctrl.signal,
      });
      const body = await r.json().catch(() => ({}));
      // Never log the key or the token: only the status
      if (!r.ok) this.logger.warn(`Koenyx embed session ${r.status} for business ${req.user.businessId}`);
      return res.status(r.status).json(body);
    } catch (e: any) {
      this.logger.warn(`Koenyx unreachable: ${e?.name === 'AbortError' ? 'timeout' : 'network error'}`);
      return res.status(502).json({ message: 'No se pudo conectar con el inbox. Intenta de nuevo.' });
    } finally {
      clearTimeout(timer);
    }
  }
}
