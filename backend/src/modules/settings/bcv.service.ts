import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import * as https from 'https';
import * as tls from 'tls';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

// Sectigo Public Server Authentication CA OV R36: bcv.org.ve serves an incomplete chain
// without this intermediate CA, causing Node fetch/OpenSSL to fail with UNABLE_TO_VERIFY_LEAF_SIGNATURE.
const SECTIGO_OV_R36_PEM = `-----BEGIN CERTIFICATE-----
MIIGTDCCBDSgAwIBAgIQLBo8dulD3d3/GRsxiQrtcTANBgkqhkiG9w0BAQwFADBf
MQswCQYDVQQGEwJHQjEYMBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTYwNAYDVQQD
Ey1TZWN0aWdvIFB1YmxpYyBTZXJ2ZXIgQXV0aGVudGljYXRpb24gUm9vdCBSNDYw
HhcNMjEwMzIyMDAwMDAwWhcNMzYwMzIxMjM1OTU5WjBgMQswCQYDVQQGEwJHQjEY
MBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTcwNQYDVQQDEy5TZWN0aWdvIFB1Ymxp
YyBTZXJ2ZXIgQXV0aGVudGljYXRpb24gQ0EgT1YgUjM2MIIBojANBgkqhkiG9w0B
AQEFAAOCAY8AMIIBigKCAYEApkMtJ3R06jo0fceI0M52B7K+TyMeGcv2BQ5AVc3j
lYt76TvHIu/nNe22W/RJXX9rWUD/2GE6GF5x0V4bsY7K3IeJ8E7+KzG/TGboySfD
u+F52jqQBbY62ofhYjMeiAbLI02+FqwHeM8uIrUtcX8b2RCxF358TB0NHVccAXZc
FYgZndZCeXxjuca7pJJ20LLUnXtgXcjAE1vY4WvbReW0W6mkeZyNGdmpTcFs5Y+s
yy6LtE5Zocji9J9NlNnReox2RWVyEXpA1ChZ4gqN+ZpVSIQ0HBorVFbBKyhdZyEX
gZgNSNtBRwxqwIzJePJhYd4ZUhO1vk+/uP3nwDk0p95q/j7naXNCSvESnrHPypaB
WRK066nKfPRPi9m9kIOhMdYfS8giFRTcdgL24Ycilj7ecAK9Trh0VbjwouJ4WH+x
bt47u68ZFCD/ac55I0DNHkCpaPruj6e9Rmr7K46wZDAYXuEAqB7tGG/jd6JAA+H2
O44CV98NRsU213f1kScIZntNAgMBAAGjggGBMIIBfTAfBgNVHSMEGDAWgBRWc1hk
lfmSGrASKgRieaFAFYghSTAdBgNVHQ4EFgQU42Z0u3BojSxdTg6mSo+bNyKcgpIw
DgYDVR0PAQH/BAQDAgGGMBIGA1UdEwEB/wQIMAYBAf8CAQAwHQYDVR0lBBYwFAYI
KwYBBQUHAwEGCCsGAQUFBwMCMBsGA1UdIAQUMBIwBgYEVR0gADAIBgZngQwBAgIw
VAYDVR0fBE0wSzBJoEegRYZDaHR0cDovL2NybC5zZWN0aWdvLmNvbS9TZWN0aWdv
UHVibGljU2VydmVyQXV0aGVudGljYXRpb25Sb290UjQ2LmNybDCBhAYIKwYBBQUH
AQEEeDB2ME8GCCsGAQUFBzAChkNodHRwOi8vY3J0LnNlY3RpZ28uY29tL1NlY3Rp
Z29QdWJsaWNTZXJ2ZXJBdXRoZW50aWNhdGlvblJvb3RSNDYucDdjMCMGCCsGAQUF
BzABhhdodHRwOi8vb2NzcC5zZWN0aWdvLmNvbTANBgkqhkiG9w0BAQwFAAOCAgEA
BZXWDHWC3cubb/e1I1kzi8lPFiK/ZUoH09ufmVOrc5ObYH/XKkWUexSPqRkwKFKr
7r8OuG+p7VNB8rifX6uopqKAgsvZtZsq7iAFw04To6vNcxeBt1Eush3cQ4b8nbQR
MQLChgEAqwhuXp9P48T4QEBSksYav7+aFjNySsLYlPzNqVM3RNwvBdvp6vgDtGwc
xlKQZVuuNVIaoYyls8swhxDeSHKpRdxRauTLZ+pl+wGvy0pnrLEJGSz9mOEmfbod
e/XopR2NGqaHJ6bIjyxPu6UtyQGI26En7UAEozACrHz06Nx2jTAY9E6NeB6XuobE
wLK025ZRmvglcURG1BrV24tGHHTgxCe8M3oGlpUSMTKQ2dkgljZVYt+gKdFtWELZ
MuRdi+X3XsrR8LFz+aLUiDRfQqhmw3RxjIyVKvvu9UPYY1nsvxYmFnUSeM+2q1z/
iPUry+xDY9MC6+IhleKT094VKdFVp7LXH42+wvU+17lRolQ2mK2N/nBLVBwaIhib
QXw4VYKwB86Bc6eS6iqsc94KEgD/U4VsjmgfhK+Xp4NM+VYzTTa3QeV3p8xOM0cw
q1p8oZFA+OBcz3FYWpDIe5j0NWKlw9hXsTyPY/HeZUV59akskSOSRSmDfe8wJDPX
58uB9/7lud0G3x0pxQAcffP0ayKavNwDTw4UfJ34cEw=
-----END CERTIFICATE-----`;

