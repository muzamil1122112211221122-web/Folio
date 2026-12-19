import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import {
  dataUrlToBlob,
  fetchVoiceFromCloud,
  formatVoiceDuration,
  getChatMediaLocal,
  normalizeAudioMimeType,
} from '../services/media';

interface VoiceMessageBubbleProps {
  chatId?: string;
  mediaId: string;
  durationSec: number;
  remoteUrl?: string;
  peaks?: number[];
  isMine: boolean;
}

const DEFAULT_BAR_COUNT = 26;
const SPEED_OPTIONS = [1, 1.5, 2] as const;

function buildDeterministicPeaks(seed: string, count = DEFAULT_BAR_COUNT): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= i + 0x9e3779b9;
    h = Math.imul(h, 16777619);
    const n = ((h >>> 0) % 1000) / 1000;
    const envelope = 0.45 + 0.55 * Math.sin((i / Math.max(1, count - 1)) * Math.PI);
    bars.push(Math.max(0.16, Math.min(1, (0.2 + n * 0.8) * envelope)));
  }
  return bars;
}

function normalizePeaks(peaks: number[] | undefined, seed: string): number[] {
  if (!peaks || peaks.length < 4) return buildDeterministicPeaks(seed, DEFAULT_BAR_COUNT);
  const out: number[] = [];
  for (let i = 0; i < DEFAULT_BAR_COUNT; i++) {
    const idx = Math.floor((i / DEFAULT_BAR_COUNT) * peaks.length);
    const val = peaks[Math.min(peaks.length - 1, idx)] ?? 0.35;
    out.push(Math.max(0.16, Math.min(1, val)));
  }
  return out;
}

