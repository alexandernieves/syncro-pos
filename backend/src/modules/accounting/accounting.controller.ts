import { Controller, Get, Post, Body, Req, Query, UseGuards } from '@nestjs/common';
import { AccountingService } from './accounting.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { assertPrivilege } from '../../common/access';

@Controller('accounting')
@UseGuards(JwtAuthGuard)
export class AccountingController {
  constructor(private readonly accountingService: AccountingService) {}

  @Post()
  async create(@Body() entryData: any, @Req() req: any) {
    assertPrivilege(req.user, 'contabilidad');
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    return this.accountingService.create({ ...entryData, userId, businessId });
  }

  @Get()
  async findAll(@Req() req: any) {
    assertPrivilege(req.user, 'contabilidad', 'reportes', 'dashboard');
    const businessId = req.user?.businessId;
    return this.accountingService.findAll(businessId);
  }

  @Get('stats')
  async getStats(@Req() req: any) {
    assertPrivilege(req.user, 'contabilidad', 'reportes', 'dashboard');
    const businessId = req.user?.businessId;
    return this.accountingService.getStats(businessId);
  }

  @Get('advanced-stats')
  async getAdvancedStats(
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    assertPrivilege(req.user, 'contabilidad', 'reportes', 'dashboard');
    const businessId = req.user?.businessId;
    return this.accountingService.getAdvancedStats(businessId, branchId, startDate, endDate);
  }

  @Get('investment-by-supplier')
  async getInvestmentBySupplier(@Req() req: any) {
    assertPrivilege(req.user, 'contabilidad', 'reportes', 'proveedores');
    const businessId = req.user?.businessId;
    return this.accountingService.getInvestmentBySupplier(businessId);
  }

  @Get('financial-statements')
  async getFinancialStatements(
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    assertPrivilege(req.user, 'contabilidad', 'reportes');
    const businessId = req.user?.businessId;
    return this.accountingService.getFinancialStatements(businessId, branchId, startDate, endDate);
  }
}

