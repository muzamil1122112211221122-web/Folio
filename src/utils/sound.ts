const PAPER_SOUND_SRC = '/assets/aistudio/makigai_maimai-paper-245786_2720ad9a.mp3';

let paperAudio: HTMLAudioElement | null = null;
let dropletUrl: string | null = null;
let dropletPool: HTMLAudioElement[] = [];
let dropletPoolIdx = 0;

function getPaperAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!paperAudio) {
    paperAudio = new Audio(PAPER_SOUND_SRC);
    paperAudio.preload = 'auto';
    paperAudio.volume = 0.85;
  }
  return paperAudio;
}

/**
 * Generates an in-memory PCM WAV data URL for a natural, clean water-droplet ("plip") sound.
 */
function buildDropletWavUrl(): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  if (dropletUrl) return dropletUrl;

  const sampleRate = 44100;
  const durationSec = 0.092;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Natural Minnaert water-drop resonance: warm 370Hz -> 840Hz decelerating curve + soft wet surface kiss
  let phase = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = 370 + (840 - 370) * (1 - Math.exp(-t * 52));
    phase += (2 * Math.PI * freq) / sampleRate;

    const attack = Math.min(1, t / 0.0022);
    const decay = Math.exp(-Math.max(0, t - 0.003) * 44);
    const tailFade = t > durationSec - 0.01 ? Math.max(0, (durationSec - t) / 0.01) : 1;

    const surfaceKiss = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 240) * 0.16;
    const bubbleTone = Math.sin(phase) * attack * decay * 0.72;

    const sampleFloat = (bubbleTone + surfaceKiss) * tailFade;
    const clamped = Math.max(-1, Math.min(1, sampleFloat));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  dropletUrl = URL.createObjectURL(blob);
  return dropletUrl;
}

function getDropletPool(): HTMLAudioElement[] {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return [];
  if (dropletPool.length === 0) {
    const url = buildDropletWavUrl();
    if (!url) return [];
    for (let i = 0; i < 3; i++) {
      const el = new Audio(url);
      el.preload = 'auto';
      el.volume = 0.78;
      dropletPool.push(el);
    }
  }
  return dropletPool;
}

if (typeof window !== 'undefined') {
  getPaperAudio();
  getDropletPool();
}

/**
 * Plays the real paper page-turn audio clip when opening or navigating between articles.
 */
export function playPaperClick(enabled = true): void {
  if (!enabled) return;
  try {
    const audio = getPaperAudio();
    if (!audio) return;

    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        try {
          const fresh = new Audio(PAPER_SOUND_SRC);
          fresh.volume = 0.85;
          void fresh.play().catch(() => {});
        } catch {
          // Ignore autoplay/policy errors
        }
      });
    }
  } catch {
    // Ignore audio errors when blocked by autoplay policy
  }
}

/**
 * Plays a clean, natural water-droplet sound when sending a chat message.
 */
export function playMessageSendSound(enabled = true): void {
  if (!enabled) return;
  try {
    const pool = getDropletPool();
    if (pool.length === 0) return;

    const audio = pool[dropletPoolIdx % pool.length];
    dropletPoolIdx = (dropletPoolIdx + 1) % pool.length;
    audio.pause();
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        try {
          const url = buildDropletWavUrl();
          if (!url) return;
          const fresh = new Audio(url);
          fresh.volume = 0.78;
          void fresh.play().catch(() => {});
        } catch {
          // Ignore autoplay/policy errors
        }
      });
    }
  } catch {
    // Ignore audio errors when blocked by autoplay policy
  }
}

let ringbackWavUrl: string | null = null;
let ringtoneWavUrl: string | null = null;
let ringbackAudioEl: HTMLAudioElement | null = null;
let ringtoneAudioEl: HTMLAudioElement | null = null;