const BCV_CA = [...tls.rootCertificates, SECTIGO_OV_R36_PEM];

type BcvFetchResult = {
  rateUsd: number;
  rateEur: number | null;
  updateDate: string;
  source: 'BCV' | 'DOLARAPI';
};

const formatSpanishDate = (d: Date) => {
  const parts = new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(d);
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const weekday = cap(parts.find((p) => p.type === 'weekday')?.value ?? '');
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = cap(parts.find((p) => p.type === 'month')?.value ?? '');
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  return `${weekday}, ${day} ${month} ${year}`;
};

const sameNum = (a: number | null | undefined, b: number | null | undefined, eps = 0.0001) =>
  Math.abs(Number(a ?? 0) - Number(b ?? 0)) < eps;

@Injectable()
export class BcvService implements OnModuleInit {
  private readonly logger = new Logger(BcvService.name);
  private syncingAll = false;
  private bootTimer?: NodeJS.Timeout;

  constructor(
    private settingsService: SettingsService,
    private prisma: PrismaService,
  ) {}

  onModuleInit() {
    // Run an initial check shortly after startup so any published BCV rate applies right away.
    this.bootTimer = setTimeout(() => {
      void this.scheduledSync();
    }, 5000);
    this.bootTimer.unref?.();
  }

  /** Checks BCV every 10 minutes and updates POS + Dashboard automatically when a change appears. */
  @Cron('0 */10 * * * *')
  async scheduledSync() {
    if (this.syncingAll) return;
    this.syncingAll = true;
    try {
      await this.syncAllBusinesses('AUTO');
    } catch (error: any) {
      this.logger.warn(`Sincronización automática BCV falló: ${error?.message || error}`);
    } finally {
      this.syncingAll = false;
    }
  }

  private buildSettingUpdate(
    bcv: BcvFetchResult,
    trm: { rate: number; date: string } | null,
  ) {
    const eur = bcv.rateEur && bcv.rateEur > 1 ? bcv.rateEur : 1;
    const updateData: Record<string, any> = {
      exchangeRate: bcv.rateUsd,
      exchangeRateEur: eur,
      bcvUpdateDate: bcv.updateDate,
      exchangeRateDashboard: bcv.rateUsd,
      exchangeRateDashboardEur: eur,
      bcvUpdateDateDashboard: bcv.updateDate,
    };
    if (trm) {
      updateData.exchangeRateCop = trm.rate;
      updateData.copUpdateDate = trm.date;
    }
    return updateData;
  }

  private async recordHistoryIfChanged(
    bcv: BcvFetchResult,
    trm: { rate: number; date: string } | null,
    trigger: 'AUTO' | 'MANUAL',
    businessId: string | null = null,
  ): Promise<boolean> {
    try {
      const latest = await this.prisma.exchangeRateHistory.findFirst({
        orderBy: { detectedAt: 'desc' },
      });
      const eur = bcv.rateEur && bcv.rateEur > 1 ? bcv.rateEur : 1;
      const cop = trm?.rate ?? latest?.rateCop ?? null;

      if (
        latest &&
        sameNum(latest.rateUsd, bcv.rateUsd) &&
        sameNum(latest.rateEur, eur) &&
        latest.bcvDate === bcv.updateDate &&
        sameNum(latest.rateCop, cop, 0.01)
      ) {
        return false;
      }

      await this.prisma.exchangeRateHistory.create({
        data: {
          rateUsd: bcv.rateUsd,
          rateEur: eur,
          rateCop: cop,
          bcvDate: bcv.updateDate,
          source: bcv.source,
          trigger,
          businessId,
        },
      });
      this.logger.log(
        `Nueva tasa BCV registrada (${trigger}/${bcv.source}): USD=${bcv.rateUsd} EUR=${eur} Fecha="${bcv.updateDate}"`,
      );
      return true;
    } catch (err: any) {
      this.logger.warn(`No se pudo guardar histórico de tasa: ${err?.message || err}`);
      return false;
    }
  }

