import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MobileCaptureService } from './mobile-capture.service';

describe('MobileCaptureService', () => {
  it('creates an isolated session, accepts phone upload, and consumes image once', async () => {
    const prisma: any = {
      business: { findUnique: jest.fn(async () => ({ name: 'Bodega Nubi' })) },
      branch: { findFirst: jest.fn(async () => ({ id: 'br-1', name: 'Principal' })) },
    };

    const svc = new MobileCaptureService(prisma);
    const created = await svc.createSession({
      userId: 'u-1',
      businessId: 'biz-1',
      branchId: 'br-1',
      userName: 'Paola',
    });

    expect(created.token).toBeTruthy();
    expect(created.businessName).toBe('Bodega Nubi');
    expect(created.branchName).toBe('Principal');

    // Another tenant/user cannot poll it
    expect(() => svc.pollSession(created.token, { userId: 'u-2', businessId: 'biz-1' })).toThrow(ForbiddenException);
    expect(() => svc.pollSession(created.token, { userId: 'u-1', businessId: 'biz-2' })).toThrow(ForbiddenException);

    // Phone reads public metadata
    const info = svc.getPublicInfo(created.token);
    expect(info.valid).toBe(true);
    expect(info.businessName).toBe('Bodega Nubi');

    // Phone uploads photo in audit mode
    const uploaded = svc.uploadFromPhone(created.token, {
      imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      mode: 'audit',
      autoSend: true,
    });
    expect(uploaded.ok).toBe(true);

    // Desktop polls and receives the uploaded image once
    const polled = svc.pollSession(created.token, { userId: 'u-1', businessId: 'biz-1' }) as any;
    expect(polled.status).toBe('uploaded');
    expect(polled.mode).toBe('audit');
    expect(polled.prompt).toContain('conteo físico');
    expect(polled.imageDataUrl).toContain('data:image/jpeg');

    // Cannot re-upload to a consumed token
    expect(() =>
      svc.uploadFromPhone(created.token, {
        imageDataUrl: 'data:image/jpeg;base64,AAAA',
        mode: 'restock',
      }),
    ).toThrow(BadRequestException);

    // Subsequent poll sees consumed without returning image
    const after = svc.pollSession(created.token, { userId: 'u-1', businessId: 'biz-1' }) as any;
    expect(after.status).toBe('consumed');
    expect(after.imageDataUrl).toBeUndefined();

    // Unknown token returns NotFoundException
    expect(() => svc.getPublicInfo('non-existent')).toThrow(NotFoundException);
  });
});
