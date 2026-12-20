import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  RotateCcw,
  Square,
  SwitchCamera,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';

export interface CameraCaptureModalProps {
  isOpen: boolean;
  mode: 'photo' | 'video';
  onClose: () => void;
  onCapture: (file: File, kind: 'image' | 'video') => void;
  onFallbackNative?: (kind: 'image' | 'video') => void;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickBestVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  mode,
  onClose,
  onCapture,
  onFallbackNative,
}) => {
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string>('');

  const closeHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });
  const flipHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });
  const shutterHold = useLiquidHoldPhysics({
    baseScaleX: 1.16,
    baseScaleY: 1.16,
    maxStretchX: 0.36,
    maxStretchY: 0.36,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    stopTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.onstop = null;
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    setRecording(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [stopTimer]);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreviewUrl('');
    setCapturedFile(null);
  }, []);

  const startCamera = useCallback(
    async (nextFacing: 'environment' | 'user') => {
      stopStream();
      setStarting(true);
      setCameraError(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCameraError('Live camera is not supported in this browser.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: nextFacing } },
            audio: mode === 'video',
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: mode === 'video',
          });
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError('Could not access camera. Check camera permission or open device camera.');
      } finally {
        setStarting(false);
      }
    },
    [mode, stopStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      clearPreview();
      setRecSeconds(0);
      setCameraError(null);
      return;
    }
    if (capturedFile) return;
    void startCamera(facing);
    return () => {
      stopStream();
    };
  }, [isOpen, facing, capturedFile, startCamera, stopStream, clearPreview]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopStream();
        clearPreview();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stopStream, clearPreview, onClose]);

  if (!isOpen) return null;

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = URL.createObjectURL(file);
        clearPreview();
        previewUrlRef.current = url;
        setPreviewUrl(url);
        setCapturedFile(file);
        stopStream();
      },
      'image/jpeg',
      0.9
    );
  };

  const handleToggleRecording = () => {
    if (recording) {
      stopTimer();
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore
        }
      }
      setRecording(false);
      return;
    }

    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setCameraError('Video recording is not supported here.');
      return;
    }
    chunksRef.current = [];
    const mimeType = pickBestVideoMimeType();
    let rec: MediaRecorder;
    try {
      rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      rec = new MediaRecorder(stream);
    }
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };
    rec.onstop = () => {
      const actualMime = rec.mimeType || mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: actualMime });
      chunksRef.current = [];
      if (blob.size <= 0) return;
      const file = new File([blob], `video_${Date.now()}.${ext}`, { type: actualMime });
      const url = URL.createObjectURL(file);
      clearPreview();
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setCapturedFile(file);
      stopStream();
    };
    recorderRef.current = rec;
    setRecSeconds(0);
    setRecording(true);
    rec.start(250);
    timerRef.current = window.setInterval(() => {
      setRecSeconds((s) => s + 1);
    }, 1000);
  };

  const handleUseCaptured = () => {
    if (!capturedFile) return;
    const file = capturedFile;
    const kind = mode === 'photo' ? 'image' : 'video';
    stopStream();
    clearPreview();
    onCapture(file, kind);
    onClose();
  };

  const handleRetake = () => {
    clearPreview();
    setRecSeconds(0);
  };

  const handleClose = () => {
    stopStream();
    clearPreview();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'photo' ? 'Camera photo' : 'Record video'}
      onClick={handleClose}
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-folio-enter"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md aspect-[3/4] max-h-[84vh] rounded-[32px] overflow-hidden bg-black border border-white/15 shadow-2xl flex flex-col"
      >
        {/* Top Floating Controls */}
        <div className="absolute inset-x-0 top-0 z-20 p-4 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent">
          <button
            type="button"
            {...closeHold.handlers}
            style={closeHold.style}
            onClick={() => {
              if (closeHold.shouldSuppressClick()) return;
              handleClose();
            }}
            aria-label="Close camera"
            className="touch-none select-none w-9 h-9 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4 pointer-events-none" />
          </button>

          <div className="px-3.5 py-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5">
            {recording && <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />}
            {mode === 'photo' ? (
              <>
                <Camera className="w-3.5 h-3.5" />
                <span>Photo</span>
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5" />
                <span>{recording ? formatTimer(recSeconds) : 'Video'}</span>
              </>
            )}
          </div>

          {!capturedFile ? (
            <button
              type="button"
              {...flipHold.handlers}
              style={flipHold.style}
              disabled={recording}
              onClick={() => {
                if (flipHold.shouldSuppressClick()) return;
                setFacing((prev) => (prev === 'environment' ? 'user' : 'environment'));
              }}
              aria-label="Flip camera"
              className="touch-none select-none w-9 h-9 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white flex items-center justify-center disabled:opacity-40"
            >
              <SwitchCamera className="w-4 h-4 pointer-events-none" />
            </button>
          ) : (
            <div className="w-9 h-9" />
          )}
        </div>

        {/* Viewfinder or Captured Preview */}
        <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center">
          {capturedFile && previewUrl ? (
            mode === 'photo' ? (
              <img src={previewUrl} alt="Captured photo" className="w-full h-full object-cover" />
            ) : (
              <video
                src={previewUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            )
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {starting && !cameraError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                  <Loader2 className="w-7 h-7 animate-spin text-white" />
                </div>
              )}
              {cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center bg-black/85">
                  <p className="text-xs text-white/85 leading-relaxed">{cameraError}</p>
                  {onFallbackNative && (
                    <button
                      type="button"
                      onClick={() => {
                        const kind = mode === 'photo' ? 'image' : 'video';
                        handleClose();
                        onFallbackNative(kind);
                      }}
                      className="folio-glass-yellow px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Open device camera</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Floating Controls */}
        <div className="absolute inset-x-0 bottom-0 z-20 p-5 flex items-center justify-center gap-6 bg-gradient-to-t from-black/65 to-transparent">
          {capturedFile ? (
            <>
              <button
                type="button"
                onClick={handleRetake}
                className="px-5 py-2.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-transform"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake</span>
              </button>
              <button
                type="button"
                onClick={handleUseCaptured}
                className="px-6 py-2.5 rounded-full bg-emerald-500 text-white text-xs font-semibold shadow-lg flex items-center gap-1.5 active:scale-95 transition-transform"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>{mode === 'photo' ? 'Use Photo' : 'Use Video'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              {...shutterHold.handlers}
              style={shutterHold.style}
              disabled={starting || Boolean(cameraError)}
              onClick={() => {
                if (shutterHold.shouldSuppressClick()) return;
                if (mode === 'photo') {
                  handleCapturePhoto();
                } else {
                  handleToggleRecording();
                }
              }}
              aria-label={
                mode === 'photo'
                  ? 'Capture photo'
                  : recording
                    ? 'Stop recording'
                    : 'Start recording'
              }
              className="touch-none select-none w-[70px] h-[70px] rounded-full border-4 border-white flex items-center justify-center disabled:opacity-40 shadow-xl"
            >
              {mode === 'photo' ? (
                <span className="w-12 h-12 rounded-full bg-white pointer-events-none" />
              ) : recording ? (
                <span className="w-7 h-7 rounded-lg bg-rose-500 flex items-center justify-center pointer-events-none">
                  <Square className="w-3.5 h-3.5 text-white fill-white" />
                </span>
              ) : (
                <span className="w-12 h-12 rounded-full bg-rose-500 pointer-events-none" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
