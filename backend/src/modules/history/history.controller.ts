import { Controller, Get, Delete, Query, Param, UseGuards, Request } from '@nestjs/common';
import { HistoryService } from './history.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { assertManager, assertPrivilege } from '../../common/access';

@Controller('history')
@UseGuards(JwtAuthGuard)
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Get()
  async findAll(@Query() query: any, @Request() req: any) {
    assertPrivilege(req.user, 'historial', 'configuracion');
    const businessId = req.user?.businessId;
    return this.historyService.findAll({ ...query, businessId });
  }

  @Get('stats')
  async getStats(@Request() req: any) {
    assertPrivilege(req.user, 'historial', 'configuracion');
    const businessId = req.user?.businessId;
    return this.historyService.getStats(businessId);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Request() req: any) {
    assertManager(req.user, 'Solo el dueño o un administrador puede eliminar registros del historial');
    const businessId = req.user?.businessId;
    return this.historyService.remove(id, businessId);
  }
}
