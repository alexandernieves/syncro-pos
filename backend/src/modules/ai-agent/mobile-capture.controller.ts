import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MobileCaptureService, type MobileCaptureMode } from './mobile-capture.service';

@Controller('ai-agent/mobile-capture')
export class MobileCaptureController {
  constructor(private readonly mobileCapture: MobileCaptureService) {}

  @UseGuards(JwtAuthGuard)
  @Post('session')
  createSession(@Req() req: any, @Body('branchId') branchId?: string) {
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    return this.mobileCapture.createSession({
      userId,
      businessId,
      branchId,
      userName: req.user?.name || req.user?.email,
    });
  }

  @UseGuards(JwtAuthGuard)
  @SkipThrottle()
  @Get('session/:token')
  pollSession(@Param('token') token: string, @Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    const businessId = req.user?.businessId;
    return this.mobileCapture.pollSession(token, { userId, businessId });
  }

  @SkipThrottle()
  @Get('public/:token')
  publicInfo(@Param('token') token: string) {
    return this.mobileCapture.getPublicInfo(token);
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('public/:token/upload')
  uploadFromPhone(
    @Param('token') token: string,
    @Body()
    body: {
      imageDataUrl?: string;
      mode?: MobileCaptureMode;
      prompt?: string;
      autoSend?: boolean;
    },
  ) {
    return this.mobileCapture.uploadFromPhone(token, body);
  }
}