  async syncAllBusinesses(trigger: 'AUTO' | 'MANUAL' = 'AUTO') {
    const [bcv, trm] = await Promise.all([this.fetchBcv(), this.fetchTrm()]);
    const recorded = await this.recordHistoryIfChanged(bcv, trm, trigger, null);
    const updateData = this.buildSettingUpdate(bcv, trm);
    const targetEur = updateData.exchangeRateEur as number;

    const settingsList = await this.prisma.setting.findMany({
      select: {
        id: true,
        businessId: true,
        exchangeRate: true,
        exchangeRateEur: true,
        bcvUpdateDate: true,
        exchangeRateDashboard: true,
        exchangeRateDashboardEur: true,
        bcvUpdateDateDashboard: true,
        exchangeRateCop: true,
        copUpdateDate: true,
      },
    });

    let updatedCount = 0;
    for (const s of settingsList) {
      const needsBcvUpdate =
        !sameNum(s.exchangeRate, bcv.rateUsd) ||
        !sameNum(s.exchangeRateEur, targetEur) ||
        s.bcvUpdateDate !== bcv.updateDate ||
        !sameNum(s.exchangeRateDashboard, bcv.rateUsd) ||
        !sameNum(s.exchangeRateDashboardEur, targetEur) ||
        s.bcvUpdateDateDashboard !== bcv.updateDate;

      const needsTrmUpdate =
        !!trm && (!sameNum(s.exchangeRateCop, trm.rate, 0.01) || s.copUpdateDate !== trm.date);

      if (!needsBcvUpdate && !needsTrmUpdate) continue;

      await this.prisma.setting.update({
        where: { id: s.id },
        data: updateData,
      });
      if (s.businessId) await this.settingsService.invalidateSettingsCache(s.businessId);
      updatedCount++;
    }

    if (recorded || updatedCount > 0) {
      this.logger.log(
        `Sincronización automática BCV completada: ${updatedCount} negocios actualizados (USD=${bcv.rateUsd}, ${bcv.updateDate})`,
      );
    }
    return { ...bcv, updatedCount, recorded };
  }

  async syncRate(businessId: string, target: 'pos' | 'dashboard' = 'pos') {
    try {
      this.logger.log(`Iniciando sincronización manual de tasa BCV para negocio ${businessId} (origen: ${target})`);

      const [bcv, trm] = await Promise.all([this.fetchBcv(), this.fetchTrm()]);
      await this.recordHistoryIfChanged(bcv, trm, 'MANUAL', businessId);
      const updateData = this.buildSettingUpdate(bcv, trm);

      return await this.settingsService.updateSettings(updateData, businessId);
    } catch (error: any) {
      this.logger.error(`Error sincronizando tasa BCV: ${error.message}`);
      throw error;
    }
  }

  async getHistory(businessId: string, limit = 100) {
    const take = Math.min(200, Math.max(1, Number(limit) || 100));
    const current = await this.settingsService.getSettings(businessId);
    let history: any[] = [];
    try {
      history = await this.prisma.exchangeRateHistory.findMany({
        orderBy: { detectedAt: 'desc' },
        take,
      });
    } catch (err: any) {
      this.logger.warn(`No se pudo consultar histórico de tasa: ${err?.message || err}`);
    }

    return {
      autoSyncIntervalMinutes: 10,
      current: current
        ? {
            rateUsd: Number(current.exchangeRate || 0),
            rateEur: Number(current.exchangeRateEur || 0),
            bcvDate: current.bcvUpdateDate || null,
            rateDashboardUsd: Number(current.exchangeRateDashboard || current.exchangeRate || 0),
            rateDashboardEur: Number(current.exchangeRateDashboardEur || current.exchangeRateEur || 0),
            bcvDateDashboard: current.bcvUpdateDateDashboard || current.bcvUpdateDate || null,
            rateCop: Number(current.copRateManual || current.exchangeRateCop || 0),
            copDate: current.copUpdateDate || null,
          }
        : null,
      history,
    };
  }

