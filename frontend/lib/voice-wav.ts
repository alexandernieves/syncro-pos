"use client";

/**
 * Encodes Float32 PCM chunks from AudioContext into a clean 16 kHz mono 16-bit WAV Data URI.
 * Works natively with both Sherpa-ONNX speaker embeddings ($0 server check) and Gemini Audio API.
 */
export function encodePcmChunksToWavBase64(chunks: Float32Array[], sourceSampleRate: number): string {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  if (!totalLen) return "";

  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  const targetRate = 16000;
  let pcm16k: Float32Array = merged;
  if (sourceSampleRate !== targetRate) {
    const outLen = Math.max(1, Math.round((merged.length * targetRate) / sourceSampleRate));
    const resampled = new Float32Array(outLen);
    const ratio = (merged.length - 1) / Math.max(1, outLen - 1);
    for (let i = 0; i < outLen; i++) {
      const idx = i * ratio;
      const i0 = Math.floor(idx);
      const i1 = Math.min(merged.length - 1, i0 + 1);
      const frac = idx - i0;
      resampled[i] = merged[i0] * (1 - frac) + merged[i1] * frac;
    }
    pcm16k = resampled;
  }

  const dataByteLength = pcm16k.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataByteLength, true);

  // Soft-voice adaptive preamp so quiet spoken instructions reach biometrics and STT clearly
  let peak = 0;
  for (let i = 0; i < pcm16k.length; i++) {
    const a = Math.abs(pcm16k[i]);
    if (a > peak) peak = a;
  }
  const gain = peak > 0.003 && peak < 0.65 ? Math.min(8, 0.72 / peak) : 1;

  let offset = 44;
  for (let i = 0; i < pcm16k.length; i++) {
    const boosted = gain > 1 ? Math.tanh(pcm16k[i] * gain) : pcm16k[i];
    const s = Math.max(-1, Math.min(1, boosted));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Captures a single 16 kHz mono WAV clip with voice-band filtering + adaptive room noise gate.
 */
export async function recordVoiceWavSample(options?: {
  maxMs?: number;
  silenceStopMs?: number;
  onLevel?: (pct: number, active: boolean) => void;
  signal?: AbortSignal;
}): Promise<{ wavBase64: string; durationMs: number; hasSpeech: boolean }> {
  const maxMs = options?.maxMs ?? 5500;
  const silenceStopMs = options?.silenceStopMs ?? 1100;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new AudioCtx();
  if (ctx.state === "suspended") await ctx.resume();

  const src = ctx.createMediaStreamSource(stream);
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 180;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 3800;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -28;
  comp.knee.value = 18;
  comp.ratio.value = 4;

  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const zeroGain = ctx.createGain();
  zeroGain.gain.value = 0;

  src.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(comp);
  comp.connect(proc);
  proc.connect(zeroGain);
  zeroGain.connect(ctx.destination);

  const chunks: Float32Array[] = [];
  const startedAt = Date.now();
  const calSamples: number[] = [];
  let calibrated = false;
  let threshold = 0.036;
  let activeFrames = 0;
  let hasSpoken = false;
  let lastSpeechAt = startedAt;
  let done = false;

  return new Promise((resolve, reject) => {
    const finish = (cancelled: boolean) => {
      if (done) return;
      done = true;
      try {
        proc.onaudioprocess = null;
        proc.disconnect();
        comp.disconnect();
        lowpass.disconnect();
        highpass.disconnect();
        src.disconnect();
        zeroGain.disconnect();
      } catch {
        /* ignore */
      }
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
      options?.onLevel?.(0, false);

      if (cancelled) {
        reject(new DOMException("Grabación cancelada", "AbortError"));
        return;
      }

      const wavBase64 = encodePcmChunksToWavBase64(chunks, ctx.sampleRate);
      resolve({
        wavBase64,
        durationMs: Date.now() - startedAt,
        hasSpeech: hasSpoken,
      });
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        finish(true);
        return;
      }
      options.signal.addEventListener("abort", () => finish(true), { once: true });
    }

    proc.onaudioprocess = (ev) => {
      if (done) return;
      const input = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));

      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / Math.max(1, input.length));
      const now = Date.now();

      if (!calibrated) {
        calSamples.push(rms);
        if (now - startedAt >= 350) {
          calibrated = true;
          const avgNoise = calSamples.reduce((a, b) => a + b, 0) / Math.max(1, calSamples.length);
          threshold = Math.min(0.16, Math.max(0.032, avgNoise * 1.9 + 0.012));
        }
        options?.onLevel?.(Math.min(40, Math.round(rms * 350)), false);
        return;
      }

      const pct = Math.min(100, Math.round((rms / threshold) * 55));
      const active = rms > threshold;
      options?.onLevel?.(pct, active);

      if (active) {
        activeFrames += 1;
        if (activeFrames >= 2) {
          hasSpoken = true;
          lastSpeechAt = now;
        }
      } else {
        activeFrames = 0;
      }

      if ((hasSpoken && now - lastSpeechAt >= silenceStopMs) || now - startedAt >= maxMs) {
        finish(false);
      }
    };
  });
}