function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function addRoomReverbAndNormalize(samples: Float32Array, sampleRate: number, targetPeak = 0.78): void {
  const numSamples = samples.length;
  const wet = new Float32Array(numSamples);
  const taps = [
    { delayMs: 95, gain: 0.26 },
    { delayMs: 185, gain: 0.16 },
    { delayMs: 290, gain: 0.09 },
    { delayMs: 410, gain: 0.045 },
  ];

  for (let i = 0; i < numSamples; i++) {
    let acc = samples[i];
    for (const tap of taps) {
      const idx = i - Math.floor((tap.delayMs / 1000) * sampleRate);
      if (idx >= 0) {
        acc += samples[idx] * tap.gain;
      }
    }
    wet[i] = acc;
  }

  // Gentle single-pole warmth smoothing on the buffer + fade ends to eliminate loop clicks
  let prev = 0;
  let maxAbs = 0.0001;
  const fadeSamples = Math.floor(sampleRate * 0.015);
  for (let i = 0; i < numSamples; i++) {
    const smoothed = prev * 0.18 + wet[i] * 0.82;
    prev = smoothed;
    let fade = 1;
    if (i < fadeSamples) fade = i / fadeSamples;
    else if (i > numSamples - fadeSamples) fade = (numSamples - i) / fadeSamples;
    const val = smoothed * fade;
    samples[i] = val;
    const abs = Math.abs(val);
    if (abs > maxAbs) maxAbs = abs;
  }

  const scale = targetPeak / maxAbs;
  if (scale < 1 || maxAbs > 0.05) {
    for (let i = 0; i < numSamples; i++) {
      samples[i] *= scale;
    }
  }
}

function addWarmGlassNote(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  freq: number,
  durSec: number,
  amp: number,
  decayRate: number
): void {
  const numSamples = samples.length;
  const startIdx = Math.floor(startSec * sampleRate);
  const endIdx = Math.min(numSamples, Math.floor((startSec + durSec) * sampleRate));

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) / sampleRate;
    const attack = 1 - Math.exp(-t * 145);
    const bodyDecay = Math.exp(-t * decayRate);
    const tailFade =
      durSec - t < 0.05 ? Math.max(0, (durSec - t) / 0.05) : 1;

    // Warm electric-piano / felt-marimba harmonic profile (no harsh upper partials)
    const f1 = Math.sin(2 * Math.PI * freq * t) * 0.72;
    const f2 = Math.sin(2 * Math.PI * (freq * 2) * t) * Math.exp(-t * (decayRate * 2.1)) * 0.22;
    const f3 = Math.sin(2 * Math.PI * (freq * 3) * t) * Math.exp(-t * (decayRate * 4.2)) * 0.05;
    const feltThump = Math.sin(2 * Math.PI * (freq * 0.5) * t) * Math.exp(-t * 36) * 0.1;

    samples[i] += (f1 + f2 + f3 + feltThump) * attack * bodyDecay * tailFade * amp;
  }
}

function addSoftRingPulse(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freq: number,
  amp: number
): void {
  const numSamples = samples.length;
  const startIdx = Math.floor(startSec * sampleRate);
  const endIdx = Math.min(numSamples, Math.floor((startSec + durSec) * sampleRate));
  const fadeIn = 0.055;
  const fadeOut = 0.08;

  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) / sampleRate;
    const rise = Math.min(1, t / fadeIn);
    const fall = Math.min(1, (durSec - t) / fadeOut);
    const env = Math.sin((Math.min(rise, fall) * Math.PI) / 2);

    // Pure warm fundamental + soft octave whisper (zero harsh beating)
    const fundamental = Math.sin(2 * Math.PI * freq * t) * 0.88;
    const warmth = Math.sin(2 * Math.PI * (freq * 2) * t) * 0.09;
    samples[i] += (fundamental + warmth) * env * amp;
  }
}

/**
 * Generates a smooth, modern double-pulse calling ringback loop (44.1 kHz)
 * with zero harsh beating or chat-app jingle feel.
 */
function buildOutgoingRingbackWavUrl(): string | null {
  if (ringbackWavUrl) return ringbackWavUrl;
  const sampleRate = 44100;
  const totalSec = 3.0;
  const samples = new Float32Array(Math.floor(sampleRate * totalSec));

  // Calm "tuu-tuu ... tuu-tuu" double-pulse ringback at warm 415 Hz (starts immediately)
  addSoftRingPulse(samples, sampleRate, 0.005, 0.36, 415.3, 0.5);
  addSoftRingPulse(samples, sampleRate, 0.50, 0.36, 415.3, 0.5);

  addRoomReverbAndNormalize(samples, sampleRate, 0.58);
  ringbackWavUrl = encodePcm16MonoWav(samples, sampleRate);
  return ringbackWavUrl;
}

/**
 * Generates a calm, original editorial celesta-bell incoming ringtone loop (44.1 kHz).
 */
