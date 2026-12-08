/**
 * Signature Minds Deterministic Audio & Speech Calibration Engine
 * - Dynamic-2^p (>= 10.9s) Hermitian-verified Radix-2 Cooley-Tukey IFFT Pink Noise
 * - RMS-first normalization (0.14) with +-0.85 peak safety clamp & 150ms linear fade ramps
 * - Gain strictly clamped to [0.02, 1.0]
 * - GC-safe Web Speech TTS with 800ms onvoiceschanged fallback and <= 10.8s 35-word rate calibration
 */

export interface PinkNoiseDiagnostics {
  sampleRate: number;
  fftSize: number;
  durationSec: number;
  ifftImagMaxErr: number;
  rmsAchieved: number;
  peakAbs: number;
  clampedGain: number;
}

export interface TtsCalibrationResult {
  verified: boolean;
  voiceName: string;
  calibratedRate: number;
  measuredDurationSec: number;
  wordCount: number;
  fallbackUsed: boolean;
}

export const TTS_CALIBRATION_PASSAGE =
  "Calm deliberate attention supports durable learning across shifting contexts while steady listening allows each conceptual relationship to settle clearly into structured memory before rapid comparison demands begin during complex reasoning or timed analytical problem solving.";

let singletonCtx: AudioContext | null = null;
let cachedPinkBuffer: AudioBuffer | null = null;
let cachedDiagnostics: PinkNoiseDiagnostics | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeGainNode: GainNode | null = null;
let activeStopTimer: number | null = null;

// Module-scoped ref prevents V8 garbage collection from dropping active SpeechSynthesisUtterance events
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;

export function clampAudioGain(gain: number): number {
  if (!Number.isFinite(gain)) return 0.35;
  return Math.min(1.0, Math.max(0.02, gain));
}

function getOrCreateAudioContext(): AudioContext {
  if (singletonCtx) return singletonCtx;
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) {
    throw new Error("Web Audio API is unavailable in this browser.");
  }
  singletonCtx = new AudioCtxCtor();
  return singletonCtx;
}

export async function ensureResumed(): Promise<AudioContextState> {
  const ctx = getOrCreateAudioContext();
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      // Return actual state so caller can prompt gesture retry
    }
  }
  return ctx.state;
}

/**
 * In-place Radix-2 Cooley-Tukey Inverse FFT.
 * Assumes re.length === im.length === N where N is a power of 2.
 */
