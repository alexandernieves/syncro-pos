import { Module } from '@nestjs/common';
import { AiAgentController } from './ai-agent.controller';
import { AiAgentService } from './ai-agent.service';
import { EmbeddingsService } from './embeddings.service';
import { VoiceBiometricsService } from './voice-biometrics.service';
import { PrismaModule } from '../prisma/prisma.module';
import { ChatModule } from '../chat/chat.module';
import { UploadsModule } from '../uploads/uploads.module';
import { ProductsModule } from '../products/products.module';
import { SalesModule } from '../sales/sales.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [PrismaModule, ChatModule, UploadsModule, ProductsModule, SalesModule, SettingsModule],
  controllers: [AiAgentController],
  providers: [AiAgentService, EmbeddingsService, VoiceBiometricsService],
  exports: [AiAgentService, VoiceBiometricsService],
})
export class AiAgentModule {}
