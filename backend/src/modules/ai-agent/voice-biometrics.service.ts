import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';

const SPEAKER_MODEL_URL =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_CAM%2B%2B_LM.onnx';

export type VoiceSensitivity = 'strict' | 'balanced' | 'flexible';

const THRESHOLDS: Record<VoiceSensitivity, number> = {
  strict: 0.62,
  balanced: 0.54,
  flexible: 0.46,
};

function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (!norm || !Number.isFinite(norm)) return vec.slice();
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

function averageNormalized(vectors: number[][]): number[] {
  if (!vectors.length) return [];
  const dim = vectors[0].length;
  const sum = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dim; i++) sum[i] += vec[i] || 0;
  }
  return l2Normalize(sum);
}

function encodeMono16kToWavBase64(pcm16k: Float32Array): string {
  const dataByteLength = pcm16k.length * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);
  for (let i = 0; i < pcm16k.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm16k[i]));
    buffer.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), 44 + i * 2);
  }
  return `data:audio/wav;base64,${buffer.toString('base64')}`;
}

/**
 * Decodes a base64 or Buffer RIFF/WAVE file into 16kHz mono Float32Array samples.
 */
export function parseWavToMono16k(input: string | Buffer): { samples: Float32Array; sampleRate: number; durationSec: number; rms: number } {
  const buf = typeof input === 'string'
    ? Buffer.from(input.includes(',') ? input.split(',').pop() || '' : input, 'base64')
    : input;

  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new BadRequestException('El audio debe enviarse en formato WAV válido (16kHz).');
  }

  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(bodyStart);
      channels = Math.max(1, buf.readUInt16LE(bodyStart + 2));
      sampleRate = Math.max(8000, buf.readUInt32LE(bodyStart + 4));
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      dataStart = bodyStart;
      dataSize = Math.min(chunkSize, Math.max(0, buf.length - bodyStart));
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || dataSize <= 0) {
    throw new BadRequestException('Archivo WAV sin datos de audio.');
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const totalFrames = Math.floor(dataSize / (bytesPerSample * channels));
  if (totalFrames <= 0) {
    throw new BadRequestException('El audio está vacío.');
  }

  const mono = new Float32Array(totalFrames);
  for (let frame = 0; frame < totalFrames; frame++) {
    let acc = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataStart + (frame * channels + ch) * bytesPerSample;
      let val = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        val = buf.readFloatLE(pos);
      } else if (bitsPerSample === 16) {
        val = buf.readInt16LE(pos) / 32768;
      } else if (bitsPerSample === 32) {
        val = buf.readInt32LE(pos) / 2147483648;
      } else if (bitsPerSample === 8) {
        val = (buf.readUInt8(pos) - 128) / 128;
      }
      acc += val;
    }
    mono[frame] = Math.max(-1, Math.min(1, acc / channels));
  }

  let samples16k: Float32Array = mono;
  if (sampleRate !== 16000) {
    const outLen = Math.max(1, Math.round((mono.length * 16000) / sampleRate));
    const resampled = new Float32Array(outLen);
    const ratio = (mono.length - 1) / Math.max(1, outLen - 1);
    for (let i = 0; i < outLen; i++) {
      const idx = i * ratio;
      const i0 = Math.floor(idx);
      const i1 = Math.min(mono.length - 1, i0 + 1);
      const frac = idx - i0;
      resampled[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
    }
    samples16k = resampled;
  }

  let sumSq = 0;
  for (let i = 0; i < samples16k.length; i++) sumSq += samples16k[i] * samples16k[i];
  const rms = Math.sqrt(sumSq / Math.max(1, samples16k.length));
  const durationSec = samples16k.length / 16000;

  return { samples: samples16k, sampleRate: 16000, durationSec, rms };
}

@Injectable()
export class VoiceBiometricsService {
  private readonly logger = new Logger('VoiceBiometrics');
  private extractor: any = null;
  private initPromise: Promise<any> | null = null;
  private inferQueue: Promise<any> = Promise.resolve();
  private readonly profilesCache = new Map<string, { at: number; profiles: { id: string; label: string; centroid: any; samples: any }[] }>();