function buildIncomingRingtoneWavUrl(): string | null {
  if (ringtoneWavUrl) return ringtoneWavUrl;
  const sampleRate = 44100;
  const totalSec = 3.1;
  const samples = new Float32Array(Math.floor(sampleRate * totalSec));

  // Relaxed Gmaj9 acoustic chime phrase (distinct calm cadence)
  addWarmGlassNote(samples, sampleRate, 0.04, 196.0, 1.25, 0.2, 2.5);   // G3 warm root
  addWarmGlassNote(samples, sampleRate, 0.04, 587.33, 0.52, 0.44, 4.6); // D5
  addWarmGlassNote(samples, sampleRate, 0.28, 739.99, 0.52, 0.46, 4.5); // F#5
  addWarmGlassNote(samples, sampleRate, 0.54, 587.33, 0.56, 0.4, 4.8);  // D5

  addWarmGlassNote(samples, sampleRate, 0.96, 493.88, 0.58, 0.42, 4.4); // B4
  addWarmGlassNote(samples, sampleRate, 1.18, 783.99, 0.72, 0.48, 3.6); // G5
  addWarmGlassNote(samples, sampleRate, 1.44, 587.33, 0.85, 0.4, 3.2);  // D5 resolve

  addRoomReverbAndNormalize(samples, sampleRate, 0.74);
  ringtoneWavUrl = encodePcm16MonoWav(samples, sampleRate);
  return ringtoneWavUrl;
}

function getRingbackAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!ringbackAudioEl) {
    const url = buildOutgoingRingbackWavUrl();
    if (!url) return null;
    ringbackAudioEl = new Audio(url);
    ringbackAudioEl.loop = true;
    ringbackAudioEl.preload = 'auto';
    ringbackAudioEl.volume = 0.5;
  }
  return ringbackAudioEl;
}

function getRingtoneAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!ringtoneAudioEl) {
    const url = buildIncomingRingtoneWavUrl();
    if (!url) return null;
    ringtoneAudioEl = new Audio(url);
    ringtoneAudioEl.loop = true;
    ringtoneAudioEl.preload = 'auto';
    ringtoneAudioEl.volume = 0.74;
  }
  return ringtoneAudioEl;
}

const activeLoopElements = new WeakSet<HTMLAudioElement>();

function primeAudioElement(audio: HTMLAudioElement | null): void {
  if (!audio || activeLoopElements.has(audio)) return;
  try {
    const prevMuted = audio.muted;
    audio.muted = true;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (activeLoopElements.has(audio)) {
          audio.muted = false;
          return;
        }
        audio.pause();
        audio.currentTime = 0;
        audio.muted = prevMuted;
      }).catch(() => {
        if (!activeLoopElements.has(audio)) {
          audio.muted = prevMuted;
        }
      });
    } else if (!activeLoopElements.has(audio)) {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = prevMuted;
    }
  } catch {
    // Ignore autoplay errors
  }
}

/**
 * Unlocks call audio elements inside a user gesture so ringtones can play smoothly.
 */
export function unlockCallAudio(skipRingback = false): void {
  if (typeof window === 'undefined') return;
  if (!skipRingback) {
    primeAudioElement(getRingbackAudio());
  }
  primeAudioElement(getRingtoneAudio());
}

