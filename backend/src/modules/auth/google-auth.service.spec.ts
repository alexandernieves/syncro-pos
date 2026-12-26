import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';

describe('GoogleAuthService & AuthService Google auto-register/login', () => {
  const prevEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...prevEnv,
      JWT_SECRET: 'test-jwt-secret-for-google-auth',
      GOOGLE_AUTH_CLIENT_ID: 'client-id-123.apps.googleusercontent.com',
      GOOGLE_AUTH_CLIENT_SECRET: 'client-secret-xyz',
      GOOGLE_AUTH_REDIRECT_URI: 'https://ebanocontrol.total-net.net/api/auth/google/callback',
    };
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  it('signs and verifies OAuth state, rejecting tampered states', () => {
    const svc = new GoogleAuthService({} as AuthService);
    const req = { headers: { host: 'ebanocontrol.total-net.net', 'x-forwarded-proto': 'https' }, protocol: 'https' } as any;
    const { url } = svc.buildAuthUrl(req, 'https://ebanocontrol.total-net.net', true);
    const state = new URL(url).searchParams.get('state')!;
    const parsed = svc.parseState(state);
    expect(parsed.origin).toBe('https://ebanocontrol.total-net.net');
    expect(parsed.remember).toBe(true);

    const [b64, sig] = state.split('.');
    const badSig = sig.slice(0, -1) + (sig.endsWith('a') ? 'b' : 'a');
    expect(() => svc.parseState(`${b64}.${badSig}`)).toThrow(BadRequestException);
  });

  it('rejects open-redirect external origins and uses configured origin', () => {
    const svc = new GoogleAuthService({} as AuthService);
    const req = { headers: { host: 'ebanocontrol.total-net.net', 'x-forwarded-proto': 'https' }, protocol: 'https' } as any;
    const origin = svc.resolveFrontendOrigin(req, 'https://evil-phish.example.com');
    expect(origin).toBe('https://ebanocontrol.total-net.net');
  });

  it('auto-registers first-time Google user and logs in returning Google user', async () => {
    const usersByEmail = new Map<string, any>();

    const prisma: any = {
      user: {
        findFirst: jest.fn(async ({ where }: any) => {
          const email = String(where?.email?.equals || '').toLowerCase();
          return usersByEmail.get(email) ?? null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          for (const [k, u] of usersByEmail) {
            if (u.id === where.id) {
              const next = { ...u, ...data };
              usersByEmail.set(k, next);
              return next;
            }
          }
          return null;
        }),
      },
      business: {
        create: jest.fn(async ({ data }: any) => ({ id: 'biz-1', ...data })),
        findUnique: jest.fn(async () => ({ status: 'ACTIVE', suspendedReason: null })),
      },
      setting: { create: jest.fn(async () => ({ id: 'set-1' })) },
      branch: { create: jest.fn(async () => ({ id: 'br-1' })) },
    };

    const usersService: any = {
      create: jest.fn(async (data: any) => {
        const created = {
          id: 'user-1',
          email: data.email,
          name: data.name,
          role: data.role,
          permissions: data.permissions,
          branchIds: [],
          country: data.country,
          city: null,
          avatar: data.avatar ?? null,
          businessId: data.businessId,
        };
        usersByEmail.set(created.email.toLowerCase(), created);
        return created;
      }),
    };

    const jwtService: any = { sign: jest.fn(() => 'signed-jwt-token') };
    const historyService: any = { logAction: jest.fn(async () => undefined) };
    const pushCampaigns: any = { automate: jest.fn(async () => undefined) };

    const authService = new AuthService(
      usersService,
      jwtService,
      {} as any,
      {} as any,
      historyService,
      prisma,
      pushCampaigns,
      {} as any,
    );

    // 1st sign-in -> treated as registration
    const first = await authService.loginOrRegisterWithGoogle({
      email: 'ComercioNuevo@gmail.com',
      name: 'Comercio Nuevo',
      picture: 'https://lh3.googleusercontent.com/a/avatar',
    });
    expect(first.isNewUser).toBe(true);
    expect(first.access_token).toBe('signed-jwt-token');
    expect(first.user.role).toBe('ownerpos');
    expect(prisma.business.create).toHaveBeenCalledTimes(1);

    // 2nd sign-in -> treated as normal login (no new business/user created)
    const second = await authService.loginOrRegisterWithGoogle({
      email: 'comercionuevo@gmail.com',
      name: 'Comercio Nuevo',
    });
    expect(second.isNewUser).toBe(false);
    expect(second.access_token).toBe('signed-jwt-token');
    expect(prisma.business.create).toHaveBeenCalledTimes(1);
    expect(usersService.create).toHaveBeenCalledTimes(1);

    // Deleted account stays blocked
    usersByEmail.get('comercionuevo@gmail.com').role = 'deleted';
    await expect(
      authService.loginOrRegisterWithGoogle({ email: 'comercionuevo@gmail.com' }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