  constructor(private readonly prisma: PrismaService) {}

  private modelPath(): string {
    return path.join(process.cwd(), 'models', 'speaker-embedding.onnx');
  }

  private async ensureModelFile(): Promise<string> {
    const target = this.modelPath();
    if (fs.existsSync(target) && fs.statSync(target).size > 5_000_000) {
      return target;
    }
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    this.logger.log(`Downloading WeSpeaker CAM++ ONNX model to ${target}...`);
    const res = await fetch(SPEAKER_MODEL_URL, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) {
      throw new Error(`No se pudo descargar el modelo biométrico de voz (HTTP ${res.status})`);
    }
    const arrayBuf = await res.arrayBuffer();
    const tmp = `${target}.tmp`;
    await fs.promises.writeFile(tmp, Buffer.from(arrayBuf));
    await fs.promises.rename(tmp, target);
    this.logger.log('Speaker embedding ONNX model ready.');
    return target;
  }

  private async getExtractor() {
    if (this.extractor) return this.extractor;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const model = await this.ensureModelFile();
        // Lazy require so backend still boots cleanly if native lib isn't needed immediately
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const sherpa = require('sherpa-onnx-node');
        this.extractor = new sherpa.SpeakerEmbeddingExtractor({
          model,
          numThreads: 2,
          debug: 0,
          provider: 'cpu',
        });
        this.logger.log(`Voice biometrics initialized (dim=${this.extractor.dim})`);
        return this.extractor;
      })().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.inferQueue.then(fn, fn);
    this.inferQueue = next.catch(() => undefined);
    return next;
  }

  async extractEmbeddingFromWav(audioInput: string | Buffer): Promise<{ embedding: number[]; durationSec: number; rms: number }> {
    const { samples, sampleRate, durationSec, rms } = parseWavToMono16k(audioInput);
    if (durationSec < 0.48) {
      throw new BadRequestException('Habla un poco más largo (al menos 0.5 segundos).');
    }
    if (rms < 0.002) {
      throw new BadRequestException('Audio demasiado bajo o sin voz detectable.');
    }

    // Lift quiet authorized speech smoothly toward -3.5 dBFS before WeSpeaker embedding
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    let normalized = samples;
    if (peak > 0.003 && peak < 0.58) {
      const gain = Math.min(8, 0.65 / peak);
      normalized = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        normalized[i] = Math.tanh(samples[i] * gain);
      }
    }

    return this.runSerialized(async () => {
      const extractor = await this.getExtractor();
      const stream = extractor.createStream();
      stream.acceptWaveform({ sampleRate, samples: normalized });
      stream.inputFinished();
      if (!extractor.isReady(stream)) {
        throw new BadRequestException('El fragmento de voz es muy corto para extraer huella biométrica.');
      }
      const raw = extractor.compute(stream) as Float32Array;
      const embedding = l2Normalize(Array.from(raw));
      return { embedding, durationSec, rms };
    });
  }

  async hasActiveProfile(businessId?: string): Promise<boolean> {
    if (!businessId) return false;
    const count = await this.prisma.voiceProfile.count({
      where: { businessId, enabled: true },
    });
    return count > 0;
  }

  async listProfiles(businessId: string) {
    return this.prisma.voiceProfile.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        businessId: true,
        userId: true,
        label: true,
        sampleCount: true,
        enabled: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async enrollProfile(params: {
    businessId: string;
    userId?: string;
    label: string;
    clips: string[];
  }) {
    const cleanLabel = String(params.label || '').trim().slice(0, 40) || 'Voz autorizada';
    if (!Array.isArray(params.clips) || params.clips.length < 2) {
      throw new BadRequestException('Graba al menos 2 muestras de voz para crear la huella biométrica.');
    }

    const embeddings: number[][] = [];
    for (const clip of params.clips.slice(0, 5)) {
      const { embedding } = await this.extractEmbeddingFromWav(clip);
      embeddings.push(embedding);
    }

    // Ensure the recorded clips actually come from the same voice in consistent conditions
    let minPair = 1;
    for (let i = 0; i < embeddings.length; i++) {
      for (let j = i + 1; j < embeddings.length; j++) {
        minPair = Math.min(minPair, cosineSimilarity(embeddings[i], embeddings[j]));
      }
    }
    if (minPair < 0.36) {
      throw new BadRequestException(
        'Las muestras de voz son muy distintas entre sí. Grábalas seguidas cerca del micrófono.',
      );
    }

    const centroid = averageNormalized(embeddings);
    const created = await this.prisma.voiceProfile.create({
      data: {
        businessId: params.businessId,
        userId: params.userId || null,
        label: cleanLabel,
        samples: embeddings as any,
        centroid: centroid as any,
        sampleCount: embeddings.length,
        enabled: true,
      },
      select: {
        id: true,
        label: true,
        sampleCount: true,
        enabled: true,
        createdAt: true,
      },
    });

    this.profilesCache.delete(params.businessId);
    return {
      profile: created,
      consistency: Number(minPair.toFixed(3)),
    };
  }

  async toggleProfile(businessId: string, id: string, enabled: boolean) {
    const updated = await this.prisma.voiceProfile.updateMany({
      where: { id, businessId },
      data: { enabled: !!enabled },
    });
    if (!updated.count) throw new BadRequestException('Perfil de voz no encontrado.');
    this.profilesCache.delete(businessId);
    return { ok: true, enabled: !!enabled };
  }

  async deleteProfile(businessId: string, id: string) {
    await this.prisma.voiceProfile.deleteMany({ where: { id, businessId } });
    this.profilesCache.delete(businessId);
    return { ok: true };
  }

  private async getActiveProfiles(businessId: string) {
    const cached = this.profilesCache.get(businessId);
    if (cached && Date.now() - cached.at < 30_000) {
      return cached.profiles;
    }
    const profiles = await this.prisma.voiceProfile.findMany({
      where: { businessId, enabled: true },
      select: { id: true, label: true, centroid: true, samples: true },
    });
    this.profilesCache.set(businessId, { at: Date.now(), profiles });
    return profiles;
  }

  private normalizeSamplesForSpeaker(samples: Float32Array): Float32Array {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    if (peak > 0.003 && peak < 0.58) {
      const gain = Math.min(8, 0.65 / peak);
      const out = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        out[i] = Math.tanh(samples[i] * gain);
      }
      return out;
    }
    return samples;
  }

  private scoreEmbedding(
    embedding: number[],
    profiles: { id: string; label: string; centroid: any; samples: any }[],
  ): { score: number; profile: { id: string; label: string } | null } {
    let bestScore = -1;
    let bestProfile: { id: string; label: string } | null = null;
    for (const p of profiles) {
      const centroid = Array.isArray(p.centroid) ? (p.centroid as number[]) : [];
      const samples = Array.isArray(p.samples) ? (p.samples as number[][]) : [];
      const centroidCos = centroid.length ? cosineSimilarity(embedding, centroid) : 0;
      let maxSampleCos = centroidCos;
      for (const s of samples) {
        if (Array.isArray(s) && s.length) {
          maxSampleCos = Math.max(maxSampleCos, cosineSimilarity(embedding, s));
        }
      }
      const score = Math.max(0.7 * centroidCos + 0.3 * maxSampleCos, 0.92 * maxSampleCos);
      if (score > bestScore) {
        bestScore = score;
        bestProfile = { id: p.id, label: p.label };
      }
    }
    return { score: bestScore, profile: bestProfile };
  }

  async verifyAudio(
    businessId: string,
    audioBase64: string,
    sensitivity: VoiceSensitivity = 'balanced',
    options?: { quick?: boolean },
  ): Promise<{
    matched: boolean;
    score: number;
    threshold: number;
    enrolledCount: number;
    profileId?: string;
    label?: string;
    reason?: string;
    isolatedAudioBase64?: string;
  }> {
    const threshold = THRESHOLDS[sensitivity] ?? THRESHOLDS.balanced;
    const profiles = await this.getActiveProfiles(businessId);

    if (!profiles.length) {
      return { matched: false, score: 0, threshold, enrolledCount: 0, reason: 'no_profiles' };
    }

    const { samples, sampleRate, durationSec, rms } = parseWavToMono16k(audioBase64);
    if (durationSec < 0.48) {
      throw new BadRequestException('Habla un poco más largo (al menos 0.5 segundos).');
    }
    if (rms < 0.002) {
      throw new BadRequestException('Audio demasiado bajo o sin voz detectable.');
    }

    return this.runSerialized(async () => {
      const extractor = await this.getExtractor();
      const embedSlice = (slice: Float32Array): number[] | null => {
        const norm = this.normalizeSamplesForSpeaker(slice);
        const stream = extractor.createStream();
        stream.acceptWaveform({ sampleRate, samples: norm });
        stream.inputFinished();
        if (!extractor.isReady(stream)) return null;
        return l2Normalize(Array.from(extractor.compute(stream) as Float32Array));
      };

      const fullEmb = embedSlice(samples);
      if (!fullEmb) {
        throw new BadRequestException('El fragmento de voz es muy corto para extraer huella biométrica.');
      }
      const fullRes = this.scoreEmbedding(fullEmb, profiles);
      let bestScore = fullRes.score;
      let bestProfile = fullRes.profile;
      let isolatedAudioBase64: string | undefined;

      // Sliding-window isolation: max 5 evenly spaced 1.4s windows (<120ms) so multi-speaker room noise never stalls ONNX.
      if (!options?.quick && durationSec > 1.75 && fullRes.score < threshold + 0.14) {
        const winLen = Math.round(1.4 * 16000);
        const usable = Math.max(1, samples.length - winLen);
        const stepLen = Math.max(Math.round(0.65 * 16000), Math.ceil(usable / 4));
        const matchedRanges: Array<[number, number]> = [];
        for (let start = 0, wCount = 0; wCount < 5 && start + Math.round(0.8 * 16000) <= samples.length; start += stepLen, wCount++) {
          const end = Math.min(samples.length, start + winLen);
          const slice = samples.subarray(start, end);
          let sq = 0;
          for (let i = 0; i < slice.length; i++) sq += slice[i] * slice[i];
          if (Math.sqrt(sq / Math.max(1, slice.length)) < 0.004) continue;
          const wEmb = embedSlice(slice);
          if (!wEmb) continue;
          const wRes = this.scoreEmbedding(wEmb, profiles);
          if (wRes.score > bestScore) {
            bestScore = wRes.score;
            bestProfile = wRes.profile;
          }
          if (wRes.score >= threshold) {
            matchedRanges.push([start, end]);
          }
        }

        if (matchedRanges.length > 0 && fullRes.score < threshold) {
          // Merge overlapping matched windows into one clean authorized clip
          const merged: Array<[number, number]> = [matchedRanges[0]];
          for (let i = 1; i < matchedRanges.length; i++) {
            const prev = merged[merged.length - 1];
            const cur = matchedRanges[i];
            if (cur[0] <= prev[1] + 2400) {
              prev[1] = Math.max(prev[1], cur[1]);
            } else {
              merged.push([cur[0], cur[1]]);
            }
          }
          const totalLen = merged.reduce((acc, [a, b]) => acc + (b - a), 0);
          if (totalLen >= Math.round(0.45 * 16000) && totalLen < samples.length * 0.92) {
            const isolated = new Float32Array(totalLen);
            let pos = 0;
            for (const [a, b] of merged) {
              isolated.set(samples.subarray(a, b), pos);
              pos += b - a;
            }
            isolatedAudioBase64 = encodeMono16kToWavBase64(isolated);
          }
        }
      }

      const rounded = Number(Math.max(0, bestScore).toFixed(3));
      return {
        matched: bestScore >= threshold,
        score: rounded,
        threshold,
        enrolledCount: profiles.length,
        profileId: bestProfile?.id,
        label: bestProfile?.label,
        isolatedAudioBase64,
      };
    });
  }
}