  private fetchHttpsText(url: string, redirectsLeft = 3): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.get(
        url,
        {
          ca: BCV_CA,
          timeout: 15000,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'es-VE,es;q=0.9',
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
            res.resume();
            const nextUrl = new URL(res.headers.location, url).toString();
            this.fetchHttpsText(nextUrl, redirectsLeft - 1).then(resolve, reject);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new Error(`HTTP ${status}`));
            return;
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        },
      );
      req.on('timeout', () => req.destroy(new Error('Timeout conectando con BCV')));
      req.on('error', reject);
    });
  }

  async fetchBcv(): Promise<BcvFetchResult> {
    let rateUsd: number | null = null;
    let rateEur: number | null = null;
    let updateDate: string | null = null;
    let source: 'BCV' | 'DOLARAPI' = 'BCV';

    // 1. Scraping oficial de bcv.org.ve usando la cadena TLS completa (Sectigo OV R36)
    try {
      const html = await this.fetchHttpsText('https://www.bcv.org.ve/');
      const usdRegex = /id="dolar"[\s\S]*?<strong[^>]*?>\s*([\d.,]+)\s*<\/strong>/i;
      const eurRegex = /id="euro"[\s\S]*?<strong[^>]*?>\s*([\d.,]+)\s*<\/strong>/i;
      const dateRegex = /id="fecha"[\s\S]*?<span[^>]*?>\s*([^<]+)\s*<\/span>/i;
      const alternateDateRegex = /Fecha Valor:\s*<span[^>]*?>\s*([^<]+)\s*<\/span>/i;

      const matchUsd = html.match(usdRegex);
      const matchEur = html.match(eurRegex);
      const matchDate = html.match(dateRegex) || html.match(alternateDateRegex);

      if (matchUsd) {
        const parsedUsd = parseFloat(matchUsd[1].trim().replace(/\./g, '').replace(',', '.'));
        if (Number.isFinite(parsedUsd) && parsedUsd > 1) {
          rateUsd = parsedUsd;
          const parsedEur = matchEur ? parseFloat(matchEur[1].trim().replace(/\./g, '').replace(',', '.')) : null;
          rateEur = parsedEur && Number.isFinite(parsedEur) && parsedEur > 1 ? parsedEur : null;
          updateDate = matchDate ? matchDate[1].trim().replace(/\s+/g, ' ') : formatSpanishDate(new Date());
          source = 'BCV';
        }
      }
    } catch (scrapError: any) {
      this.logger.warn(`Scraping BCV falló: ${scrapError.message}`);
    }

    // 2. Fallback a dolarapi.com solo si bcv.org.ve no responde
    if (!rateUsd) {
      try {
        const usdRes = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', { signal: AbortSignal.timeout(8000) });
        if (usdRes.ok) {
          const bcvUsd = await usdRes.json();
          const parsedUsd = Number(bcvUsd?.promedio);
          if (Number.isFinite(parsedUsd) && parsedUsd > 1) {
            rateUsd = parsedUsd;
            const parsedDate = bcvUsd?.fechaActualizacion ? new Date(bcvUsd.fechaActualizacion) : null;
            updateDate =
              parsedDate && !Number.isNaN(parsedDate.getTime())
                ? formatSpanishDate(parsedDate)
                : formatSpanishDate(new Date());
            source = 'DOLARAPI';
          }
        }
        const eurRes = await fetch('https://ve.dolarapi.com/v1/euros/oficial', { signal: AbortSignal.timeout(8000) });
        if (eurRes.ok) {
          const bcvEur = await eurRes.json();
          const parsedEur = Number(bcvEur?.promedio);
          if (Number.isFinite(parsedEur) && parsedEur > 1) {
            rateEur = parsedEur;
          }
        }
      } catch (e: any) {
        this.logger.warn(`Error en fallback API: ${e.message}`);
      }
    }

    if (!rateUsd || !updateDate) {
      throw new Error('No se pudo obtener la tasa de cambio de ninguna fuente');
    }

    return { rateUsd, rateEur, updateDate, source };
  }

  /**
   * TRM certified by the Superintendencia Financiera de Colombia (datos.gov.co open data),
   * with dolarapi.com as a fallback. Pesos per dollar.
   */
  async fetchTrm(): Promise<{ rate: number; date: string } | null> {
    try {
      const res = await fetch('https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1', {
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const [row] = (await res.json()) as { valor: string; vigenciadesde: string }[];
        const rate = Number(row?.valor);
        if (rate > 0) return { rate, date: String(row.vigenciadesde).slice(0, 10) };
      }
    } catch (e: any) {
      this.logger.warn(`TRM datos.gov.co falló: ${e.message}`);
    }
    try {
      const res = await fetch('https://co.dolarapi.com/v1/trm', { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = (await res.json()) as { valor: number; fechaActualizacion: string };
        if (Number(data?.valor) > 0) return { rate: Number(data.valor), date: String(data.fechaActualizacion).slice(0, 10) };
      }
    } catch (e: any) {
      this.logger.warn(`TRM dolarapi falló: ${e.message}`);
    }
    return null;
  }

  /** The business's own peso rate (Cúcuta border); null goes back to the TRM. */
  async setCopRate(businessId: string, manual: number | null) {
    if (manual !== null && !(manual >= 100 && manual <= 100000)) {
      throw new BadRequestException('La tasa del peso debe estar entre 100 y 100.000 pesos por dólar');
    }
    const update: any = { copRateManual: manual };
    if (manual === null) {
      const trm = await this.fetchTrm();
      if (trm) {
        update.exchangeRateCop = trm.rate;
        update.copUpdateDate = trm.date;
      }
    }
    return this.settingsService.updateSettings(update, businessId);
  }
}
