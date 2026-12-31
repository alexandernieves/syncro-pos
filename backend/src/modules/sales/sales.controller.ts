import { Controller, Get, Post, Body, Param, Req, UseGuards, Query } from '@nestjs/common';
import { SalesService } from './sales.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { assertStaff } from '../../common/access';

@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  async create(@Body() saleData: any, @Req() req: any) {
    assertStaff(req.user);
    const userId = req.user?.sub || req.user?.id;
    return this.salesService.create(saleData, userId);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Req() req: any, @Query('branchId') branchId?: string) {
    assertStaff(req.user);
    const businessId = req.user?.businessId;
    return this.salesService.findAll(businessId, branchId);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    assertStaff(req.user);
    const businessId = req.user?.businessId;
    return this.salesService.findOne(id, businessId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/return')
  async returnItems(
    @Param('id') id: string,
    @Body() returnData: any,
    @Req() req: any,
  ) {
    assertStaff(req.user);
    const userId = req.user?.sub || req.user?.id;
    const businessId = req.user?.businessId;
    return this.salesService.returnItems(id, returnData, userId, businessId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/cancel')
  async cancelSale(
    @Param('id') id: string,
    @Body() body: { reason?: string; supervisorPin?: string },
    @Req() req: any,
  ) {
    assertStaff(req.user);
    const userId = req.user?.sub || req.user?.id;
    const businessId = req.user?.businessId;
    return this.salesService.cancelSale(
      id,
      body || {},
      { id: userId, role: req.user?.role, name: req.user?.name },
      businessId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('pending-credit')
  async createPendingPurchase(@Body() body: any, @Req() req: any) {
    assertStaff(req.user);
    const userId = req.user?.sub || req.user?.id;
    const businessId = req.user?.businessId;
    const { clientId, amount, cartData } = body;
    const cartDataWithUser = { ...cartData, userId };
    return this.salesService.createPendingPurchase(clientId, amount, businessId, cartDataWithUser);
  }

  @UseGuards(JwtAuthGuard)
  @Get('pending-credit/status/:pinCode')
  async getPendingPurchaseStatus(@Param('pinCode') pinCode: string, @Req() req: any) {
    return this.salesService.getPendingPurchaseStatus(pinCode, req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Post('pending-credit/reject/:pinCode')
  async rejectPendingPurchase(@Param('pinCode') pinCode: string, @Req() req: any) {
    return this.salesService.rejectPendingPurchase(pinCode, req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Get('pending-credit/:pinCode')
  async getPendingPurchaseDetails(@Param('pinCode') pinCode: string, @Req() req: any) {
    const clientId = req.user?.id || req.user?.sub;
    return this.salesService.getPendingPurchaseDetails(pinCode, clientId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('pending-credit/:pinCode/approve')
  async approvePendingPurchase(
    @Param('pinCode') pinCode: string,
    @Body('installmentsCount') installmentsCount: number,
    @Body('frequencyDays') frequencyDays: number,
    @Req() req: any,
  ) {
    const clientId = req.user?.id || req.user?.sub;
    return this.salesService.approvePendingPurchase(pinCode, clientId, installmentsCount, frequencyDays);
  }
}
