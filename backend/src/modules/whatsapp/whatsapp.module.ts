import { Module, forwardRef } from '@nestjs/common';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppController } from './whatsapp.controller';
import { WhatsAppGateway } from './whatsapp.gateway';
import { WhatsAppAlertsService } from './whatsapp-alerts.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AiAgentModule } from '../ai-agent/ai-agent.module';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [PrismaModule, forwardRef(() => AiAgentModule), UploadsModule],
  controllers: [WhatsAppController],
  providers: [WhatsAppService, WhatsAppGateway, WhatsAppAlertsService],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
