import { Module, forwardRef } from '@nestjs/common';
import { AiAgentController } from './ai-agent.controller';
import { AiAgentService } from './ai-agent.service';
import { EmbeddingsService } from './embeddings.service';
import { VoiceBiometricsService } from './voice-biometrics.service';
import { NubiDigitalWorkerService } from './nubi-digital-worker.service';
import { PrismaModule } from '../prisma/prisma.module';
import { ChatModule } from '../chat/chat.module';
import { UploadsModule } from '../uploads/uploads.module';
import { ProductsModule } from '../products/products.module';
import { SalesModule } from '../sales/sales.module';
import { SettingsModule } from '../settings/settings.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [
    PrismaModule,
    ChatModule,
    UploadsModule,
    ProductsModule,
    SalesModule,
    SettingsModule,
    forwardRef(() => WhatsAppModule),
  ],
  controllers: [AiAgentController],
  providers: [AiAgentService, EmbeddingsService, VoiceBiometricsService, NubiDigitalWorkerService],
  exports: [AiAgentService, VoiceBiometricsService, NubiDigitalWorkerService],
})
export class AiAgentModule {}
