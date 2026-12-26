import { Controller, Post, Body, Get, Req, Param, BadRequestException, UseGuards, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ShiftsService } from './shifts.service';
import { assertOwned, ownedBy } from '../../common/ownership';
import { PrismaService } from '../prisma/prisma.service';
import { assertStaff, hasPrivilege, isPosOnlyUser, isSyncroTeam } from '../../common/access';

@Controller('shifts')
@UseGuards(AuthGuard('jwt'))
export class ShiftsController {
  constructor(
    private readonly shiftsService: ShiftsService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('open')
  async open(@Req() req: any, @Body() body: { openingBalance: number; branchId: string; openingCash?: Record<string, number> }) {
    assertStaff(req.user);
    if (!req.user || !req.user.id) {
      throw new BadRequestException('Usuario no autenticado');
    }
    
    if (!body.branchId) {
      throw new BadRequestException('ID de sucursal es requerido');
    }
    
    if (!body.openingCash && (body.openingBalance === undefined || body.openingBalance === null || Number(body.openingBalance) < 0)) {
      throw new BadRequestException('Monto de apertura inválido');
    }
    
    return this.shiftsService.open({
      userId: req.user.id,
      branchId: body.branchId,
      openingBalance: body.openingBalance,
      openingCash: body.openingCash,
    }, { blindForCashier: isPosOnlyUser(req.user) });
  }

  @Post('close/:id')
  async close(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { closingBalance: number; cashBreakdown?: any; declaredDetails?: any; notes?: string; countedCash?: Record<string, number> }
  ) {
    assertStaff(req.user);
    if (!id) {
      throw new BadRequestException('ID de turno es requerido');
    }
    
    if (!body.countedCash && (body.closingBalance === undefined || body.closingBalance === null || Number(body.closingBalance) < 0)) {
      throw new BadRequestException('Monto de cierre inválido');
    }
    
    await assertOwned(this.prisma, 'shift', id, req.user);
    const targetShift = await this.prisma.shift.findUnique({ where: { id }, select: { userId: true } });
    if (
      targetShift &&
      targetShift.userId !== req.user.id &&
      !isSyncroTeam(req.user) &&
      !hasPrivilege(req.user, 'contabilidad', 'configuracion')
    ) {
      throw new ForbiddenException('Solo puedes cerrar tu propio turno');
    }
    return this.shiftsService.close(
      id,
      body.closingBalance,
      body.cashBreakdown,
      body.declaredDetails,
      body.notes,
      body.countedCash,
      { blindForCashier: isPosOnlyUser(req.user) }
    );
  }

  @Get('active')
  async getActive(@Req() req: any) {
    assertStaff(req.user);
    if (!req.user || !req.user.id) {
      throw new BadRequestException('Usuario no autenticado');
    }
    
    const shift = await this.shiftsService.getActive(req.user.id, { blindForCashier: isPosOnlyUser(req.user) });
    return shift || { status: 'CLOSED' };
  }

  @Get()
  async findAll(@Req() req: any) {
    assertStaff(req.user);
    const blindForCashier = isPosOnlyUser(req.user);
    const scope = blindForCashier
      ? { ...ownedBy('shift', req.user), userId: req.user.id }
      : ownedBy('shift', req.user);
    return this.shiftsService.findAll(scope, { blindForCashier, businessId: req.user.businessId });
  }
}