if (typeof window !== 'undefined') {
  getRingbackAudio();
  getRingtoneAudio();
  const unlockOnce = () => {
    unlockCallAudio();
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('keydown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
  window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
}

let ringbackSamplesCache: Float32Array | null = null;
let ringtoneSamplesCache: Float32Array | null = null;

function getRingbackSamples(): Float32Array {
  if (ringbackSamplesCache) return ringbackSamplesCache;
  const sampleRate = 44100;
  const totalSec = 3.0;
  const samples = new Float32Array(Math.floor(sampleRate * totalSec));
  addSoftRingPulse(samples, sampleRate, 0.005, 0.36, 415.3, 0.5);
  addSoftRingPulse(samples, sampleRate, 0.5, 0.36, 415.3, 0.5);
  addRoomReverbAndNormalize(samples, sampleRate, 0.58);
  ringbackSamplesCache = samples;
  return samples;
}

function getRingtoneSamples(): Float32Array {
  if (ringtoneSamplesCache) return ringtoneSamplesCache;
  const sampleRate = 44100;
  const totalSec = 3.1;
  const samples = new Float32Array(Math.floor(sampleRate * totalSec));
  addWarmGlassNote(samples, sampleRate, 0.04, 196.0, 1.25, 0.2, 2.5);
  addWarmGlassNote(samples, sampleRate, 0.04, 587.33, 0.52, 0.44, 4.6);
  addWarmGlassNote(samples, sampleRate, 0.28, 739.99, 0.52, 0.46, 4.5);
  addWarmGlassNote(samples, sampleRate, 0.54, 587.33, 0.56, 0.4, 4.8);
  addWarmGlassNote(samples, sampleRate, 0.96, 493.88, 0.58, 0.42, 4.4);
  addWarmGlassNote(samples, sampleRate, 1.18, 783.99, 0.72, 0.48, 3.6);
  addWarmGlassNote(samples, sampleRate, 1.44, 587.33, 0.85, 0.4, 3.2);
  addRoomReverbAndNormalize(samples, sampleRate, 0.74);
  ringtoneSamplesCache = samples;
  return samples;
}

let activeResumeFn: (() => void) | null = null;

/**
 * Ensures any active call ring sound resumes immediately (e.g. if getUserMedia video/audio init interrupted focus).
 */
export function resumeActiveCallRingSound(): void {
  activeResumeFn?.();
}

function startWebAudioLoop(samples: Float32Array, volume: number): () => void {
  if (typeof window === 'undefined') return () => {};
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};

  let stopped = false;
  let ctx: AudioContext | null = null;
  let src: AudioBufferSourceNode | null = null;

  try {
    ctx = new Ctx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const buf = ctx.createBuffer(1, samples.length, 44100);
    buf.getChannelData(0).set(samples);
    const gain = ctx.createGain();
    gain.gain.value = volume;
    gain.connect(ctx.destination);

    src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(gain);
    src.start(0);
  } catch {
    // Ignore Web Audio errors
  }

  return () => {
    if (stopped) return;
    stopped = true;
    try {
      src?.stop();
      src?.disconnect();
    } catch {
      // Ignore stop errors
    }
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  };
}

function startLoopingAudio(
  getEl: () => HTMLAudioElement | null,
  getSamples: () => Float32Array,
  fallbackVolume: number,
  enabled: boolean
): () => void {
  if (!enabled || typeof window === 'undefined') return () => {};
  const audio = getEl();
  if (!audio) {
    return startWebAudioLoop(getSamples(), fallbackVolume);
  }

  let active = true;
  let retryListener: (() => void) | null = null;
  let webAudioStop: (() => void) | null = null;
  let watchdogTimer: number | null = null;
  activeLoopElements.add(audio);

  const ensureFallback = () => {
    if (!active || webAudioStop) return;
    webAudioStop = startWebAudioLoop(getSamples(), fallbackVolume);
  };

  const tryPlay = (resetPos = false) => {
    if (!active) return;
    if (webAudioStop) return;
    try {
      audio.muted = false;
      if (resetPos) {
        audio.currentTime = 0;
      }
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (!active) return;
          ensureFallback();
          if (!retryListener) {
            retryListener = () => {
              if (retryListener) {
                window.removeEventListener('pointerdown', retryListener);
                retryListener = null;
              }
              if (webAudioStop) {
                webAudioStop();
                webAudioStop = null;
              }
              tryPlay(false);
            };
            window.addEventListener('pointerdown', retryListener, { once: true, passive: true });
          }
        });
      }
    } catch {
      ensureFallback();
    }
  };

  tryPlay(true);

  watchdogTimer = window.setInterval(() => {
    if (!active) return;
    if (audio.paused && !webAudioStop) {
      tryPlay(false);
    }
  }, 450);

  const resumeFn = () => {
    if (!active) return;
    if (webAudioStop) return;
    if (audio.paused) {
      tryPlay(false);
    }
  };
  activeResumeFn = resumeFn;

  return () => {
    active = false;
    if (activeResumeFn === resumeFn) {
      activeResumeFn = null;
    }
    if (watchdogTimer !== null) {
      window.clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
    activeLoopElements.delete(audio);
    if (retryListener) {
      window.removeEventListener('pointerdown', retryListener);
      retryListener = null;
    }
    if (webAudioStop) {
      webAudioStop();
      webAudioStop = null;
    }
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore pause errors
    }
  };
}

export function startOutgoingRingbackSound(enabled = true): () => void {
  return startLoopingAudio(getRingbackAudio, getRingbackSamples, 0.5, enabled);
}

export function startIncomingRingtoneSound(enabled = true): () => void {
  return startLoopingAudio(getRingtoneAudio, getRingtoneSamples, 0.74, enabled);
}
