import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { of, lastValueFrom } from 'rxjs';
import {
  assertManager,
  assertPrivilege,
  assertSafePublicUrl,
  assertStaff,
  hasPrivilege,
  isPosOnlyUser,
} from './access';
import { TenantScopeInterceptor } from './tenant-scope.interceptor';

describe('access RBAC & SSRF helpers', () => {
  it('identifies POS-only cashiers accurately', () => {
    expect(isPosOnlyUser({ role: 'pos', permissions: [] })).toBe(true);
    expect(isPosOnlyUser({ role: 'Cajero', permissions: ['pos'] })).toBe(true);
    expect(isPosOnlyUser({ role: 'cajero', permissions: [] })).toBe(true);
    expect(isPosOnlyUser({ role: 'Cajero', permissions: ['pos', 'inventario'] })).toBe(false);
    expect(isPosOnlyUser({ role: 'ownerpos', permissions: ['all'] })).toBe(false);
  });

  it('blocks client accounts from staff and privilege checks', () => {
    const client = { id: 'c1', role: 'client', permissions: [], businessId: 'b1' };
    expect(() => assertStaff(client)).toThrow(ForbiddenException);
    expect(() => assertPrivilege(client, 'contabilidad')).toThrow(ForbiddenException);
    expect(() => assertManager(client)).toThrow(ForbiddenException);
    expect(hasPrivilege(client, 'pos')).toBe(false);
  });

  it('enforces granular privileges vs owner roles', () => {
    const cashier = { id: 'u1', role: 'Cajero', permissions: ['pos'], businessId: 'b1' };
    const accountant = { id: 'u2', role: 'Contador', permissions: ['contabilidad', 'reportes'], businessId: 'b1' };
    const owner = { id: 'u3', role: 'ownerpos', permissions: ['all'], businessId: 'b1' };

    expect(() => assertPrivilege(cashier, 'contabilidad')).toThrow(ForbiddenException);
    expect(() => assertManager(cashier)).toThrow(ForbiddenException);

    expect(() => assertPrivilege(accountant, 'contabilidad')).not.toThrow();
    expect(() => assertManager(accountant)).toThrow(ForbiddenException);

    expect(() => assertPrivilege(owner, 'contabilidad')).not.toThrow();
    expect(() => assertManager(owner)).not.toThrow();
  });

  it('rejects private/loopback/non-http URLs in assertSafePublicUrl', async () => {
    await expect(assertSafePublicUrl('http://127.0.0.1:9000/secret')).rejects.toThrow(BadRequestException);
    await expect(assertSafePublicUrl('http://localhost/admin')).rejects.toThrow(BadRequestException);
    await expect(assertSafePublicUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow(BadRequestException);
    await expect(assertSafePublicUrl('http://172.19.0.12/api')).rejects.toThrow(BadRequestException);
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow(BadRequestException);
  });
});

describe('TenantScopeInterceptor client & tenant boundaries', () => {
  const prismaMock: any = {};
  const interceptor = new TenantScopeInterceptor(prismaMock);

  const makeCtx = (req: any) =>
    ({
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req }),
    }) as any;

  it('blocks a client JWT from accessing staff routes on their own business', async () => {
    const ctx = makeCtx({
      method: 'GET',
      path: '/api/accounting/financial-statements',
      user: { id: 'c1', role: 'client', businessId: 'biz-1' },
      params: {},
      query: {},
      body: {},
    });

    await expect(interceptor.intercept(ctx, { handle: () => of('ok') })).rejects.toThrow(ForbiddenException);
  });

  it('blocks a client JWT from accessing /users even when businessId is null', async () => {
    const ctx = makeCtx({
      method: 'GET',
      path: '/api/users',
      user: { id: null, role: 'client', businessId: null },
      params: {},
      query: {},
      body: {},
    });

    await expect(interceptor.intercept(ctx, { handle: () => of('ok') })).rejects.toThrow(ForbiddenException);
  });

  it('allows a client JWT onto legitimate portal endpoints', async () => {
    const ctx = makeCtx({
      method: 'GET',
      path: '/api/clients/portal/debts',
      user: { id: 'c1', role: 'client', businessId: 'biz-1' },
      params: {},
      query: {},
      body: {},
    });

    const out = await lastValueFrom(await interceptor.intercept(ctx, { handle: () => of('ok') }));
    expect(out).toBe('ok');
  });

  it('blocks cross-tenant businessId mismatch in request body', async () => {
    const ctx = makeCtx({
      method: 'POST',
      path: '/api/sales',
      user: { id: 'u1', role: 'ownerpos', businessId: 'biz-1' },
      params: {},
      query: {},
      body: { businessId: 'biz-2' },
    });

    await expect(interceptor.intercept(ctx, { handle: () => of('ok') })).rejects.toThrow(ForbiddenException);
  });
});
