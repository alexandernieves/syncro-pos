import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  ConflictException,
  Get,
  Request,
  Req,
  Res,
  UseGuards,
  Query,
  Delete,
  BadRequestException,
  Ip,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { Throttle, SkipThrottle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private googleAuthService: GoogleAuthService,
  ) {}

  // ── Login ─────────────────────────────────────────────────────────────────
  // Strict rate-limit: max 8 attempts per 15 minutes per IP and account
  @Throttle({ default: { limit: 8, ttl: 900000 } })
  @Post('login')
  async login(@Body() body: any, @Ip() ip: string) {
    const user = await this.authService.validateUser(body.email, body.password, ip);
    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas');
    }
    return this.authService.login(user);
  }

  // ── Client Portal Login ───────────────────────────────────────────────────
  @Post('client-login')
  async clientLogin(
    @Body('documentId') documentId: string,
    @Body('password') password?: string,
  ) {
    if (!documentId) {
      throw new BadRequestException('El número de documento es requerido');
    }
    return this.authService.clientLogin(documentId, password);
  }

  /** Syncro Credit: create an account from the app (cédula, name, phone, password) */
  @Throttle({ default: { limit: 6, ttl: 3600000 } })
  @Post('credit/register')
  creditRegister(@Body() body: any) {
    return this.authService.creditRegisterStart(body);
  }

  /** Syncro Credit: the WhatsApp code of the sign-up */
  @Throttle({ default: { limit: 8, ttl: 900000 } })
  @Post('credit/verify')
  creditVerify(@Body() body: any) {
    return this.authService.creditRegisterVerify(body);
  }

  @Post('client-check-status')
  async clientCheckStatus(@Body('documentId') documentId: string) {
    if (!documentId) {
      throw new BadRequestException('El número de documento es requerido');
    }
    return this.authService.clientCheckStatus(documentId);
  }

  @Post('client-register-password')
  async clientRegisterPassword(
    @Body('documentId') documentId: string,
    @Body('activationCode') activationCode: string,
    @Body('password') password: string,
  ) {
    if (!documentId || !activationCode || !password) {
      throw new BadRequestException('Todos los campos son requeridos');
    }
    return this.authService.clientRegisterPassword(documentId, activationCode, password);
  }

  // ── Register ──────────────────────────────────────────────────────────────
  // Moderate rate-limit: max 3 registrations per hour per IP
  @Throttle({ default: { limit: 3, ttl: 3600000 } })
  @Post('register')
  async register(@Body() body: any) {
    try {
      return await this.authService.register(body);
    } catch (err: any) {
      if (
        err?.code === 'P2002' ||
        err?.code === 11000 ||
        (err?.message && err.message.includes('E11000'))
      ) {
        throw new ConflictException(
          'Esta cuenta ya existe. El correo electrónico o nombre de negocio ya está registrado.',
        );
      }
      throw err;
    }
  }

  // ── Google OAuth (Auto Sign-In / Auto First-Time Register) ────────────────
  @SkipThrottle()
  @Get('google/status')
  googleStatus() {
    return { enabled: this.googleAuthService.isConfigured() };
  }

  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Get('google')
  googleStart(
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
    @Query('origin') origin?: string,
    @Query('remember') remember?: string,
  ) {
    const frontendOrigin = this.googleAuthService.resolveFrontendOrigin(req, origin);
    try {
      const { url } = this.googleAuthService.buildAuthUrl(
        req,
        origin,
        remember === '1' || remember === 'true',
      );
      return res.redirect(url);
    } catch (err: any) {
      const msg = err?.message || 'No se pudo iniciar con Google.';
      return res.redirect(`${frontendOrigin}/login/?google_error=${encodeURIComponent(msg)}`);
    }
  }

  @SkipThrottle()
  @Get('google/callback')
  async googleCallback(
    @Req() req: ExpressRequest,
    @Res() res: ExpressResponse,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    let fallbackOrigin = this.googleAuthService.resolveFrontendOrigin(req);
    try {
      if (state) {
        try {
          const parsed = this.googleAuthService.parseState(state);
          fallbackOrigin = this.googleAuthService.resolveFrontendOrigin(req, parsed.origin);
        } catch {
          // keep server-derived origin
        }
      }
      if (error) {
        const msg =
          error === 'access_denied'
            ? 'Inicio de sesión con Google cancelado.'
            : 'Google no autorizó el acceso.';
        return res.redirect(`${fallbackOrigin}/login/?google_error=${encodeURIComponent(msg)}`);
      }
      if (!code || !state) {
        return res.redirect(
          `${fallbackOrigin}/login/?google_error=${encodeURIComponent('Respuesta incompleta de Google.')}`,
        );
      }
      const { redirectUrl } = await this.googleAuthService.handleCallback(req, code, state);
      return res.redirect(redirectUrl);
    } catch (err: any) {
      const msg = err?.message || 'No se pudo iniciar sesión con Google.';
      return res.redirect(`${fallbackOrigin}/login/?google_error=${encodeURIComponent(msg)}`);
    }
  }

  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('google/exchange')
  googleExchange(@Body('code') code: string) {
    return this.googleAuthService.exchangeCode(code);
  }

  // ── Verify Password ───────────────────────────────────────────────────────
  @UseGuards(AuthGuard('jwt'))
  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @Post('verify-password')
  async verifyPassword(@Body() body: any, @Request() req: any) {
    const user = await this.authService.validateUser(req.user.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Contraseña incorrecta');
    }
    return { success: true };
  }

  // ── Session Info ──────────────────────────────────────────────────────────
  @SkipThrottle()
  @Get('session')
  async getSession(@Request() req: any) {
    const userAgent = req.headers['user-agent'] || '';
    const ip =
      req.headers['x-forwarded-for'] ||
      req.socket.remoteAddress ||
      req.ip ||
      '127.0.0.1';

    const displayIp = typeof ip === 'string' ? ip.split(',')[0].trim() : ip;

    let platform = 'Desconocida';
    if (userAgent.includes('Macintosh')) platform = 'Mac OS';
    else if (userAgent.includes('Windows')) platform = 'Windows';
    else if (userAgent.includes('Linux')) platform = 'Linux';
    else if (userAgent.includes('Android')) platform = 'Android';
    else if (userAgent.includes('iPhone') || userAgent.includes('iPad')) platform = 'iOS';

    return {
      userAgent,
      ip: displayIp,
      timestamp: new Date().toISOString(),
      platform,
    };
  }

  // ── Saved Profiles ────────────────────────────────────────────────────────
  // Public — clientId is a device-bound UUID, not sensitive data.
  // The profile list only contains names/emails the user themselves saved.
  @SkipThrottle()
  @Get('saved-profiles')
  async getSavedProfiles(
    @Query('clientId') clientId: string,
  ) {
    if (!clientId) return [];
    return this.authService.getSavedProfiles(clientId);
  }

  // Requires JWT — only an authenticated user can save their own profile
  @UseGuards(AuthGuard('jwt'))
  @Post('saved-profiles')
  async saveProfile(
    @Body()
    body: {
      clientId: string;
      email: string;
      name: string;
      role?: string;
      businessName?: string;
    },
  ) {
    if (!body.clientId || !body.email || !body.name) {
      throw new BadRequestException('Faltan campos requeridos');
    }
    return this.authService.saveProfile(body);
  }

  // Public — user can remove their own saved profile from the login screen
  @Delete('saved-profiles')
  async deleteSavedProfile(
    @Query('clientId') clientId: string,
    @Query('email') email: string,
  ) {
    if (!clientId || !email) {
      throw new BadRequestException('Faltan campos requeridos');
    }
    return this.authService.deleteSavedProfile(clientId, email);
  }
}
