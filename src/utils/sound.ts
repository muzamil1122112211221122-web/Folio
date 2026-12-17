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
