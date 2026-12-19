import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, Send, Square, Trash2 } from 'lucide-react';
import { formatVoiceDuration, normalizeAudioMimeType } from '../services/media';

export interface RecordedVoicePayload {
  id: string;
  blob: Blob;
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  peaks: number[];
}

interface VoiceRecorderBarProps {
  onCancel: () => void;
  onSend: (voice: RecordedVoicePayload) => Promise<void> | void;
}

const MAX_RECORD_SEC = 120;
const WAVE_BARS = 24;

function pickBestAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  // Prefer mp4/aac when supported for best cross-device playback (iOS/Android/Desktop)
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Ignore probe failure
    }
  }
  return '';
}

function createSafeMediaRecorder(stream: MediaStream, preferredMime: string): MediaRecorder {
  if (preferredMime) {
    try {
      return new MediaRecorder(stream, {
        mimeType: preferredMime,
        audioBitsPerSecond: 24000,
      });
    } catch {
      try {
        return new MediaRecorder(stream, { mimeType: preferredMime });
      } catch {
        // Fallback to browser default
      }
    }
  }
  return new MediaRecorder(stream);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read voice recording.'));
    reader.readAsDataURL(blob);
  });
}

function downsamplePeaks(samples: number[], target = WAVE_BARS): number[] {
  if (samples.length === 0) {
    return Array.from({ length: target }, (_, i) =>
      Math.max(0.18, Math.min(0.85, 0.25 + 0.55 * Math.abs(Math.sin(i * 0.6))))
    );
  }
  const out: number[] = [];
  for (let i = 0; i < target; i++) {
    const start = Math.floor((i / target) * samples.length);
    const end = Math.max(start + 1, Math.floor(((i + 1) / target) * samples.length));
    let peak = 0;
    for (let j = start; j < end && j < samples.length; j++) {
      if (samples[j] > peak) peak = samples[j];
    }
    out.push(Math.max(0.14, Math.min(1, peak)));
  }
  return out;
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({ onCancel, onSend }) => {
  // Keep latest callbacks in refs so parent re-renders NEVER tear down or reset recording
  const onCancelRef = useRef(onCancel);
  const onSendRef = useRef(onSend);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);
  useEffect(() => {
    onSendRef.current = onSend;
  }, [onSend]);

  const [phase, setPhase] = useState<'starting' | 'recording' | 'preview' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>(() => Array(WAVE_BARS).fill(0.16));
  const [previewPayload, setPreviewPayload] = useState<RecordedVoicePayload | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recordedPeaksRef = useRef<number[]>([]);
  const sendOnStopRef = useRef(false);
  const cancelOnStopRef = useRef(false);
  const mountedRef = useRef(true);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const mimeTypeRef = useRef<string>('audio/webm');
  const sessionIdRef = useRef(0);

  const stopTracksAndMeter = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const finalizeRecording = useCallback(async () => {
    const rawDuration = startedAtRef.current > 0 ? (Date.now() - startedAtRef.current) / 1000 : 0;
    const durationSec = Math.max(1, rawDuration);
    const recorderMime = recorderRef.current?.mimeType || mimeTypeRef.current || 'audio/webm';
    const cleanMime = normalizeAudioMimeType(recorderMime);
    const rawChunks = chunksRef.current;
    chunksRef.current = [];
    stopTracksAndMeter();

    if (cancelOnStopRef.current) {
      return;
    }

    const blob = new Blob(rawChunks, { type: cleanMime });
    if (blob.size < 128) {
      if (mountedRef.current) {
        setErrorMsg('Recording was too short. Speak a bit longer and try again.');
        setPhase('error');
      }
      return;
    }

    try {
      const dataUrl = await blobToDataUrl(blob);
      const normalizedDataUrl = dataUrl.replace(
        /^data:[^;,]+(?:;[^;,=]+=[^;,]+)*/i,
        `data:${cleanMime}`
      );
      const payload: RecordedVoicePayload = {
        id: `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        blob,
        dataUrl: normalizedDataUrl,
        mimeType: cleanMime,
        durationSec,
        peaks: downsamplePeaks(recordedPeaksRef.current),
      };

      if (sendOnStopRef.current) {
        if (mountedRef.current) setSubmitting(true);
        try {
          await onSendRef.current(payload);
          return;
        } catch {
          if (mountedRef.current) {
            setSubmitting(false);
            const objUrl = URL.createObjectURL(blob);
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = objUrl;
            setPreviewUrl(objUrl);
            setPreviewPayload(payload);
            setElapsedSec(durationSec);
            setErrorMsg('Could not send voice note. Try again.');
            setPhase('preview');
          }
          return;
        }
      }

      if (mountedRef.current) {
        const objUrl = URL.createObjectURL(blob);
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = objUrl;
        setPreviewUrl(objUrl);
        setPreviewPayload(payload);
        setElapsedSec(durationSec);
        setPhase('preview');
      }
    } catch {
      if (mountedRef.current) {
        setErrorMsg('Could not prepare voice recording.');
        setPhase('error');
      }
    }
  }, [stopTracksAndMeter]);

  const stopRecorder = useCallback(
    (mode: 'preview' | 'send' | 'cancel') => {
      cancelOnStopRef.current = mode === 'cancel';
      sendOnStopRef.current = mode === 'send';
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          if (rec.state === 'recording' && typeof rec.requestData === 'function') {
            rec.requestData();
          }
        } catch {
          // Ignore requestData error
        }
        try {
          rec.stop();
        } catch {
          stopTracksAndMeter();
          if (mode === 'cancel') onCancelRef.current();
        }
      } else {
        stopTracksAndMeter();
        if (mode === 'cancel') onCancelRef.current();
      }
    },
    [stopTracksAndMeter]
  );

  // Strictly mount-once recording lifecycle
  useEffect(() => {
    mountedRef.current = true;
    cancelOnStopRef.current = false;
    sendOnStopRef.current = false;
    const currentSession = ++sessionIdRef.current;

    const start = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function' ||
        typeof MediaRecorder === 'undefined'
      ) {
        if (mountedRef.current) {
          setErrorMsg('Voice recording is not supported in this browser.');
          setPhase('error');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!mountedRef.current || sessionIdRef.current !== currentSession) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const preferredMime = pickBestAudioMimeType();
        const recorder = createSafeMediaRecorder(stream, preferredMime);
        mimeTypeRef.current = normalizeAudioMimeType(recorder.mimeType || preferredMime || 'audio/webm');

        recorderRef.current = recorder;
        chunksRef.current = [];
        recordedPeaksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };
        recorder.onstop = () => {
          if (sessionIdRef.current !== currentSession) return;
          void finalizeRecording();
        };
        recorder.onerror = () => {
          if (sessionIdRef.current !== currentSession || !mountedRef.current) return;
          stopTracksAndMeter();
          setErrorMsg('Voice recording interrupted. Please try again.');
          setPhase('error');
        };

        // Live microphone level metering
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            if (ctx.state === 'suspended') {
              void ctx.resume().catch(() => {});
            }
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.65;
            src.connect(analyser);
            audioCtxRef.current = ctx;
            analyserRef.current = analyser;

            const buf = new Uint8Array(analyser.frequencyBinCount);
            let lastPush = 0;
            const tick = (ts: number) => {
              if (!analyserRef.current || !mountedRef.current || sessionIdRef.current !== currentSession) {
                return;
              }
              analyserRef.current.getByteFrequencyData(buf);
              let sum = 0;
              for (let i = 0; i < buf.length; i++) sum += buf[i];
              const avg = sum / Math.max(1, buf.length * 255);
              const level = Math.max(0.14, Math.min(1, avg * 2.5));
              if (ts - lastPush > 80) {
                lastPush = ts;
                recordedPeaksRef.current.push(level);
                setLiveBars((prev) => [...prev.slice(1), level]);
              }
              rafRef.current = window.requestAnimationFrame(tick);
            };
            rafRef.current = window.requestAnimationFrame(tick);
          }
        } catch {
          // Visual meter is optional
        }

        startedAtRef.current = Date.now();
        recorder.start(250);
        setPhase('recording');

        timerRef.current = window.setInterval(() => {
          if (!mountedRef.current || sessionIdRef.current !== currentSession) return;
          const sec = Math.max(0, (Date.now() - startedAtRef.current) / 1000);
          setElapsedSec(sec);
          if (sec >= MAX_RECORD_SEC) {
            stopRecorder('preview');
          }
        }, 200);
      } catch (err) {
        if (!mountedRef.current || sessionIdRef.current !== currentSession) return;
        const msg =
          err instanceof Error && /denied|permission/i.test(err.message)
            ? 'Microphone permission denied. Allow mic access to send voice notes.'
            : 'Could not access microphone.';
        setErrorMsg(msg);
        setPhase('error');
      }
    };

    void start();

    return () => {
      mountedRef.current = false;
      cancelOnStopRef.current = true;
      sessionIdRef.current += 1;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore stop error on unmount
        }
      }
      stopTracksAndMeter();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancelClick = () => {
    if (phase === 'recording') {
      stopRecorder('cancel');
    }
    onCancelRef.current();
  };

  const handleSendClick = async () => {
    if (submitting) return;
    if (phase === 'recording') {
      stopRecorder('send');
      return;
    }
    if (phase === 'preview' && previewPayload) {
      setSubmitting(true);
      try {
        await onSendRef.current(previewPayload);
      } catch {
        if (mountedRef.current) {
          setErrorMsg('Could not send voice note. Try again.');
        }
      } finally {
        if (mountedRef.current) setSubmitting(false);
      }
    }
  };

  const togglePreviewPlay = () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  if (phase === 'error') {
    return (
      <div className="w-full flex items-center gap-2 animate-folio-enter">
        <div className="folio-glass-subtle flex-1 min-w-0 h-10 rounded-[20px] px-3.5 flex items-center">
          <p className="text-xs text-red-600 dark:text-red-400 truncate">
            {errorMsg || 'Voice recording failed.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onCancelRef.current()}
          className="folio-glass-button h-10 px-4 rounded-full text-xs font-medium text-black dark:text-white shrink-0"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="w-full flex items-center gap-2 animate-folio-enter">
      <button
        type="button"
        disabled={submitting}
        onClick={handleCancelClick}
        aria-label="Discard voice message"
        title="Discard"
        className="folio-glass-button w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-neutral-600 hover:text-red-600 dark:text-neutral-300 dark:hover:text-red-400 active:scale-95 transition-all disabled:opacity-45"
      >
        <Trash2 className="w-4 h-4" />
      </button>

      <div className="folio-glass-subtle flex-1 min-w-0 h-10 rounded-[20px] px-3 flex items-center gap-2.5">
        {phase === 'preview' && previewUrl ? (
          <>
            <audio
              ref={previewAudioRef}
              src={previewUrl}
              preload="auto"
              playsInline
              onPlay={() => setPreviewPlaying(true)}
              onPause={() => setPreviewPlaying(false)}
              onTimeUpdate={(e) => setPreviewTime(e.currentTarget.currentTime)}
              onEnded={() => {
                setPreviewPlaying(false);
                setPreviewTime(0);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={togglePreviewPlay}
              aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
              className="w-7 h-7 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              {previewPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
          </>
        ) : (
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0"
          />
        )}

        <div className="flex-1 min-w-0 h-6 flex items-center gap-[2px] overflow-hidden">
          {(phase === 'preview' && previewPayload ? previewPayload.peaks : liveBars).map(
            (amp, idx) => {
              const ratio =
                phase === 'preview' && elapsedSec > 0 ? previewTime / elapsedSec : 1;
              const filled = phase !== 'preview' || (idx + 0.5) / WAVE_BARS <= ratio;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.round(Math.max(0.16, amp) * 100)}%` }}
                  className={`flex-1 min-w-[2px] rounded-full transition-all duration-100 ${
                    filled
                      ? phase === 'recording'
                        ? 'bg-red-500 dark:bg-red-400'
                        : 'bg-black dark:bg-white'
                      : 'bg-black/20 dark:bg-white/25'
                  }`}
                />
              );
            }
          )}
        </div>

        <span className="text-xs font-semibold tabular-nums text-black dark:text-white shrink-0">
          {phase === 'starting'
            ? '…'
            : formatVoiceDuration(
                phase === 'preview' && previewPlaying ? previewTime : elapsedSec
              )}
        </span>

        {phase === 'recording' && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => stopRecorder('preview')}
            aria-label="Stop and preview recording"
            title="Stop"
            className="w-6 h-6 rounded-full bg-black/10 dark:bg-white/15 hover:bg-black/20 dark:hover:bg-white/25 flex items-center justify-center shrink-0 active:scale-95 transition-all"
          >
            <Square className="w-2.5 h-2.5 fill-current text-black dark:text-white" />
          </button>
        )}
      </div>

      <button
        type="button"
        disabled={phase === 'starting' || submitting}
        onClick={() => void handleSendClick()}
        aria-label="Send voice message"
        className="folio-glass-yellow w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-50"
      >
        {submitting ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Send className="w-4 h-4" />
        )}
      </button>
    </div>
  );
};
