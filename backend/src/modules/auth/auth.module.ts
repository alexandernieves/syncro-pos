import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';
import { AuthController } from './auth.controller';
import { BiometricController } from './biometric.controller';
import { BiometricService } from './biometric.service';
import { UsersModule } from '../users/users.module';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './jwt.strategy';
import { SettingsModule } from '../settings/settings.module';
import { BranchesModule } from '../branches/branches.module';
import { HistoryModule } from '../history/history.module';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [
    UsersModule,
    SettingsModule,
    BranchesModule,
    HistoryModule,
    PrismaModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('[AuthModule] JWT_SECRET env var is not set! Refusing to start.');
        }
        return {
          secret,
          signOptions: {
            expiresIn: '8h',       // Tokens expire after 8 hours
            issuer: 'syncro-pos',  // Identify the issuer
            audience: 'syncro-pos-app',
          },
        };
      },
      inject: [ConfigService],
    }),
  ],
  providers: [AuthService, GoogleAuthService, JwtStrategy, BiometricService],
  controllers: [AuthController, BiometricController],
  exports: [AuthService],
})
export class AuthModule {}