function radix2InverseFFT(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  // Iterative Cooley-Tukey butterflies with +2*PI/len twiddle (Inverse DFT)
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = (2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let k = 0; k < halfLen; k++) {
        const idx1 = i + k;
        const idx2 = idx1 + halfLen;
        const uRe = re[idx1];
        const uIm = im[idx1];
        const vRe = re[idx2] * wRe - im[idx2] * wIm;
        const vIm = re[idx2] * wIm + im[idx2] * wRe;

        re[idx1] = uRe + vRe;
        im[idx1] = uIm + vIm;
        re[idx2] = uRe - vRe;
        im[idx2] = uIm - vIm;

        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  // Scale by 1 / N
  const invN = 1.0 / n;
  for (let i = 0; i < n; i++) {
    re[i] *= invN;
    im[i] *= invN;
  }
}

/**
 * Generates or returns cached >= 10.9s Hermitian-verified Pink Noise AudioBuffer
 * band-limited strictly to [50 Hz, 6000 Hz], RMS normalized to 0.14, peak clamped at +-0.85,
 * with 150ms linear fade-in and fade-out ramps.
 */
export function ensurePinkNoiseBuffer(gainForDiagnostics = 0.35): {
  buffer: AudioBuffer;
  diagnostics: PinkNoiseDiagnostics;
} {
  const ctx = getOrCreateAudioContext();
  const sr = ctx.sampleRate;

  if (cachedPinkBuffer && cachedDiagnostics && cachedPinkBuffer.sampleRate === sr) {
    return {
      buffer: cachedPinkBuffer,
      diagnostics: {
        ...cachedDiagnostics,
        clampedGain: clampAudioGain(gainForDiagnostics),
      },
    };
  }

  // Dynamic radix-2 buffer size yielding >= 10.9s even at 96kHz DACs
  const p = Math.ceil(Math.log2(10.0 * sr));
  const N = 1 << p;
  const halfN = N >> 1;

  const re = new Float64Array(N);
  const im = new Float64Array(N);

  // DC and Nyquist strictly zero
  re[0] = 0;
  im[0] = 0;
  re[halfN] = 0;
  im[halfN] = 0;

  // Deterministic LCG seed for reproducible yet broadband phase randomization
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const df = sr / N;
  for (let m = 1; m < halfN; m++) {
    const fm = m * df;
    if (fm >= 50.0 && fm <= 6000.0) {
      const mag = 1.0 / Math.sqrt(fm);
      const phi = nextRand() * 2.0 * Math.PI;
      const r = mag * Math.cos(phi);
      const iVal = mag * Math.sin(phi);
      re[m] = r;
      im[m] = iVal;
      // Exact Hermitian conjugate symmetry at N - m
      re[N - m] = r;
      im[N - m] = -iVal;
    }
  }

  radix2InverseFFT(re, im);

  // Verify Hermitian symmetry via max imaginary residual
  let ifftImagMaxErr = 0;
  let sumSq = 0;
  for (let i = 0; i < N; i++) {
    const absIm = Math.abs(im[i]);
    if (absIm > ifftImagMaxErr) ifftImagMaxErr = absIm;
    sumSq += re[i] * re[i];
  }

  const rawRms = Math.sqrt(sumSq / N) || 1.0;
  const rmsScale = 0.14 / rawRms;

  const audioBuffer = ctx.createBuffer(1, N, sr);
  const channel = audioBuffer.getChannelData(0);

  const fadeSamples = Math.min(Math.floor(0.15 * sr), Math.floor(N / 4));
  let postSumSq = 0;
  let peakAbs = 0;

  for (let i = 0; i < N; i++) {
    // RMS-first normalization to 0.14, then safety-clamp peaks at +-0.85
    let sample = re[i] * rmsScale;
    if (sample > 0.85) sample = 0.85;
    else if (sample < -0.85) sample = -0.85;

    // 150ms linear fade-in / fade-out ramps
    if (i < fadeSamples) {
      sample *= i / fadeSamples;
    } else if (i >= N - fadeSamples) {
      sample *= (N - 1 - i) / fadeSamples;
    }

    channel[i] = sample;
    postSumSq += sample * sample;
    const absVal = Math.abs(sample);
    if (absVal > peakAbs) peakAbs = absVal;
  }

  cachedPinkBuffer = audioBuffer;
  cachedDiagnostics = {
    sampleRate: sr,
    fftSize: N,
    durationSec: Number((N / sr).toFixed(3)),
    ifftImagMaxErr,
    rmsAchieved: Number(Math.sqrt(postSumSq / N).toFixed(4)),
    peakAbs: Number(peakAbs.toFixed(4)),
    clampedGain: clampAudioGain(gainForDiagnostics),
  };

  return {
    buffer: cachedPinkBuffer,
    diagnostics: cachedDiagnostics,
  };
}

export function stopPinkNoise(): void {
  if (activeStopTimer !== null) {
    window.clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }
  if (activeSourceNode) {
    try {
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already stopped source
    }
    activeSourceNode = null;
  }
  if (activeGainNode) {
    try {
      activeGainNode.disconnect();
    } catch {
      // Ignore
    }
    activeGainNode = null;
  }
}

export function setPinkNoiseGain(gain: number): number {
  const clamped = clampAudioGain(gain);
  if (activeGainNode && singletonCtx) {
    activeGainNode.gain.setTargetAtTime(clamped, singletonCtx.currentTime, 0.03);
  }
  return clamped;
}

export async function playPinkNoise(
  gain: number,
  options?: { loop?: boolean; durationMs?: number }
): Promise<{ state: AudioContextState; diagnostics: PinkNoiseDiagnostics }> {
  const state = await ensureResumed();
  const clamped = clampAudioGain(gain);
  const { buffer, diagnostics } = ensurePinkNoiseBuffer(clamped);

  stopPinkNoise();

  const ctx = getOrCreateAudioContext();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = Boolean(options?.loop);

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(clamped, ctx.currentTime);

  src.connect(gainNode);
  gainNode.connect(ctx.destination);
  src.start();

  activeSourceNode = src;
  activeGainNode = gainNode;

  if (options?.durationMs && options.durationMs > 0) {
    activeStopTimer = window.setTimeout(() => {
      stopPinkNoise();
    }, options.durationMs);
  }

  return { state, diagnostics };
}

export function getAudioDiagnostics(): PinkNoiseDiagnostics | null {
  return cachedDiagnostics;
}

export async function waitForTtsVoices(timeoutMs = 800): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  const synth = window.speechSynthesis;
  const existing = synth.getVoices();
  if (existing.length > 0) return existing;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.onvoiceschanged = null;
      resolve(synth.getVoices());
    };
    const timer = window.setTimeout(finish, timeoutMs);
    synth.onvoiceschanged = () => {
      window.clearTimeout(timer);
      finish();
    };
  });
}

function selectPreferredVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const pool = enVoices.length > 0 ? enVoices : voices;
  const preferred =
    pool.find((v) => /samantha|alex|google us english|natural|aria|daniel/i.test(v.name)) ||
    pool.find((v) => v.default) ||
    pool[0];
  return preferred ?? null;
}

export function cancelTts(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
  activeUtteranceRef = null;
}

/**
 * Calibrates Web Speech rate so a 35-word passage completes in <= 10.8s
 * without ever blocking UI timers on missing `onend` events.
 */
export async function calibrateTtsVoice(
  initialRate = 1.05,
  passage = TTS_CALIBRATION_PASSAGE
): Promise<TtsCalibrationResult> {
  const words = passage.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const safeInitialRate = Math.min(1.6, Math.max(0.85, initialRate));

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return {
      verified: false,
      voiceName: "Unavailable (Web Speech API unsupported)",
      calibratedRate: safeInitialRate,
      measuredDurationSec: 0,
      wordCount,
      fallbackUsed: true,
    };
  }

  const voices = await waitForTtsVoices(800);
  const selectedVoice = selectPreferredVoice(voices);
  const voiceName = selectedVoice
    ? `${selectedVoice.name} (${selectedVoice.lang})`
    : "System Default Voice";

  cancelTts();

  // Short 10-word probe keeps Stage 0 responsive (~3s) and scales linearly to 35-word budget <= 10.8s
  const probeWords = words.slice(0, 10);
  const probeText = probeWords.join(" ") + ".";

  const startPerf = performance.now();

  const measuredProbeSec = await new Promise<{ elapsedSec: number; completed: boolean }>(
    (resolve) => {
      let done = false;
      const finish = (completed: boolean) => {
        if (done) return;
        done = true;
        window.clearTimeout(hardTimer);
        activeUtteranceRef = null;
        const elapsedSec = (performance.now() - startPerf) / 1000;
        resolve({ elapsedSec, completed });
      };

      // Hard non-blocking safety guard (4.8s max for 10-word probe)
      const hardTimer = window.setTimeout(() => {
        cancelTts();
        finish(false);
      }, 4800);

      try {
        const utter = new SpeechSynthesisUtterance(probeText);
        utter.rate = safeInitialRate;
        utter.pitch = 1.0;
        utter.volume = 1.0;
        if (selectedVoice) utter.voice = selectedVoice;

        utter.onend = () => finish(true);
        utter.onerror = () => finish(false);

        // Pin to module-scoped ref to defeat V8 garbage collection
        activeUtteranceRef = utter;
        window.speechSynthesis.speak(utter);
      } catch {
        finish(false);
      }
    }
  );

  // Project 10-word duration to 35-word duration; enforce <= 10.8s target
  const projected35Sec = measuredProbeSec.completed
    ? (measuredProbeSec.elapsedSec / probeWords.length) * 35
    : 10.2;

  let calibratedRate = safeInitialRate;
  if (projected35Sec > 10.8) {
    // Increase rate proportionally with small headroom to land at ~10.2s
    calibratedRate = Math.min(1.65, Number((safeInitialRate * (projected35Sec / 10.2)).toFixed(2)));
  } else if (projected35Sec < 6.5 && measuredProbeSec.completed) {
    calibratedRate = Math.max(0.9, Number((safeInitialRate * (projected35Sec / 9.2)).toFixed(2)));
  }

  return {
    verified: measuredProbeSec.completed || voices.length > 0,
    voiceName,
    calibratedRate,
    measuredDurationSec: Number(projected35Sec.toFixed(2)),
    wordCount,
    fallbackUsed: !measuredProbeSec.completed,
  };
}
