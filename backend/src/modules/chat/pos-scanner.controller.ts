import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChatGateway } from './chat.gateway';
import { PosScannerService } from './pos-scanner.service';

@Controller('pos-scanner')
export class PosScannerController {
  constructor(
    private readonly posScanner: PosScannerService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Post('session')
  createSession(
    @Req() req: any,
    @Body() body?: { branchId?: string; alwaysOn?: boolean; scannerOpen?: boolean; themeId?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    return this.posScanner.createSession({
      userId,
      businessId,
      branchId: body?.branchId,
      userName: req.user?.name || req.user?.email,
      alwaysOn: body?.alwaysOn,
      scannerOpen: body?.scannerOpen,
      themeId: body?.themeId,
    });
  }

  @UseGuards(JwtAuthGuard)
  @SkipThrottle()
  @Post('session/:token/state')
  setState(
    @Param('token') token: string,
    @Req() req: any,
    @Body() body: { alwaysOn?: boolean; scannerOpen?: boolean; themeId?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    const result = this.posScanner.setState(token, { userId, businessId }, body);
    this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:scanner-status', {
      active: result.active,
      alwaysOn: result.alwaysOn,
      scannerOpen: result.scannerOpen,
      themeId: result.themeId,
    });
    return result;
  }

  @UseGuards(JwtAuthGuard)
  @SkipThrottle()
  @Get('session/:token/poll')
  pollScans(@Param('token') token: string, @Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    return this.posScanner.pollScans(token, { userId, businessId });
  }

  @SkipThrottle()
  @Get('public/:token')
  publicInfo(@Param('token') token: string) {
    return this.posScanner.getPublicInfo(token);
  }

  @SkipThrottle()
  @Post('public/:token/scan')
  async submitScan(@Param('token') token: string, @Body('code') code: string) {
    const result = await this.posScanner.submitScan(token, code);
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:scan', {
        scanId: result.scanId,
        code: result.code,
        scannedAt: result.scannedAt,
        found: result.found,
      });
    }
    return result;
  }

  @SkipThrottle()
  @Post('public/:token/photo-search')
  async photoSearch(@Param('token') token: string, @Body('imageDataUrl') imageDataUrl: string) {
    const result: any = await this.posScanner.searchByPhoto(token, imageDataUrl);
    if (result?.autoAdded && result?.addedScan?.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:add-product', {
        scanId: result.addedScan.scanId,
        productId: result.addedScan.productId,
        variantId: result.addedScan.variantId,
        quantity: result.addedScan.quantity,
        addedAt: result.addedScan.addedAt,
      });
    }
    return result;
  }

  @SkipThrottle()
  @Get('public/:token/search')
  async textSearch(@Param('token') token: string, @Query('q') q: string) {
    return this.posScanner.searchCatalogText(token, q || '');
  }

  @SkipThrottle()
  @Post('public/:token/add-product')
  async addProduct(
    @Param('token') token: string,
    @Body() body: { productId?: string; variantId?: string; quantity?: number },
  ) {
    const result = await this.posScanner.addProductFromPhone(token, body || {});
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:add-product', {
        scanId: result.scanId,
        productId: result.productId,
        variantId: result.variantId,
        quantity: result.quantity,
        addedAt: result.addedAt,
      });
    }
    return result;
  }

  @SkipThrottle()
  @Get('public/:token/catalog')
  getCatalog(@Param('token') token: string) {
    return this.posScanner.getCatalogForPhone(token);
  }

  @SkipThrottle()
  @Post('public/:token/barcodes/link')
  async linkBarcode(
    @Param('token') token: string,
    @Body() body: { variantId?: string; barcode?: string },
  ) {
    const result = await this.posScanner.linkBarcodeFromPhone(token, body || {});
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:catalog-updated', result.catalogUpdate);
    }
    return result;
  }

  @SkipThrottle()
  @Post('public/:token/barcodes/unlink')
  async unlinkBarcode(
    @Param('token') token: string,
    @Body() body: { variantId?: string; barcode?: string },
  ) {
    const result = await this.posScanner.unlinkBarcodeFromPhone(token, body || {});
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:catalog-updated', result.catalogUpdate);
    }
    return result;
  }

  @SkipThrottle()
  @Post('public/:token/inventory/restock-bulk')
  async restockBulk(
    @Param('token') token: string,
    @Body() body: { items?: Array<{ variantId: string; quantity: number }> },
  ) {
    const result = await this.posScanner.restockBulkFromPhone(token, body || {});
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:catalog-updated', result.catalogUpdate);
    }
    return result;
  }

  @SkipThrottle()
  @Post('public/:token/inventory/reconcile')
  async reconcileInventory(
    @Param('token') token: string,
    @Body() body: { items?: Array<{ variantId: string; quantity: number }> },
  ) {
    const result = await this.posScanner.reconcileFromPhone(token, body || {});
    if (result.ok) {
      this.chatGateway.server.to(`pos_scanner_${token}`).emit('pos:catalog-updated', result.catalogUpdate);
    }
    return result;
  }
}
