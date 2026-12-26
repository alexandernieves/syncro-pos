import { ForbiddenException, NotFoundException } from '@nestjs/common';
jest.mock('./ai-agent.service', () => ({ AiAgentService: class {} }));
import { MobileCaptureService } from './mobile-capture.service';

describe('MobileCaptureService (multi-photo & AI validation)', () => {
  it('supports multi-photo batches, blocks customer sale receipts via AI, and allows continuous registers', async () => {
    const prisma: any = {
      business: { findUnique: jest.fn(async () => ({ name: 'Ebano' })) },
      branch: { findFirst: jest.fn(async () => ({ id: 'br-1', name: 'Principal' })) },
    };

    const aiAgent: any = {
      validateInventoryImages: jest.fn(async ({ images, mode }: any) => {
        if (images[0].includes('FAKE_SALE_VOUCHER')) {
          return {
            valid: false,
            severity: 'block',
            documentType: 'customer_sale_receipt',
            recommendedMode: 'restock',
            allowOverride: false,
            title: 'Comprobante de venta detectado',
            reason: 'Es un voucher de venta emitido al cliente, no una factura de proveedor.',
            detectedItemsCount: 2,
            matchedCatalogCount: 2,
            detectedItemsPreview: ['Agua', 'Toalla'],
          };
        }
        return {
          valid: true,
          severity: 'ok',
          documentType: mode === 'audit' ? 'physical_count' : 'supplier_invoice',
          recommendedMode: mode,
          allowOverride: true,
          title: 'Factura válida',
          reason: 'Lista para procesar.',
          detectedItemsCount: 3,
          matchedCatalogCount: 1,
          detectedItemsPreview: ['Refresco'],
        };
      }),
    };

    const svc = new MobileCaptureService(prisma, aiAgent);
    const created = await svc.createSession({
      userId: 'u-1',
      businessId: 'biz-1',
      branchId: 'br-1',
      userName: 'Paola',
    });

    // Rejects customer sale voucher on restock
    const blocked = await svc.uploadFromPhone(created.token, {
      images: ['data:image/jpeg;base64,FAKE_SALE_VOUCHER'],
      mode: 'restock',
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.validation?.documentType).toBe('customer_sale_receipt');

    // Tenant isolation on poll
    expect(() => svc.pollSession(created.token, { userId: 'u-2', businessId: 'biz-1' })).toThrow(ForbiddenException);

    // Multi-photo batch accepted
    const uploaded = await svc.uploadFromPhone(created.token, {
      images: ['data:image/jpeg;base64,PAGE1', 'data:image/jpeg;base64,PAGE2'],
      mode: 'audit',
      autoSend: true,
    });
    expect(uploaded.ok).toBe(true);

    // Desktop pops multi-photo batch
    const polled = svc.pollSession(created.token, { userId: 'u-1', businessId: 'biz-1' }) as any;
    expect(polled.status).toBe('uploaded');
    expect(polled.images).toHaveLength(2);
    expect(polled.prompt).toContain('conteo físico');

    // Desktop reports completion back to phone
    svc.reportResult(created.token, { userId: 'u-1', businessId: 'biz-1' }, {
      batchId: polled.batchId,
      ok: true,
      summary: 'Conteo físico finalizado. 3 artículos conciliados.',
    });
    const pub = svc.getPublicInfo(created.token);
    expect(pub.lastResult?.state).toBe('completed');
    expect(pub.lastResult?.summary).toContain('3 artículos conciliados');

    // Continuous reuse of same QR session for another registration
    const secondUpload = await svc.uploadFromPhone(created.token, {
      images: ['data:image/jpeg;base64,NEXT_BATCH'],
      mode: 'inventory_load',
    });
    expect(secondUpload.ok).toBe(true);
    const secondPoll = svc.pollSession(created.token, { userId: 'u-1', businessId: 'biz-1' }) as any;
    expect(secondPoll.status).toBe('uploaded');
    expect(secondPoll.images).toEqual(['data:image/jpeg;base64,NEXT_BATCH']);

    // Unknown token throws NotFoundException
    expect(() => svc.getPublicInfo('bad-token')).toThrow(NotFoundException);
  });
});
