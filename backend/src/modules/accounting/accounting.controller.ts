import { Controller, Get, Post, Patch, Body, Param, Req, Query, UseGuards } from '@nestjs/common';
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

  // ─── Treasury Accounts & Internal Transfers ──────────────────────────────

  @Get('accounts')
  async getTreasuryAccounts(@Req() req: any, @Query('branchId') branchId?: string) {
    assertPrivilege(req.user, 'contabilidad', 'reportes', 'pos', 'dashboard');
    return this.accountingService.getTreasuryDashboard(req.user?.businessId, branchId);
  }

  @Post('accounts')
  async createAccount(@Req() req: any, @Body() body: any) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.createAccount(req.user?.businessId, body, req.user?.id || req.user?.sub);
  }

  @Patch('accounts/:id')
  async updateAccount(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.updateAccount(req.user?.businessId, id, body);
  }

  @Get('accounts/:id/transactions')
  async getAccountTransactions(@Req() req: any, @Param('id') id: string) {
    assertPrivilege(req.user, 'contabilidad', 'reportes');
    return this.accountingService.getAccountTransactions(req.user?.businessId, id);
  }

  @Post('transfers')
  async createTransfer(@Req() req: any, @Body() body: any) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.createTransfer(
      req.user?.businessId,
      { id: req.user?.id || req.user?.sub, name: req.user?.name },
      body,
    );
  }

  @Patch('transactions/:id/reconcile')
  async reconcileTransaction(@Req() req: any, @Param('id') id: string, @Body() body: { reconciled?: boolean }) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.reconcileTransaction(
      req.user?.businessId,
      id,
      { id: req.user?.id || req.user?.sub, name: req.user?.name },
      body?.reconciled !== false,
    );
  }

  // ─── Payables & Receivables Hub ───────────────────────────────────────────

  @Get('payables-receivables')
  async getPayablesAndReceivables(@Req() req: any) {
    assertPrivilege(req.user, 'contabilidad', 'proveedores', 'clientes');
    return this.accountingService.getPayablesAndReceivables(req.user?.businessId);
  }

  // ─── Monthly Accounting Close ─────────────────────────────────────────────

  @Get('periods')
  async listPeriods(@Req() req: any) {
    assertPrivilege(req.user, 'contabilidad', 'reportes');
    return this.accountingService.listPeriods(req.user?.businessId);
  }

  @Post('periods/close')
  async closePeriod(@Req() req: any, @Body() body: any) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.closePeriod(
      req.user?.businessId,
      { id: req.user?.id || req.user?.sub, name: req.user?.name, role: req.user?.role },
      body,
    );
  }

  @Post('periods/reopen')
  async reopenPeriod(@Req() req: any, @Body() body: any) {
    assertPrivilege(req.user, 'contabilidad');
    return this.accountingService.reopenPeriod(
      req.user?.businessId,
      { id: req.user?.id || req.user?.sub, name: req.user?.name, role: req.user?.role },
      body,
    );
  }

  // ─── Fiscal Accountant Export ─────────────────────────────────────────────

  @Get('export')
  async getFiscalExport(
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    assertPrivilege(req.user, 'contabilidad', 'reportes');
    return this.accountingService.getFiscalExport(req.user?.businessId, branchId, startDate, endDate);
  }
}
