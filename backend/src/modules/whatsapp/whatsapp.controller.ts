import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Request, UseGuards, BadRequestException, ConflictException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppAlertsService } from './whatsapp-alerts.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { assertManager, assertStaff } from '../../common/access';

@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsappService: WhatsAppService, private readonly alerts: WhatsAppAlertsService) {}

  // ─────────────────────────────────────────────────────────────────────────
  // 1. Chat Webhook (Public) — customer messages for the Chat module
  // ─────────────────────────────────────────────────────────────────────────
  // Evolution sends bursts of events (QR, connection, messages): no rate limit
  @SkipThrottle()
  @Post('webhook')
  async receiveWebhook(@Body() body: any, @Query('businessId') businessId: string) {
    return this.whatsappService.handleWebhook(body, businessId);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 1b. Bot Webhook (Public) — AI bot messages, separate instance
  // ─────────────────────────────────────────────────────────────────────────
  // Evolution sends bursts of events (QR, connection, messages): no rate limit
  @SkipThrottle()
  @Post('bot-webhook')
  async receiveBotWebhook(@Body() body: any, @Query('businessId') businessId: string) {
    return this.whatsappService.handleBotWebhook(body, businessId);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // All endpoints below are protected by JWT. The businessId is extracted
  // from the token payload (req.user.businessId) so a user can ONLY ever
  // operate on their own business's WhatsApp instance and chats.
  // ─────────────────────────────────────────────────────────────────────────

  // 2. Get QR Code for pairing this business's WhatsApp number
  @UseGuards(JwtAuthGuard)
  @Get('qr')
  async getQr(@Request() req: any) {
    assertManager(req.user, 'Solo el dueño o un administrador vincula WhatsApp');
    const businessId = req.user.businessId;
    return this.whatsappService.getQrCode(businessId);
  }

  // 3. Get connection status for this business's instance
  @UseGuards(JwtAuthGuard)
  @Get('status')
  async getStatus(@Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.getStatus(businessId);
  }

  // 4. Get active chats — only chats belonging to this business
  @UseGuards(JwtAuthGuard)
  @Get('chats')
  async getChats(@Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.getChats(businessId);
  }

  // 5. Get message history of a specific chat (validates ownership)
  @UseGuards(JwtAuthGuard)
  @Get('chats/:id/messages')
  async getMessages(@Param('id') chatId: string, @Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.getMessages(chatId, businessId);
  }

  // 6. Send text message — scoped to this business's Evolution instance
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/send')
  async sendMessage(
    @Param('id') chatId: string,
    @Body('text') text: string,
    @Body('quotedMessageId') quotedMessageId: string | undefined,
    @Request() req: any,
  ) {
    const businessId = req.user.businessId;
    const agentId = req.user.id;
    const chat = await this.whatsappService.findChatByIdOrPhone(chatId, businessId);
    return this.whatsappService.sendTextMessage(chat.phone, text, businessId, agentId, quotedMessageId);
  }

  // Our typing / online presence towards the contact
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/presence')
  async sendPresence(@Param('id') id: string, @Body('presence') presence: 'composing' | 'paused' | 'available' | 'recording', @Request() req: any) {
    const allowed = ['composing', 'paused', 'available', 'recording'];
    return this.whatsappService.sendPresence(id, allowed.includes(presence) ? presence : 'paused', req.user.businessId);
  }

  // Read receipts: the contact sees blue ticks
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/read')
  async markChatAsRead(@Param('id') id: string, @Request() req: any) {
    return this.whatsappService.markChatAsRead(id, req.user.businessId);
  }

  // Emoji reaction to a message (empty emoji removes it)
  @UseGuards(JwtAuthGuard)
  @Post('messages/:id/react')
  async reactToMessage(@Param('id') id: string, @Body('emoji') emoji: string, @Request() req: any) {
    return this.whatsappService.reactToMessage(id, emoji, req.user.businessId);
  }

  // 7. Assign chat to an agent
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/assign')
  async assignChat(
    @Param('id') chatId: string,
    @Body('agentId') agentId: string,
    @Request() req: any,
  ) {
    const businessId = req.user.businessId;
    return this.whatsappService.assignChat(chatId, agentId, businessId);
  }

  // 8. Get contact profile picture (via this business's connected instance)
  @UseGuards(JwtAuthGuard)
  @Get('chats/:id/avatar')
  async getAvatar(@Param('id') chatId: string, @Request() req: any) {
    const businessId = req.user.businessId;
    const chat = await this.whatsappService.findChatByIdOrPhone(chatId, businessId);
    return this.whatsappService.getProfilePicture(chat.phone, businessId);
  }

  // 9. Get message media content on demand
  @UseGuards(JwtAuthGuard)
  @Get('messages/:id/media')
  async getMessageMedia(@Param('id') msgId: string, @Request() req: any) {
    const businessId = req.user.businessId;
    const msg = await this.whatsappService.getMessageById(msgId, businessId);
    if (!msg) return { base64: null };
    if (msg.mediaUrl) return { base64: msg.mediaUrl };
    if (!msg.whatsappMsgId) return { base64: null };
    return this.whatsappService.getMessageMedia(msg.whatsappMsgId, businessId);
  }

  // 10. Send media message
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/send-media')
  async sendMedia(
    @Param('id') chatId: string,
    @Body() body: { mediatype: string; media: string; fileName?: string; caption?: string },
    @Request() req: any,
  ) {
    const businessId = req.user.businessId;
    const agentId = req.user.id;
    const chat = await this.whatsappService.findChatByIdOrPhone(chatId, businessId);
    return this.whatsappService.sendMediaMessage(
      chat.phone,
      body.mediatype,
      body.media,
      businessId,
      body.fileName,
      body.caption,
      agentId,
    );
  }

  // Receipt that isn't a POS sale (e.g. a gym membership), rendered as an image by the browser
  @UseGuards(JwtAuthGuard)
  @Post('receipts')
  async sendReceipt(@Body() body: { phone: string; image: string; caption?: string; fileName?: string }, @Request() req: any) {
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (phone.length < 8) throw new BadRequestException('Número de WhatsApp inválido');
    if (!body.image) throw new BadRequestException('Falta la imagen del recibo');
    const status = await this.whatsappService.getStatus(req.user.businessId);
    if (!status.connected) throw new ConflictException('El WhatsApp del negocio no está conectado');
    return this.whatsappService.sendMediaMessage(phone, 'image', body.image, req.user.businessId, body.fileName || 'recibo.png', body.caption?.slice(0, 1000), req.user.id, 'image/png');
  }

  // Invoice of a POS sale, rendered as an image by the POS
  @UseGuards(JwtAuthGuard)
  @Post('invoices/:saleId')
  async sendInvoice(
    @Param('saleId') saleId: string,
    @Body() body: { image: string; caption?: string; phone?: string; fileName?: string },
    @Request() req: any,
  ) {
    return this.whatsappService.sendSaleInvoice(saleId, req.user.businessId, body, req.user.id);
  }

  // 11. Update chat properties (pin, archive, restrict, favorite, mute, unread, lists)
  @UseGuards(JwtAuthGuard)
  @Patch('chats/:id')
  async updateChat(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.updateChat(id, body, businessId);
  }

  // 12. Clear chat messages
  @UseGuards(JwtAuthGuard)
  @Post('chats/:id/clear')
  async clearChat(@Param('id') id: string, @Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.clearChat(id, businessId);
  }

  // 13. Delete chat
  @UseGuards(JwtAuthGuard)
  @Delete('chats/:id')
  async deleteChat(@Param('id') id: string, @Request() req: any) {
    const businessId = req.user.businessId;
    return this.whatsappService.deleteChat(id, businessId);
  }

  // 14. Disconnect/Logout this business's WhatsApp instance
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logoutInstance(@Request() req: any) {
    assertManager(req.user, 'Solo el dueño o un administrador desconecta WhatsApp');
    const businessId = req.user.businessId;
    return this.whatsappService.logoutInstance(businessId);
  }

  // 15. Mark all chats as read — only for this business
  @UseGuards(JwtAuthGuard)
  @Post('chats/read-all')
  async readAllChats(@Request() req: any) {
    assertStaff(req.user);
    const businessId = req.user.businessId;
    return this.whatsappService.readAllChats(businessId);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Bot-specific endpoints (separate Evolution API instance)
  // ─────────────────────────────────────────────────────────────────────────

  // Get QR for the AI Bot instance
  @UseGuards(JwtAuthGuard)
  @Get('bot-qr')
  async getBotQr(@Request() req: any) {
    assertManager(req.user, 'Solo el dueño o un administrador vincula el bot de WhatsApp');
    return this.whatsappService.getBotQrCode(req.user.businessId);
  }

  // Get connection status of AI Bot instance
  @UseGuards(JwtAuthGuard)
  @Get('bot-status')
  async getBotStatus(@Request() req: any) {
    assertStaff(req.user);
    return this.whatsappService.getBotStatus(req.user.businessId);
  }

  // "Avisos por WhatsApp": a test message with what is on the screen
  @UseGuards(JwtAuthGuard)
  @Post('alerts/test')
  async testAlerts(@Body() body: any, @Request() req: any) {
    if (!req.user?.businessId) throw new BadRequestException('Sin negocio');
    assertManager(req.user, 'Solo el dueño o un administrador puede hacerlo');
    return this.alerts.sendTest(req.user.businessId, body);
  }

  // Logout/disconnect the AI Bot instance
  @UseGuards(JwtAuthGuard)
  @Post('bot-logout')
  async logoutBotInstance(@Request() req: any) {
    assertManager(req.user, 'Solo el dueño o un administrador desconecta el bot de WhatsApp');
    return this.whatsappService.logoutBotInstance(req.user.businessId);
  }

  // 16. Create or find chat by phone number — scoped to this business
  @UseGuards(JwtAuthGuard)
  @Post('chats')
  async createChat(
    @Body('phone') phone: string,
    @Body('name') name: string,
    @Request() req: any,
  ) {
    if (!phone) throw new BadRequestException('El número de teléfono es obligatorio');
    const businessId = req.user.businessId;
    return this.whatsappService.findOrCreateChat(phone, businessId, name);
  }
}
