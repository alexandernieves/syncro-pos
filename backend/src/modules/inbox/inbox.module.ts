import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { InboxController } from './inbox.controller';

@Module({
  imports: [PrismaModule],
  controllers: [InboxController],
})
export class InboxModule {}