function toPlayableObjectUrl(dataUrl: string, mimeHint?: string): string | null {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  const blob = dataUrlToBlob(dataUrl, normalizeAudioMimeType(mimeHint));
  if (!blob || blob.size === 0) return null;
  try {
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export const VoiceMessageBubble: React.FC<VoiceMessageBubbleProps> = ({
  chatId,
  mediaId,
  durationSec,
  remoteUrl,
  peaks,
  isMine,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const triedCloudRef = useRef(false);
  const triedRemoteFallbackRef = useRef(false);

  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [loadingSrc, setLoadingSrc] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [actualDuration, setActualDuration] = useState(Math.max(1, durationSec || 1));
  const [speedIdx, setSpeedIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bars = useMemo(() => normalizePeaks(peaks, mediaId), [peaks, mediaId]);
  const playbackRate = SPEED_OPTIONS[speedIdx];

  const applyObjectUrl = useCallback((nextUrl: string | null, isOwnedBlobUrl: boolean) => {
    if (objectUrlRef.current && objectUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (isOwnedBlobUrl && nextUrl) {
      objectUrlRef.current = nextUrl;
    }
    setPlaybackUrl(nextUrl);
  }, []);

  const resolveAudioSource = useCallback(
    async (preferCloud = false): Promise<string | null> => {
      if (!preferCloud) {
        const local = await getChatMediaLocal(mediaId);
        if (local?.dataUrl) {
          const blobUrl = toPlayableObjectUrl(local.dataUrl, local.mimeType);
          if (blobUrl) {
            if (local.durationSec && Number.isFinite(local.durationSec) && local.durationSec > 0) {
              setActualDuration(Math.max(1, local.durationSec));
            }
            applyObjectUrl(blobUrl, blobUrl.startsWith('blob:'));
            setErrorMsg(null);
            setLoadingSrc(false);
            return blobUrl;
          }
        }
      }

      if (chatId && (!triedCloudRef.current || preferCloud)) {
        triedCloudRef.current = true;
        const cloudRecord = await fetchVoiceFromCloud(chatId, mediaId);
        if (cloudRecord?.dataUrl) {
          const blobUrl = toPlayableObjectUrl(cloudRecord.dataUrl, cloudRecord.mimeType);
          if (blobUrl) {
            if (
              cloudRecord.durationSec &&
              Number.isFinite(cloudRecord.durationSec) &&
              cloudRecord.durationSec > 0
            ) {
              setActualDuration(Math.max(1, cloudRecord.durationSec));
            }
            applyObjectUrl(blobUrl, blobUrl.startsWith('blob:'));
            setErrorMsg(null);
            setLoadingSrc(false);
            return blobUrl;
          }
        }
      }

      if (remoteUrl && !preferCloud) {
        applyObjectUrl(remoteUrl, false);
        setErrorMsg(null);
        setLoadingSrc(false);
        return remoteUrl;
      }

      setLoadingSrc(false);
      return null;
    },
    [applyObjectUrl, chatId, mediaId, remoteUrl]
  );

  useEffect(() => {
    triedCloudRef.current = false;
    triedRemoteFallbackRef.current = false;
    let active = true;
    setLoadingSrc(true);

    const run = async () => {
      const resolved = await resolveAudioSource(false);
      if (!active) return;
      if (!resolved && !remoteUrl) {
        setLoadingSrc(false);
        setErrorMsg('Audio unavailable');
      } else if (!resolved && remoteUrl) {
        setLoadingSrc(false);
      }
    };
    void run();

    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ mediaId?: string }>).detail;
      if (!detail?.mediaId || detail.mediaId === mediaId) {
        void resolveAudioSource(false);
      }
    };
    window.addEventListener('folio-media-sync', onSync);

    return () => {
      active = false;
      window.removeEventListener('folio-media-sync', onSync);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [mediaId, remoteUrl, resolveAudioSource]);

  useEffect(() => {
    const el = audioRef.current;
    if (el && playbackUrl) {
      el.load();
    }
  }, [playbackUrl]);

  useEffect(() => {
    const onOtherVoicePlay = (e: Event) => {
      const detail = (e as CustomEvent<{ mediaId?: string }>).detail;
      if (detail?.mediaId !== mediaId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener('folio-voice-play', onOtherVoicePlay);
    return () => window.removeEventListener('folio-voice-play', onOtherVoicePlay);
  }, [mediaId]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const progress =
    actualDuration > 0 ? Math.max(0, Math.min(1, currentTime / actualDuration)) : 0;

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setErrorMsg(null);

    let urlToUse = playbackUrl;
    if (!urlToUse) {
      setLoadingSrc(true);
      urlToUse = await resolveAudioSource(true);
      if (!urlToUse) {
        setErrorMsg('Audio unavailable');
        return;
      }
      // Wait a tick for <audio> to receive the updated src
      await new Promise((r) => window.setTimeout(r, 40));
    }

    const el = audioRef.current;
    if (!el) return;

    if (el.paused) {
      window.dispatchEvent(new CustomEvent('folio-voice-play', { detail: { mediaId } }));
      try {
        el.playbackRate = playbackRate;
        await el.play();
      } catch {
        // Fallback: retry from cloud JSON record once if playback failed on remote URL
        if (!triedRemoteFallbackRef.current) {
          triedRemoteFallbackRef.current = true;
          const retryUrl = await resolveAudioSource(true);
          if (retryUrl && audioRef.current) {
            await new Promise((r) => window.setTimeout(r, 60));
            try {
              audioRef.current.playbackRate = playbackRate;
              await audioRef.current.play();
              return;
            } catch {
              // Fall through to error message
            }
          }
        }
        setErrorMsg('Cannot play audio');
      }
    } else {
      el.pause();
    }
  };

  const handleAudioError = () => {
    setPlaying(false);
    if (!triedRemoteFallbackRef.current) {
      triedRemoteFallbackRef.current = true;
      void resolveAudioSource(true).then((fallback) => {
        if (!fallback) setErrorMsg('Cannot play audio');
      });
      return;
    }
    setErrorMsg('Cannot play audio');
  };

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el || !actualDuration || !playbackUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const nextTime = ratio * actualDuration;
    try {
      el.currentTime = nextTime;
      setCurrentTime(nextTime);
    } catch {
      // Ignore seek before metadata ready
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeedIdx((prev) => (prev + 1) % SPEED_OPTIONS.length);
  };

  const displayTime = playing || currentTime > 0.2 ? currentTime : actualDuration;

  return (
    <div
      className="flex items-center gap-2.5 min-w-[205px] max-w-[250px] py-0.5 select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {playbackUrl && (
        <audio
          ref={audioRef}
          src={playbackUrl}
          preload="auto"
          playsInline
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0 && d < 3600) {
              setActualDuration(d);
            }
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0 && d < 3600) {
              setActualDuration(d);
            }
          }}
          onPlay={() => {
            setErrorMsg(null);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onError={handleAudioError}
          className="hidden"
        />
      )}

      <button
        type="button"
        disabled={loadingSrc}
        onClick={(e) => void togglePlay(e)}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-50 ${
          isMine
            ? 'bg-[#1A1604] text-[#FEF9C3] dark:bg-[#FEF9C3] dark:text-[#1A1604]'
            : 'bg-black text-white dark:bg-white dark:text-black'
        }`}
      >
        {loadingSrc ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div
          role="slider"
          aria-label="Seek voice message"
          aria-valuemin={0}
          aria-valuemax={Math.round(actualDuration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleScrub}
          onKeyDown={(e) => {
            const el = audioRef.current;
            if (!el || actualDuration <= 0) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
              const delta = e.key === 'ArrowRight' ? 5 : -5;
              const next = Math.max(0, Math.min(actualDuration, el.currentTime + delta));
              el.currentTime = next;
              setCurrentTime(next);
            }
          }}
          className="h-6 flex items-center gap-[2px] cursor-pointer"
        >
          {bars.map((amp, idx) => {
            const barPos = (idx + 0.5) / bars.length;
            const active = barPos <= progress;
            return (
              <span
                key={idx}
                style={{ height: `${Math.round(amp * 100)}%` }}
                className={`flex-1 min-w-[2px] max-w-[3.5px] rounded-full transition-colors duration-100 ${
                  active
                    ? isMine
                      ? 'bg-[#1A1604] dark:bg-[#FEF9C3]'
                      : 'bg-black dark:bg-white'
                    : isMine
                      ? 'bg-[#1A1604]/28 dark:bg-[#FEF9C3]/30'
                      : 'bg-black/22 dark:bg-white/25'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] leading-none font-medium tabular-nums">
          <span
            className={
              errorMsg
                ? 'text-red-600 dark:text-red-400'
                : isMine
                  ? 'text-[#1A1604]/75 dark:text-[#FEF9C3]/75'
                  : 'text-neutral-500 dark:text-neutral-400'
            }
          >
            {errorMsg || (!playbackUrl && !loadingSrc ? 'Syncing…' : formatVoiceDuration(displayTime))}
          </span>

          {playbackUrl && (
            <button
              type="button"
              onClick={cycleSpeed}
              aria-label="Change playback speed"
              className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold transition-colors ${
                isMine
                  ? 'bg-[#1A1604]/12 text-[#1A1604] hover:bg-[#1A1604]/20 dark:bg-[#FEF9C3]/15 dark:text-[#FEF9C3]'
                  : 'bg-black/10 text-black hover:bg-black/15 dark:bg-white/12 dark:text-white'
              }`}
            >
              {playbackRate}×
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
