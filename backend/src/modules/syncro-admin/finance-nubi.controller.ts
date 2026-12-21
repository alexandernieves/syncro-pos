import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FinanceNubiService } from './finance-nubi.service';
import { FinanceGoogleCalendarService } from './finance-google-calendar.service';
import { requireFinanceScope } from './finance-access';
import { PrismaService } from '../prisma/prisma.service';

@Controller('syncro-admin/finance-nubi')
export class FinanceNubiController {
  constructor(
    private readonly nubi: FinanceNubiService,
    private readonly gcal: FinanceGoogleCalendarService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('google/auth-url')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  async googleAuthUrl(@Req() req: any) {
    await requireFinanceScope(this.prisma, req.user, 'personal');
    return { url: this.gcal.buildAuthUrl(req.user.id) };
  }

  @Get('google/callback')
  async googleCallback(@Query('code') code: string, @Query('state') state: string, @Res() res: Response) {
    try {
      const { email, gmailConnected, sheetsConnected } = await this.gcal.handleCallback(code, state);
      const services = ['Google Calendar', gmailConnected ? 'Gmail' : null, sheetsConnected ? 'Google Sheets' : null].filter(Boolean);
      const servicesLabel = services.join(', ');
      res.type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${servicesLabel} conectado</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#f7f5f0;color:#1a1815;padding:24px;text-align:center"><div style="max-width:380px;background:#fff;padding:28px;border-radius:24px;border:1px solid #e5e1d9"><h1 style="font-size:20px;margin:0 0 8px">${servicesLabel} conectado</h1><p style="font-size:14px;color:#5f5b52;margin:0 0 18px">${email ? `Cuenta vinculada: ${email}.` : 'Tu cuenta Google quedó vinculada.'} Nubi ya tiene acceso desde Telegram y WhatsApp.</p><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a href="/finanzas/nubi-whatsapp" style="display:inline-block;background:#F26B3A;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px">Volver a la PWA</a><a href="/dashboard/syncro/finanzas/nubi-whatsapp" style="display:inline-block;background:#ede9e0;color:#1a1815;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px">Ir a Syncro Central</a></div></div></body></html>`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo conectar Google Calendar';
      res.status(400).type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8"><title>Error</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#f7f5f0;color:#1a1815;padding:24px;text-align:center"><div style="max-width:360px;background:#fff;padding:24px;border-radius:20px;border:1px solid #e5e1d9"><h1 style="font-size:18px;margin:0 0 8px">No se pudo conectar</h1><p style="font-size:14px;color:#b91c1c">${msg}</p></div></body></html>`);
    }
  }

  @Delete('google')
  @UseGuards(JwtAuthGuard)
  async disconnectGoogle(@Req() req: any) {
    await requireFinanceScope(this.prisma, req.user, 'personal');
    return this.gcal.disconnect(req.user.id);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  settings(@Req() req: any) {
    return this.nubi.settings(req.user);
  }

  @Post('connect')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  connect(@Req() req: any) {
    return this.nubi.connect(req.user);
  }

  @Post('disconnect')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  disconnect(@Req() req: any) {
    return this.nubi.disconnect(req.user);
  }

  @Put('model')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setModel(@Req() req: any, @Body() body: { model?: string }) {
    return this.nubi.setModel(req.user, body?.model);
  }

  @Put('gemini-plan')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setGeminiPlan(@Req() req: any, @Body() body: { tier?: string; expiresAt?: string | null; note?: string | null }) {
    return this.nubi.setGeminiPlan(req.user, body);
  }

  @Put('ai-keys')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setAiKeys(
    @Req() req: any,
    @Body() body: { geminiApiKey?: string; openrouterApiKey?: string; fishAudioApiKey?: string },
  ) {
    return this.nubi.setAiKeys(req.user, body);
  }

  @Post('ai-keys/test')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  testAiKeys(@Req() req: any) {
    return this.nubi.testAiKeys(req.user);
  }

  @Put('persona')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setPersona(
    @Req() req: any,
    @Body() body: { name?: string; role?: string; company?: string; tone?: string; instructions?: string },
  ) {
    return this.nubi.setBotPersona(req.user, body);
  }

  @Put('memories')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setMemories(@Req() req: any, @Body() body: { notes?: unknown }) {
    return this.nubi.setMemories(req.user, body?.notes);
  }

  @Post('knowledge')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  upsertKnowledge(
    @Req() req: any,
    @Body() body: { id?: string; title?: string; content?: string; fileBase64?: string; mimeType?: string },
  ) {
    return this.nubi.upsertKnowledgeDoc(req.user, body);
  }

  @Delete('knowledge/:id')
  @UseGuards(JwtAuthGuard)
  deleteKnowledge(@Req() req: any, @Param('id') id: string) {
    return this.nubi.deleteKnowledgeDoc(req.user, id);
  }

  @Post('reminders')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  createReminder(
    @Req() req: any,
    @Body() body: { title?: string; date?: string; time?: string; repeat?: string; escalateVoice?: boolean; escalateMinutes?: number },
  ) {
    return this.nubi.createReminderApi(req.user, body);
  }

  @Patch('reminders/:id')
  @UseGuards(JwtAuthGuard)
  updateReminder(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { action?: 'done' | 'snooze' | 'toggleVoice'; snoozeMinutes?: number },
  ) {
    return this.nubi.updateReminderApi(req.user, id, body);
  }

  @Delete('reminders/:id')
  @UseGuards(JwtAuthGuard)
  deleteReminder(@Req() req: any, @Param('id') id: string) {
    return this.nubi.deleteReminderApi(req.user, id);
  }

  @Post('push/test')
  @UseGuards(JwtAuthGuard)
  testPush(@Req() req: any) {
    return this.nubi.testWebPush(req.user);
  }

  @Post('reset-brain')
  @UseGuards(JwtAuthGuard)
  resetBrain(@Req() req: any, @Body() body?: { clearReminders?: boolean }) {
    return this.nubi.resetBrain(req.user, body);
  }

  @Post('phones')
  @UseGuards(JwtAuthGuard)
  authorize(@Req() req: any, @Body() input: unknown) {
    return this.nubi.authorize(req.user, input);
  }

  @Delete('phones/:phone')
  @UseGuards(JwtAuthGuard)
  revoke(@Req() req: any, @Param('phone') phone: string) {
    return this.nubi.revoke(req.user, phone);
  }

  @Post('phones/:phone/code')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  code(@Req() req: any, @Param('phone') phone: string) {
    return this.nubi.issueCode(req.user, phone);
  }

  @Post('webhook')
  @HttpCode(200)
  webhook(@Query('token') token: unknown, @Body() payload: unknown) {
    return this.nubi.receive(token, payload);
  }

  @Post('telegram/connect')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  connectTelegram(@Req() req: any) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    const origin = host ? `${proto}://${host}/api` : undefined;
    return this.nubi.connectTelegram(req.user, origin);
  }

  @Post('telegram/disconnect')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  disconnectTelegram(@Req() req: any) {
    return this.nubi.disconnectTelegram(req.user);
  }

  @Put('telegram/paused')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  setTelegramPaused(@Req() req: any, @Body() body: { paused?: boolean }) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    const origin = host ? `${proto}://${host}/api` : undefined;
    return this.nubi.setTelegramPaused(req.user, Boolean(body?.paused), origin);
  }

  @Post('telegram/chats')
  @UseGuards(JwtAuthGuard)
  authorizeTelegram(@Req() req: any, @Body() input: unknown) {
    return this.nubi.authorizeTelegram(req.user, input);
  }

  @Delete('telegram/chats/:chatId')
  @UseGuards(JwtAuthGuard)
  revokeTelegram(@Req() req: any, @Param('chatId') chatId: string) {
    return this.nubi.revokeTelegram(req.user, chatId);
  }

  @Post('telegram/webhook')
  @HttpCode(200)
  telegramWebhook(@Headers('x-telegram-bot-api-secret-token') secret: unknown, @Body() payload: unknown) {
    return this.nubi.receiveTelegram(secret, payload);
  }
}
