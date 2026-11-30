import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SalesModule } from '../sales/sales.module';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';
import { ProductImporterService } from './product-importer.service';

@Module({
  imports: [PrismaModule, NotificationsModule, SalesModule],
  controllers: [StorefrontController],
  providers: [StorefrontService, ProductImporterService],
  exports: [StorefrontService],
})
export class StorefrontModule {}
