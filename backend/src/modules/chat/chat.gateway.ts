import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type { Prisma } from '@prisma/client';
import { ChatService } from './chat.service';
import { PushService } from './push.service';
import { PrismaService } from '../prisma/prisma.service';
import { PosScannerService } from './pos-scanner.service';

interface AuthedSocketData {
  userId: string;
  role: string;
  businessId?: string;
  scannerToken?: string;
}

/** A live remote-assistance session: the Syncro team sees (and, if allowed, uses) a business's screen. */
interface RemoteSession {
  id: string;
  businessId: string;
  adminUserId: string;
  adminName: string;
  adminSocketId: string;
  businessSocketId?: string;
  businessUserId?: string;
  status: 'PENDING' | 'ACTIVE' | 'ENDED';
  control: boolean;
  /** What Syncro asked to see: Syncro's window, or the whole computer (desktop app only) */
  requested: 'window' | 'screen';
  /** What the business accepted */
  scope: 'window' | 'screen';
  createdAt: number;
  startedAt?: number;
}

/** Card messages (module offers, request updates) carry this alongside the plain text. */
const ackSecret = () => process.env.JWT_SECRET || 'syncro-pos-secret-key-2025';
const ackSig = (messageId: string) => createHmac('sha256', `delivery:${ackSecret()}`).update(messageId).digest('base64url').slice(0, 32);
/** Token the service worker sends back when a notification reached the device (no login needed). */
export const deliveryToken = (messageId: string) => `${messageId}.${ackSig(messageId)}`;
export function readDeliveryToken(token: string): string | null {
  const [id, sig] = String(token || '').split('.');
  if (!id || !sig) return null;
  const want = Buffer.from(ackSig(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

export type ChatExtra = { meta?: Record<string, unknown>; requestId?: string | null; type?: string };

@WebSocketGateway({
  cors: {
    origin: '*',
  }
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger('ChatGateway');
  /** Open sockets of the Syncro team, to tell businesses whether someone is there */
  private supportSockets = 0;
  /** Open screens per business (someone signed in with Syncro open), for "En línea" in the support inbox */
  private businessSockets = new Map<string, number>();
  private posScannerPhones = new Map<string, number>();
  private remote = new Map<string, RemoteSession>();

  constructor(
    private readonly chatService: ChatService,
    private readonly pushService: PushService,
    private readonly prisma: PrismaService,
    private readonly posScannerService: PosScannerService,
  ) {
    this.logger.log('ChatGateway initialized');
  }

  /** Identity comes from the verified JWT (or paired POS scanner token) — never arbitrary client fields. */
  private authenticate(client: Socket): AuthedSocketData | null {
    let token = client.handshake.auth?.token as string | undefined;
    if (token) {
      if (token.startsWith('Bearer ')) token = token.slice(7);
      try {
        const secret = process.env.JWT_SECRET || 'syncro-pos-secret-key-2025';
        const decoded = jwt.verify(token, secret) as any;
        return { userId: decoded.sub, role: decoded.role, businessId: decoded.businessId };
      } catch (err: any) {
        this.logger.warn(`Socket auth failed for ${client.id}: ${err.message}`);
        return null;
      }
    }

    const scannerToken = client.handshake.auth?.scannerToken as string | undefined;
    if (scannerToken) {
      const s = this.posScannerService.getSessionForSocket(scannerToken);
      if (!s) return null;
      return { userId: s.userId, role: 'pos-scanner', businessId: s.businessId, scannerToken: s.token };
    }

    return null;
  }

  async handleConnection(client: Socket) {
    const auth = this.authenticate(client);
    if (!auth) {
      client.disconnect(true);
      return;
    }
    client.data = auth;

    if (auth.role === 'pos-scanner' && auth.scannerToken) {
      const room = `pos_scanner_${auth.scannerToken}`;
      client.join(room);
      const count = (this.posScannerPhones.get(auth.scannerToken) ?? 0) + 1;
      this.posScannerPhones.set(auth.scannerToken, count);
      this.posScannerService.setPhoneConnected(auth.scannerToken, true);
      const session = this.posScannerService.getSessionForSocket(auth.scannerToken);
      this.server.to(room).emit('pos:phone-status', { connected: true });
      if (session) {
        client.emit('pos:scanner-status', {
          active: session.alwaysOn || session.scannerOpen,
          alwaysOn: session.alwaysOn,
          scannerOpen: session.scannerOpen,
        });
      }
      return;
    }

    client.join(`user_${auth.userId}`);
    if (auth.role === 'syncropos') {
      // The Syncro team gets every conversation's updates for its inbox
      client.join('support');
      if (++this.supportSockets === 1) this.server.emit('supportPresence', { online: true });
    } else if (auth.businessId && auth.role !== 'client') {
      // Every screen of the business hears about new support messages (not its customers' portal)
      client.join(`business_${auth.businessId}`);
      const n = (this.businessSockets.get(auth.businessId) ?? 0) + 1;
      this.businessSockets.set(auth.businessId, n);
      if (n === 1) this.server.to('support').emit('businessPresence', { businessId: auth.businessId, online: true });
    }
    await this.prisma.user.update({ where: { id: auth.userId }, data: { lastSeen: new Date() } }).catch(() => undefined);
    // Opening Syncro receives what was waiting (like a phone coming back online)
    if (auth.role === 'syncropos') void this.markDelivered({ sender: { role: { not: 'syncropos' } } });
    else if (auth.businessId && auth.role !== 'client') void this.markDelivered({ sender: { role: 'syncropos' }, conversation: { businessId: auth.businessId } });
  }

  /**
   * Messages that reached a device of the other side: gray double check on the sender's screen.
   * Both sides hear it (the conversation, the support inbox and the business's screens).
   */
  async markDelivered(where: Prisma.MessageWhereInput) {
    try {
      const rows = await this.prisma.message.findMany({
        where: { ...where, deliveredAt: null },
        select: { id: true, conversationId: true, conversation: { select: { businessId: true } } },
        take: 500,
      });
      if (!rows.length) return;
      const at = new Date();
      await this.prisma.message.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { deliveredAt: at } });
      const by = new Map<string, { businessId: string | null; ids: string[] }>();
      for (const r of rows) {
        const g = by.get(r.conversationId) ?? { businessId: r.conversation.businessId, ids: [] };
        g.ids.push(r.id);
        by.set(r.conversationId, g);
      }
      for (const [conversationId, g] of by) {
        let target = this.server.to(`conv_${conversationId}`).to('support');
        if (g.businessId) target = target.to(`business_${g.businessId}`);
        target.emit('messagesDelivered', { conversationId, ids: g.ids, at });
      }
    } catch (e: any) {
      this.logger.warn(`markDelivered: ${e.message}`);
    }
  }

  /** A screen of the other side got a message live (support notice): it's delivered. */
  @SubscribeMessage('delivered')
  async handleDelivered(@ConnectedSocket() client: Socket, @MessageBody() data: { messageId?: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || typeof data?.messageId !== 'string') return;
    if (auth.role === 'syncropos') await this.markDelivered({ id: data.messageId, sender: { role: { not: 'syncropos' } } });
    else if (auth.businessId && auth.role !== 'client') await this.markDelivered({ id: data.messageId, sender: { role: 'syncropos' }, conversation: { businessId: auth.businessId } });
  }

  async handleDisconnect(client: Socket) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth?.userId) return;

    if (auth.role === 'pos-scanner' && auth.scannerToken) {
      const nextCount = Math.max(0, (this.posScannerPhones.get(auth.scannerToken) ?? 0) - 1);
      if (nextCount > 0) {
        this.posScannerPhones.set(auth.scannerToken, nextCount);
      } else {
        this.posScannerPhones.delete(auth.scannerToken);
        this.posScannerService.setPhoneConnected(auth.scannerToken, false);
        this.server.to(`pos_scanner_${auth.scannerToken}`).emit('pos:phone-status', { connected: false });
      }
      return;
    }

    // A closed window ends its remote session
    for (const r of this.remote.values()) {
      if (r.status !== 'ENDED' && (r.adminSocketId === client.id || r.businessSocketId === client.id)) await this.endRemote(r, 'Se cerró la conexión');
    }
    if (auth.role !== 'syncropos' && auth.role !== 'client' && auth.businessId) {
      const n = Math.max(0, (this.businessSockets.get(auth.businessId) ?? 0) - 1);
      if (n) this.businessSockets.set(auth.businessId, n);
      else {
        this.businessSockets.delete(auth.businessId);
        this.server.to('support').emit('businessPresence', { businessId: auth.businessId, online: false, lastSeen: new Date() });
      }
    }
    if (auth.role === 'syncropos') {
      this.supportSockets = Math.max(0, this.supportSockets - 1);
      if (this.supportSockets === 0) this.server.emit('supportPresence', { online: false });
    }
    await this.prisma.user.update({ where: { id: auth.userId }, data: { lastSeen: new Date() } }).catch(() => undefined);
    this.server.emit('userPresence', { userId: auth.userId, status: 'offline', lastSeen: new Date() });
  }

  /** Support inbox: which businesses have someone signed in with Syncro open right now. */
  @SubscribeMessage('onlineBusinesses')
  handleOnlineBusinesses(@ConnectedSocket() client: Socket) {
    const auth = client.data as AuthedSocketData | undefined;
    if (auth?.role !== 'syncropos') return { businessIds: [] };
    return { businessIds: [...this.businessSockets.keys()] };
  }

  /** Is anyone from Syncro connected right now? */
  @SubscribeMessage('supportPresence')
  handleSupportPresence() {
    return { online: this.supportSockets > 0 };
  }

  @SubscribeMessage('joinConversation')
  async handleJoinConversation(@ConnectedSocket() client: Socket, @MessageBody() conversationId: string) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth) return { event: 'error', message: 'No autenticado' };
    // Support staff can join any conversation; a business user only their own.
    if (auth.role !== 'syncropos') {
      const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!conversation || conversation.businessId !== auth.businessId) {
        return { event: 'error', message: 'No tienes acceso a esta conversación' };
      }
    }
    client.join(`conv_${conversationId}`);
    this.server.to(`conv_${conversationId}`).emit('userPresence', { userId: auth.userId, status: 'online' });
    return { event: 'joined', conversationId };
  }

  /** conversationId → businessId, so typing (many events) doesn't hit the database every time */
  private convBusiness = new Map<string, string | null>();

  /**
   * "Escribiendo…": to the other side of the conversation, and, when a business is typing, to the
   * whole support inbox (it shows in the list too). Senders repeat it every few seconds while
   * typing; screens drop it on their own if it stops arriving.
   */
  @SubscribeMessage('typing')
  async handleTyping(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string; isTyping: boolean }) {
    const auth = client.data as AuthedSocketData | undefined;
    const conversationId = String(data?.conversationId ?? '');
    if (!auth || !conversationId) return;
    if (!this.convBusiness.has(conversationId)) {
      const c = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { businessId: true } }).catch(() => null);
      if (!c) return;
      this.convBusiness.set(conversationId, c.businessId);
    }
    const businessId = this.convBusiness.get(conversationId);
    // A business only types in its own conversation
    if (auth.role !== 'syncropos' && businessId !== auth.businessId) return;
    const isTyping = !!data.isTyping;
    client.to(`conv_${conversationId}`).emit('userTyping', { conversationId, userId: auth.userId, isTyping, bySupport: auth.role === 'syncropos' });
    if (auth.role !== 'syncropos') client.to('support').emit('conversationTyping', { conversationId, isTyping });
  }

  /**
   * Saves a message and tells everyone who should know: the open conversation, the support inbox,
   * every screen of the business (for the unread badge and the pop-up notice) and push.
   */
  private async deliver(conversationId: string, businessId: string | null, senderId: string, fromSupport: boolean, text: string | undefined, extra: ChatExtra & { fileUrl?: string } = {}) {
    const message = await this.chatService.saveMessage({ conversationId, senderId, text, type: extra.type || 'TEXT', fileUrl: extra.fileUrl, meta: extra.meta, requestId: extra.requestId ?? null });
    const preview = text || (extra.type === 'AUDIO' ? 'Nota de voz' : extra.type === 'IMAGE' ? 'Imagen' : extra.type === 'VIDEO' ? 'Video' : 'Archivo');

    this.server.to(`conv_${conversationId}`).emit('newMessage', message);
    this.server.to('support').to(`conv_${conversationId}`).emit('conversationUpdated', { conversationId, lastMessage: preview, updatedAt: new Date() });

    const business = businessId ? await this.prisma.business.findUnique({ where: { id: businessId }, select: { name: true } }) : null;
    const notice = { conversationId, businessId, businessName: business?.name ?? null, text: preview, messageId: message.id, requestId: extra.requestId ?? null, fromSupport };
    if (fromSupport) {
      if (businessId) this.server.to(`business_${businessId}`).emit('supportMessage', notice);
    } else {
      this.server.to('support').emit('supportMessage', notice);
    }
    this.emitUnread(businessId);

    try {
      if (!(await this.pushService.automationOn('support_message'))) return message;
      // A request's status card has its own notification ("Avance de una solicitud", to the owner)
      if (fromSupport && extra.type === 'CARD' && extra.requestId) return message;
      const to = fromSupport
        ? businessId ? await this.prisma.user.findMany({ where: { businessId, role: { not: 'syncropos' } }, select: { id: true } }) : []
        : await this.prisma.user.findMany({ where: { role: 'syncropos' }, select: { id: true } });
      for (const u of to) {
        await this.pushService.sendToUser(u.id, fromSupport
          ? { title: '💬 Equipo Syncro', body: preview.slice(0, 140), url: '/dashboard/soporte', tag: `chat-${conversationId}`, ack: deliveryToken(message.id) }
          : { title: `💬 ${business?.name ?? 'Cliente'}`, body: preview.slice(0, 140), url: '/dashboard/syncro/chat', tag: `chat-${conversationId}`, ack: deliveryToken(message.id) });
      }
    } catch {
      // push is best-effort
    }
    return message;
  }

  /** Unread counts changed: both sides refresh their badge. */
  private emitUnread(businessId: string | null) {
    this.server.to('support').emit('unreadChanged');
    if (businessId) this.server.to(`business_${businessId}`).emit('unreadChanged');
  }

  @SubscribeMessage('sendMessage')
  async handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; text?: string; type?: string; fileUrl?: string; requestId?: string },
  ) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth) return { event: 'error', message: 'No autenticado' };
    const conversation = await this.prisma.conversation.findUnique({ where: { id: data.conversationId } });
    if (!conversation) return { event: 'error', message: 'Conversación no encontrada' };
    if (auth.role !== 'syncropos' && conversation.businessId !== auth.businessId) {
      return { event: 'error', message: 'No tienes acceso a esta conversación' };
    }
    // A message about a request must belong to the same business
    let requestId: string | null = null;
    if (data.requestId) {
      const r = await this.prisma.moduleRequest.findUnique({ where: { id: data.requestId }, select: { businessId: true } });
      if (r && r.businessId === conversation.businessId) requestId = data.requestId;
    }
    const type = ['TEXT', 'IMAGE', 'VIDEO', 'AUDIO'].includes(String(data.type)) ? String(data.type) : 'TEXT';
    return this.deliver(conversation.id, conversation.businessId, auth.userId, auth.role === 'syncropos', data.text?.slice(0, 4000), { type, fileUrl: data.fileUrl, requestId });
  }

  private async conversationOf(businessId: string) {
    const conv = await this.prisma.conversation.findFirst({ where: { businessId }, select: { id: true } });
    return conv ?? this.prisma.conversation.create({ data: { businessId }, select: { id: true } });
  }

  /** A message from the Syncro team to a business, sent by the server (module offered, request updated…). */
  async notifyBusiness(businessId: string, senderId: string, text: string, extra: ChatExtra = {}) {
    const conv = await this.conversationOf(businessId);
    return this.deliver(conv.id, businessId, senderId, true, text, extra);
  }

  /** A message from a business to Syncro, sent by the server (a module request…). */
  async notifySupport(businessId: string, senderId: string, text: string, extra: ChatExtra = {}) {
    const conv = await this.conversationOf(businessId);
    return this.deliver(conv.id, businessId, senderId, false, text, extra);
  }

  @SubscribeMessage('markAsRead')
  async handleMarkRead(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || !data?.conversationId) return;
    const conversation = await this.prisma.conversation.findUnique({ where: { id: data.conversationId }, select: { businessId: true } });
    if (!conversation || (auth.role !== 'syncropos' && conversation.businessId !== auth.businessId)) return;
    try {
      // Each side reads what the other side wrote (and what is read was delivered)
      await this.markDelivered({ conversationId: data.conversationId, isRead: false, sender: auth.role === 'syncropos' ? { role: { not: 'syncropos' } } : { role: 'syncropos' } });
      await this.chatService.markAsRead(data.conversationId, auth.role === 'syncropos');
      this.server.to(`conv_${data.conversationId}`).emit('messagesRead', { conversationId: data.conversationId, readBy: auth.userId, bySupport: auth.role === 'syncropos' });
      this.emitUnread(conversation.businessId);
    } catch (e: any) {
      this.logger.error(`Error marking messages as read: ${e.message}`);
    }
  }

  @SubscribeMessage('cursorMove')
  handleCursorMove(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string; x: number; y: number }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || auth.role !== 'syncropos') return;
    client.to(`conv_${data.conversationId}`).emit('mikeCursor', { x: data.x, y: data.y });
  }

  @SubscribeMessage('cursorLeave')
  handleCursorLeave(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || auth.role !== 'syncropos') return;
    client.to(`conv_${data.conversationId}`).emit('mikeCursorLeave');
  }

  // ── Remote assistance ──────────────────────────────────────────────────────
  // Syncro asks, the business accepts on its screen (and decides whether Syncro may use the mouse),
  // the screen travels peer to peer (WebRTC) with this gateway relaying the signaling, and either
  // side can end it. Every session is in the audit log.

  private audit(userId: string, businessId: string, action: string, details: Record<string, unknown>) {
    return this.prisma.auditLog.create({ data: { userId, businessId, action, entity: 'REMOTE_SESSION', details: JSON.stringify(details) } }).catch(() => undefined);
  }

  private async endRemote(r: RemoteSession, reason: string, by?: 'support' | 'business') {
    if (r.status === 'ENDED') return;
    const wasActive = r.status === 'ACTIVE';
    r.status = 'ENDED';
    const payload = { sessionId: r.id, reason, by };
    this.server.to(r.adminSocketId).emit('remote:ended', payload);
    if (r.businessSocketId) this.server.to(r.businessSocketId).emit('remote:ended', payload);
    this.server.to(`business_${r.businessId}`).emit('remote:closed', payload);
    const minutes = r.startedAt ? Math.max(1, Math.round((Date.now() - r.startedAt) / 60000)) : 0;
    await this.audit(r.adminUserId, r.businessId, 'REMOTE_SESSION_END', { sessionId: r.id, minutes, reason, by });
    if (wasActive) {
      await this.notifyBusiness(r.businessId, r.adminUserId, `Terminó la asistencia en vivo (${minutes} min). ¡Cualquier cosa, aquí estamos!`, {
        type: 'CARD',
        meta: { card: 'remote', status: 'ENDED', minutes },
      }).catch(() => undefined);
    }
    setTimeout(() => this.remote.delete(r.id), 60_000);
  }

  private sessionFor(client: Socket, sessionId: string) {
    const r = this.remote.get(String(sessionId ?? ''));
    if (!r || r.status === 'ENDED') return null;
    return r.adminSocketId === client.id || r.businessSocketId === client.id ? r : null;
  }

  /** Syncro asks a business for a live session. The business needs Syncro open right now. */
  @SubscribeMessage('remote:request')
  async remoteRequest(@ConnectedSocket() client: Socket, @MessageBody() data: { businessId: string; scope?: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (auth?.role !== 'syncropos' || !data?.businessId) return { error: 'No autorizado' };
    const screens = await this.server.in(`business_${data.businessId}`).fetchSockets();
    if (!screens.length) return { error: 'Este negocio no tiene Syncro abierto ahora. Pídele por el chat que lo abra.' };
    const admin = await this.prisma.user.findUnique({ where: { id: auth.userId }, select: { name: true } });
    const r: RemoteSession = { id: randomUUID(), businessId: data.businessId, adminUserId: auth.userId, adminName: admin?.name || 'Equipo Syncro', adminSocketId: client.id, status: 'PENDING', control: false, requested: data.scope === 'screen' ? 'screen' : 'window', scope: 'window', createdAt: Date.now() };
    this.remote.set(r.id, r);
    this.server.to(`business_${r.businessId}`).emit('remote:incoming', { sessionId: r.id, adminName: r.adminName, scope: r.requested });
    await this.audit(auth.userId, r.businessId, 'REMOTE_SESSION_REQUEST', { sessionId: r.id, scope: r.requested });
    await this.notifyBusiness(r.businessId, auth.userId, r.requested === 'screen' ? 'Te pedimos permiso para conectarnos a tu computadora y ayudarte en vivo.' : 'Te pedimos permiso para conectarnos a tu pantalla y ayudarte en vivo.', {
      type: 'CARD',
      meta: { card: 'remote', status: 'PENDING', sessionId: r.id },
    }).catch(() => undefined);
    // Unanswered requests expire
    setTimeout(() => { if (r.status === 'PENDING') this.endRemote(r, 'Nadie respondió la solicitud'); }, 2 * 60_000);
    return { sessionId: r.id, screens: screens.length };
  }

  /** The business answers on one of its screens; that screen becomes the one shared. */
  @SubscribeMessage('remote:respond')
  async remoteRespond(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string; accept: boolean; control?: boolean; scope?: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    const r = this.remote.get(String(data?.sessionId ?? ''));
    if (!auth || !r || r.status !== 'PENDING' || auth.businessId !== r.businessId || auth.role === 'syncropos') return { error: 'La solicitud ya no está disponible' };
    if (!data.accept) {
      this.server.to(r.adminSocketId).emit('remote:declined', { sessionId: r.id });
      this.server.to(`business_${r.businessId}`).emit('remote:closed', { sessionId: r.id });
      r.status = 'ENDED';
      await this.audit(auth.userId, r.businessId, 'REMOTE_SESSION_DECLINED', { sessionId: r.id });
      return { ok: true };
    }
    r.status = 'ACTIVE';
    r.businessSocketId = client.id;
    r.businessUserId = auth.userId;
    r.control = !!data.control;
    // The whole computer only if Syncro asked for it and the business accepted it (desktop app)
    r.scope = r.requested === 'screen' && data.scope === 'screen' ? 'screen' : 'window';
    r.startedAt = Date.now();
    this.server.to(r.adminSocketId).emit('remote:started', { sessionId: r.id, control: r.control, scope: r.scope });
    // Other screens of the business close their prompt
    client.to(`business_${r.businessId}`).emit('remote:closed', { sessionId: r.id });
    await this.audit(auth.userId, r.businessId, 'REMOTE_SESSION_START', { sessionId: r.id, control: r.control, scope: r.scope, by: r.adminName });
    return { ok: true, adminName: r.adminName };
  }

  /** WebRTC offer/answer/candidates, relayed between the two ends of the session. */
  @SubscribeMessage('remote:signal')
  remoteSignal(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string; data: unknown }) {
    const r = this.sessionFor(client, data?.sessionId);
    if (!r || r.status !== 'ACTIVE') return;
    const to = client.id === r.adminSocketId ? r.businessSocketId : r.adminSocketId;
    if (to) this.server.to(to).emit('remote:signal', { sessionId: r.id, data: data.data });
  }

  /** Where Syncro's pointer is, so the business sees it (always allowed while the session is on). */
  @SubscribeMessage('remote:pointer')
  remotePointer(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string; x: number; y: number }) {
    const r = this.sessionFor(client, data?.sessionId);
    if (!r || r.status !== 'ACTIVE' || client.id !== r.adminSocketId || !r.businessSocketId) return;
    this.server.to(r.businessSocketId).emit('remote:pointer', { x: Number(data.x), y: Number(data.y) });
  }

  /** Mouse and keyboard from Syncro: only when the business allowed control. */
  @SubscribeMessage('remote:input')
  remoteInput(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string; event: Record<string, unknown> }) {
    const r = this.sessionFor(client, data?.sessionId);
    if (!r || r.status !== 'ACTIVE' || client.id !== r.adminSocketId || !r.control || !r.businessSocketId) return;
    this.server.to(r.businessSocketId).emit('remote:input', data.event);
  }

  /** The business turns Syncro's control on or off at any moment. */
  @SubscribeMessage('remote:control')
  async remoteControl(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string; control: boolean }) {
    const r = this.sessionFor(client, data?.sessionId);
    if (!r || client.id !== r.businessSocketId) return;
    r.control = !!data.control;
    this.server.to(r.adminSocketId).emit('remote:control', { sessionId: r.id, control: r.control });
    await this.audit(r.businessUserId ?? r.adminUserId, r.businessId, r.control ? 'REMOTE_CONTROL_ON' : 'REMOTE_CONTROL_OFF', { sessionId: r.id });
  }

  @SubscribeMessage('remote:end')
  async remoteEnd(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string }) {
    const r = this.sessionFor(client, data?.sessionId);
    if (!r) return;
    await this.endRemote(r, client.id === r.adminSocketId ? 'Syncro terminó la asistencia' : 'Terminaste la asistencia', client.id === r.adminSocketId ? 'support' : 'business');
  }

  @SubscribeMessage('pos-scanner:join')
  joinPosScanner(@ConnectedSocket() client: Socket, @MessageBody() data: { token?: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    const token = String(data?.token || '').trim();
    if (!auth || auth.role === 'pos-scanner' || !token) return { ok: false };
    const session = this.posScannerService.getSessionForSocket(token);
    if (!session || session.userId !== auth.userId || session.businessId !== auth.businessId) {
      return { ok: false };
    }
    client.join(`pos_scanner_${token}`);
    return {
      ok: true,
      phoneConnected: session.phoneConnected,
      alwaysOn: session.alwaysOn,
      scannerOpen: session.scannerOpen,
    };
  }

  @SubscribeMessage('pos-scanner:submit')
  async submitPosScan(@ConnectedSocket() client: Socket, @MessageBody() data: { code?: string }) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || auth.role !== 'pos-scanner' || !auth.scannerToken) {
      return { ok: false, reason: 'Sesión no válida.' };
    }
    const result = await this.posScannerService.submitScan(auth.scannerToken, String(data?.code || ''));
    if (result.ok) {
      this.server.to(`pos_scanner_${auth.scannerToken}`).emit('pos:scan', {
        scanId: result.scanId,
        code: result.code,
        scannedAt: result.scannedAt,
        found: result.found,
      });
    }
    return result;
  }

  @SubscribeMessage('pos-scanner:add-product')
  async submitPosAddProduct(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { productId?: string; variantId?: string; quantity?: number },
  ) {
    const auth = client.data as AuthedSocketData | undefined;
    if (!auth || auth.role !== 'pos-scanner' || !auth.scannerToken) {
      return { ok: false, reason: 'Sesión no válida.' };
    }
    const result = await this.posScannerService.addProductFromPhone(auth.scannerToken, data || {});
    if (result.ok) {
      this.server.to(`pos_scanner_${auth.scannerToken}`).emit('pos:add-product', {
        scanId: result.scanId,
        productId: result.productId,
        variantId: result.variantId,
        quantity: result.quantity,
        addedAt: result.addedAt,
      });
    }
    return result;
  }
}
