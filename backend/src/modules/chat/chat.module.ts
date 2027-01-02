import { Module } from '@nestjs/common';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { ChatGateway } from './chat.gateway';
import { PushService } from './push.service';
import { PushController } from './push.controller';
import { ChatDeliveryController } from './chat-delivery.controller';
import { PosScannerController } from './pos-scanner.controller';
import { PosScannerService } from './pos-scanner.service';
import { PrismaModule } from '../prisma/prisma.module';
import { ProductsModule } from '../products/products.module';
import { InventoryModule } from '../inventory/inventory.module';

@Module({
  imports: [PrismaModule, ProductsModule, InventoryModule],
  controllers: [ChatController, PushController, ChatDeliveryController, PosScannerController],
  providers: [ChatService, ChatGateway, PushService, PosScannerService],
  exports: [ChatService, PushService, ChatGateway, PosScannerService],
})
export class ChatModule {}
