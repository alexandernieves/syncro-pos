import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { suspendedMessage, suspensionOf } from '../syncro-admin/suspension';
import { ConfigService } from '@nestjs/config';
import { activeUserState } from './closed-accounts';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private configService: ConfigService, private prisma: PrismaService) {
    const secret = configService.getOrThrow<string>('JWT_SECRET');
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: any) {
    // A business suspended from Syncro central loses access on its next request
    if (payload.businessId && payload.role !== 'syncropos') {
      const s = await suspensionOf(payload.businessId, (id) => this.prisma.business.findUnique({ where: { id }, select: { status: true, suspendedReason: true } }));
      if (s.suspended) throw new UnauthorizedException(suspendedMessage(s.reason));
    }
    if (payload.role === 'client') {
      return {
        id: payload.sub,
        cu: payload.cu,
        email: payload.email,
        role: 'client',
        permissions: [],
        branchIds: [],
        name: payload.name,
        businessId: payload.businessId,
      };
    }
    let liveRole = payload.role;
    let livePermissions: string[] = Array.isArray(payload.permissions) ? payload.permissions : [];
    let liveBranchIds: string[] = Array.isArray(payload.branchIds) ? payload.branchIds : [];
    // Someone removed from the business can't keep using an old session, and role/permission edits take effect immediately
    if (payload.sub) {
      const state = await activeUserState(payload.sub, (id) =>
        this.prisma.user.findUnique({ where: { id }, select: { role: true, permissions: true, branchIds: true } }),
      );
      if (!state.open) throw new UnauthorizedException('Tu usuario fue eliminado de este negocio');
      if (state.role) liveRole = state.role;
      if (state.permissions) livePermissions = state.permissions;
      if (state.branchIds) liveBranchIds = state.branchIds;
    }
    return {
      id: payload.sub,
      cu: payload.cu,
      email: payload.email,
      role: liveRole,
      permissions: livePermissions,
      branchIds: liveBranchIds,
      name: payload.name,
      businessId: payload.businessId,
    };
  }
}
