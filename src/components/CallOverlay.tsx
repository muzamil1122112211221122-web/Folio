import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff, X } from 'lucide-react';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import type { CallController } from '../services/calls';
import { getCachedProfileMeta } from '../services/social';
import { UserAvatar } from './UserAvatar';

interface CallOverlayProps {
  call: CallController;
  onlineUids: Set<string>;
}

type PipCorner = 'tl' | 'tr' | 'bl' | 'br';
type FullscreenSource = 'remote' | 'local';

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function attachMediaStream(el: HTMLVideoElement | null, stream: MediaStream | null): void {
  if (!el) return;
  // Defensively enforce muted video elements so Safari/WebView never double-plays remote audio
  el.muted = true;
  el.defaultMuted = true;
  el.volume = 0;
  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }
  if (stream && el.paused) {
    void el.play().catch(() => {});
  }
}

function getCornerCoords(
  corner: PipCorner,
  vw: number,
  vh: number,
  pipW: number,
  pipH: number,
  controlsHidden: boolean
): { x: number; y: number } {
  const marginX = 16;
  const topSafe = controlsHidden ? 20 : 68;
  const bottomSafe = controlsHidden ? 24 : 104;
  const minX = marginX;
  const maxX = Math.max(marginX, vw - pipW - marginX);
  const minY = topSafe;
  const maxY = Math.max(topSafe, vh - pipH - bottomSafe);

  switch (corner) {
    case 'tl':
      return { x: minX, y: minY };
    case 'tr':
      return { x: maxX, y: minY };
    case 'bl':
      return { x: minX, y: maxY };
    case 'br':
    default:
      return { x: maxX, y: maxY };
  }
}

export const CallOverlay: React.FC<CallOverlayProps> = ({ call, onlineUids }) => {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipBoxRef = useRef<HTMLDivElement | null>(null);
  const pipCleanupRef = useRef<(() => void) | null>(null);

  const [, setMetaTick] = useState(0);
  const [fullscreenSource, setFullscreenSource] = useState<FullscreenSource>('remote');
  const [controlsHidden, setControlsHidden] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>('br');
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 390, h: 844 }
  );

  const micHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  const camHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  const endHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  const acceptHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  const declineHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  useEffect(() => {
    const onSync = () => setMetaTick((v) => v + 1);
    window.addEventListener('folio-profile-meta-sync', onSync);
    return () => window.removeEventListener('folio-profile-meta-sync', onSync);
  }, []);

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    return () => {
      if (pipCleanupRef.current) {
        pipCleanupRef.current();
        pipCleanupRef.current = null;
      }
    };
  }, []);

  const isIncoming = call.callState === 'incoming';
  const isVideo = call.callMode === 'video';
  const hasRemoteVideo = Boolean(
    call.remoteStream &&
      call.remoteStream.getVideoTracks().some((t) => t.readyState !== 'ended' && !t.muted)
  );
  const hasLocalVideo = Boolean(
    call.localStream &&
      call.localStream.getVideoTracks().some((t) => t.readyState !== 'ended') &&
      !call.camMuted
  );

  // Reset fullscreen swap/controls when call ends or local camera turns off
  useEffect(() => {
    if (call.callState === 'idle') {
      setFullscreenSource('remote');
      setControlsHidden(false);
      setPipCorner('br');
      setDragPos(null);
    }
  }, [call.callState]);

  useEffect(() => {
    if (!hasLocalVideo && fullscreenSource === 'local') {
      setFullscreenSource('remote');
    }
  }, [hasLocalVideo, fullscreenSource]);

  const showRemoteFullscreen =
    isVideo && hasRemoteVideo && call.callState === 'connected' && fullscreenSource === 'remote';
  const showLocalFullscreen = isVideo && hasLocalVideo && fullscreenSource === 'local';
  const hasFullscreenVideo = showRemoteFullscreen || showLocalFullscreen;

  useEffect(() => {
    if (!hasFullscreenVideo && controlsHidden) {
      setControlsHidden(false);
    }
  }, [hasFullscreenVideo, controlsHidden]);

  const setRemoteVideoEl = useCallback(
    (el: HTMLVideoElement | null) => {
      remoteVideoRef.current = el;
      attachMediaStream(el, call.remoteStream);
    },
    [call.remoteStream]
  );

  const setLocalVideoEl = useCallback(
    (el: HTMLVideoElement | null) => {
      localVideoRef.current = el;
      attachMediaStream(el, call.localStream);
    },
    [call.localStream]
  );

  const setRemoteAudioEl = useCallback(
    (el: HTMLAudioElement | null) => {
      remoteAudioRef.current = el;
      if (!el) return;
      el.setAttribute('playsinline', '');
      el.muted = false;
      el.volume = 1;
      const targetStream = call.remoteAudioStream;
      if (el.srcObject !== targetStream) {
        el.srcObject = targetStream;
      }
      if (targetStream && el.paused) {
        void el.play().catch(() => {});
      }
    },
    [call.remoteAudioStream]
  );

  // Sync dedicated audio-only stream cleanly without disrupting active playback
  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el) return;
    if (call.callState === 'idle' || !call.remoteAudioStream) {
      el.pause();
      if (el.srcObject) {
        el.srcObject = null;
      }
      return;
    }
    el.muted = false;
    el.volume = 1;
    if (el.srcObject !== call.remoteAudioStream) {
      el.srcObject = call.remoteAudioStream;
    }
    if (el.paused) {
      void el.play().catch(() => {});
    }
  }, [call.remoteAudioStream, call.callState]);

  useEffect(() => {
    return () => {
      const el = remoteAudioRef.current;
      if (el) {
        el.pause();
        el.srcObject = null;
      }
    };
  }, []);

  useEffect(() => {
    attachMediaStream(remoteVideoRef.current, call.remoteStream);
  }, [call.remoteStream, call.callState, call.callMode, fullscreenSource]);

  useEffect(() => {
    attachMediaStream(localVideoRef.current, call.localStream);
  }, [call.localStream, call.callState, call.callMode, call.camMuted, fullscreenSource]);

  const pipW = viewport.w < 640 ? 96 : 112;
  const pipH = viewport.w < 640 ? 136 : 160;
  const settledPip = getCornerCoords(pipCorner, viewport.w, viewport.h, pipW, pipH, controlsHidden);
  const pipX = dragPos ? dragPos.x : settledPip.x;
  const pipY = dragPos ? dragPos.y : settledPip.y;

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();

    if (pipCleanupRef.current) {
      pipCleanupRef.current();
      pipCleanupRef.current = null;
    }

    const box = pipBoxRef.current;
    const boxW = box?.offsetWidth || pipW;
    const boxH = box?.offsetHeight || pipH;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const baseX = dragPos ? dragPos.x : settledPip.x;
    const baseY = dragPos ? dragPos.y : settledPip.y;
    const pointerId = e.pointerId;
    let moved = false;
    let lastX = baseX;
    let lastY = baseY;

    const clamp = (x: number, y: number) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      return {
        x: Math.max(12, Math.min(vw - boxW - 12, x)),
        y: Math.max(16, Math.min(vh - boxH - 20, y)),
      };
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) >= 7) {
        moved = true;
      }
      if (!moved) return;
      const next = clamp(baseX + dx, baseY + dy);
      lastX = next.x;
      lastY = next.y;
      setDragPos(next);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      pipCleanupRef.current = null;
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (!moved) {
        // Click/Tap on PIP -> Swap our video / their video fullscreen only once connected
        if (call.callState === 'connected' && hasRemoteVideo) {
          setDragPos(null);
          setFullscreenSource((prev) => (prev === 'remote' ? 'local' : 'remote'));
        }
        return;
      }

      // Snap cleanly to the nearest screen corner
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const corners: PipCorner[] = ['tl', 'tr', 'bl', 'br'];
      let bestCorner: PipCorner = 'br';
      let bestDist = Infinity;
      for (const c of corners) {
        const pt = getCornerCoords(c, vw, vh, boxW, boxH, controlsHidden);
        const d = Math.hypot(lastX - pt.x, lastY - pt.y);
        if (d < bestDist) {
          bestDist = d;
          bestCorner = c;
        }
      }
      setPipCorner(bestCorner);
      setDragPos(null);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    pipCleanupRef.current = cleanup;
  };

  if (call.callState === 'idle' && !call.errorMsg) return null;

  if (call.callState === 'idle' && call.errorMsg) {
    return (
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] folio-glass-pill px-4 py-2 rounded-full flex items-center gap-2.5 text-xs font-medium text-black dark:text-white shadow-xl animate-folio-enter">
        <span>{call.errorMsg}</span>
        <button
          type="button"
          onClick={call.clearError}
          aria-label="Dismiss call notice"
          className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const peer = call.remotePeer;
  const cachedPeerMeta = peer?.uid ? getCachedProfileMeta(peer.uid) : null;
  const peerAvatarUrl = (peer?.avatarUrl || cachedPeerMeta?.avatarUrl || '').trim();
  const peerPronouns = (peer?.pronouns || cachedPeerMeta?.pronouns || '').trim();
  const peerColor = peer?.avatarColor || cachedPeerMeta?.avatarColor || '#27272A';
  const isPeerOnline = peer ? onlineUids.has(peer.uid) : false;

  const statusText =
    call.callState === 'incoming'
      ? `${isVideo ? 'Incoming video call' : 'Incoming call'} · ${formatDuration(call.ringElapsedSec)}`
      : call.callState === 'outgoing'
        ? `${isPeerOnline ? 'Ringing…' : 'Calling…'} · ${formatDuration(call.ringElapsedSec)}`
        : call.callState === 'connecting'
          ? `Connecting… · ${formatDuration(call.ringElapsedSec)}`
          : formatDuration(call.durationSec);

  const showPipVideoBox =
    isVideo &&
    (showLocalFullscreen
      ? (hasRemoteVideo && call.callState === 'connected') || hasLocalVideo
      : hasLocalVideo);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video call' : 'Audio call'}
      data-call-video={hasFullscreenVideo ? 'true' : undefined}
      onClick={() => {
        if (
          remoteAudioRef.current &&
          remoteAudioRef.current.paused &&
          call.remoteAudioStream
        ) {
          void remoteAudioRef.current.play().catch(() => {});
        }
        if (hasFullscreenVideo) {
          setControlsHidden((v) => !v);
        }
      }}
      className={`fixed inset-0 z-[90] overflow-hidden backdrop-blur-3xl flex flex-col justify-between p-5 sm:p-8 animate-folio-enter transition-colors duration-200 ${
        hasFullscreenVideo
          ? 'bg-neutral-950/85 text-white cursor-pointer'
          : 'bg-white/88 dark:bg-[#0B0B0B]/88 text-black dark:text-white'
      }`}
    >
      <audio ref={setRemoteAudioEl} autoPlay playsInline className="hidden" />

      {/* Full-screen active video layer (either remote or swapped local) */}
      {showRemoteFullscreen && (
        <video
          ref={setRemoteVideoEl}
          autoPlay
          muted
          playsInline
          className="fixed inset-0 w-full h-full object-cover z-0"
        />
      )}

      {showLocalFullscreen && (
        <video
          ref={setLocalVideoEl}
          autoPlay
          muted
          playsInline
          className="fixed inset-0 w-full h-full object-cover scale-x-[-1] z-0"
        />
      )}

      {hasFullscreenVideo && (
        <div
          aria-hidden="true"
          className={`fixed inset-0 z-0 bg-gradient-to-b from-black/45 via-transparent to-black/60 pointer-events-none transition-opacity duration-200 ${
            controlsHidden ? 'opacity-0' : 'opacity-100'
          }`}
        />
      )}

      {/* Minimal Top Spacer / Status Over Video / Permission Retry Notice */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 min-h-[2rem] pt-[env(safe-area-inset-top)] flex flex-col items-center gap-2 transition-all duration-200 ${
          hasFullscreenVideo && controlsHidden
            ? 'opacity-0 -translate-y-3 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        {hasFullscreenVideo && (
          <div className="text-center pointer-events-none">
            <p className="text-xs font-semibold text-white/95 drop-shadow-sm">
              {showLocalFullscreen ? 'You' : peer?.displayName || 'Reader'}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-white/75 drop-shadow-sm">
              {statusText}
            </p>
          </div>
        )}

        {call.mediaWarning && !isIncoming && (
          <button
            type="button"
            onClick={() => void call.retryMedia()}
            className={`backdrop-blur-xl px-3 py-1 rounded-full text-[11px] flex items-center gap-1.5 transition-colors active:scale-95 ${
              hasFullscreenVideo
                ? 'bg-white/[0.14] hover:bg-white/[0.22] text-white/90'
                : 'bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.12] dark:hover:bg-white/[0.2] text-black/85 dark:text-white/90'
            }`}
          >
            <span>{call.mediaWarning}</span>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                hasFullscreenVideo ? 'text-yellow-300' : 'text-amber-600 dark:text-yellow-300'
              }`}
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </span>
          </button>
        )}
      </div>

      {/* Center Minimal Caller Info (Theme-aware, no handle) */}
      {!hasFullscreenVideo && (
        <div className="relative z-10 flex flex-col items-center justify-center text-center gap-3.5 my-auto">
          <div className="relative">
            <UserAvatar
              uid={peer?.uid}
              name={peer?.displayName || 'Reader'}
              avatarColor={peerColor}
              avatarUrl={peerAvatarUrl}
              className={`w-24 h-24 sm:w-28 sm:h-28 ring-2 ring-black/10 dark:ring-white/20 shadow-xl ${
                call.callState === 'incoming' || call.callState === 'outgoing'
                  ? 'animate-pulse'
                  : ''
              }`}
              textClassName="text-3xl sm:text-4xl font-semibold"
            />
            {isPeerOnline && (
              <span
                aria-label="Online"
                className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
              />
            )}
          </div>

          <div className="space-y-0.5">
            <div className="flex items-baseline justify-center gap-1.5 flex-wrap">
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-black dark:text-white">
                {peer?.displayName || 'Reader'}
              </h2>
              {peerPronouns && (
                <span className="text-xs text-neutral-500 dark:text-white/60 font-normal">
                  {peerPronouns}
                </span>
              )}
            </div>
            <p className="text-xs font-medium text-neutral-600 dark:text-white/75 tabular-nums pt-1">
              {statusText}
            </p>
          </div>
        </div>
      )}

      {/* Draggable Floating PIP Video (Drag to move anywhere, Tap to swap fullscreen like WhatsApp) */}
      {showPipVideoBox && (
        <div
          ref={pipBoxRef}
          role="button"
          tabIndex={0}
          aria-label="Drag to move video or tap to switch full screen"
          onPointerDown={handlePipPointerDown}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setFullscreenSource((prev) => (prev === 'remote' ? 'local' : 'remote'));
            }
          }}
          style={{
            left: `${pipX}px`,
            top: `${pipY}px`,
            width: `${pipW}px`,
            height: `${pipH}px`,
            transition: dragPos
              ? 'none'
              : 'left 260ms cubic-bezier(0.22, 1.25, 0.36, 1), top 260ms cubic-bezier(0.22, 1.25, 0.36, 1)',
          }}
          className="fixed z-30 p-1 rounded-[1.25rem] backdrop-blur-2xl bg-white/15 border border-white/25 shadow-2xl touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="w-full h-full rounded-2xl overflow-hidden bg-neutral-900/90 flex flex-col items-center justify-center relative">
            {showLocalFullscreen ? (
              hasRemoteVideo && call.callState === 'connected' ? (
                <video
                  ref={setRemoteVideoEl}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-2 text-center pointer-events-none">
                  <UserAvatar
                    uid={peer?.uid}
                    name={peer?.displayName || 'Reader'}
                    avatarColor={peerColor}
                    avatarUrl={peerAvatarUrl}
                    className="w-11 h-11 ring-1 ring-white/25"
                    textClassName="text-base font-semibold"
                  />
                  <span className="text-[10px] font-medium text-white/85 truncate max-w-full">
                    {peer?.displayName || 'Reader'}
                  </span>
                  <span className="text-[9px] text-white/60 tabular-nums">{statusText}</span>
                </div>
              )
            ) : (
              <video
                ref={setLocalVideoEl}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover scale-x-[-1] pointer-events-none"
              />
            )}
          </div>
        </div>
      )}

      {/* Frosted Glass Bottom Dock with Vibrant Frosted Glass Buttons & Reactive Liquid Hold Physics */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 pb-[max(0.9rem,env(safe-area-inset-bottom))] flex items-center justify-center transition-all duration-200 ${
          hasFullscreenVideo && controlsHidden
            ? 'opacity-0 translate-y-6 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        {isIncoming ? (
          <div className="folio-call-dock rounded-full px-3.5 py-2 flex items-center gap-4">
            <button
              type="button"
              {...declineHold.handlers}
              onClick={() => {
                if (declineHold.shouldSuppressClick()) return;
                void call.declineCall();
              }}
              style={declineHold.style}
              aria-label="Decline call"
              className={`bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/40 touch-none select-none w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                declineHold.lifting ? 'relative z-20' : ''
              }`}
            >
              <PhoneOff className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              {...acceptHold.handlers}
              onClick={() => {
                if (acceptHold.shouldSuppressClick()) return;
                void call.acceptCall();
              }}
              style={acceptHold.style}
              aria-label="Accept call"
              className={`bg-emerald-500 hover:bg-emerald-400 text-white shadow-lg shadow-emerald-500/35 touch-none select-none w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                acceptHold.lifting ? 'relative z-20' : ''
              }`}
            >
              {isVideo ? (
                <Video className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              ) : (
                <Phone className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              )}
            </button>
          </div>
        ) : (
          <div className="folio-call-dock rounded-full px-3.5 py-2 flex items-center gap-3.5">
            <button
              type="button"
              {...micHold.handlers}
              onClick={() => {
                if (micHold.shouldSuppressClick()) return;
                call.toggleMic();
              }}
              style={micHold.style}
              aria-label={call.micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`touch-none select-none w-11 h-11 rounded-full flex items-center justify-center text-white transition-colors ${
                call.micMuted
                  ? 'bg-zinc-800 hover:bg-zinc-700 ring-1 ring-white/20 shadow-lg shadow-black/30'
                  : 'bg-emerald-500 hover:bg-emerald-400 shadow-lg shadow-emerald-500/35'
              } ${micHold.lifting ? 'relative z-20' : ''}`}
            >
              {call.micMuted ? (
                <MicOff className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              ) : (
                <Mic className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              )}
            </button>

            <button
              type="button"
              {...camHold.handlers}
              disabled={!isVideo && call.callState !== 'connected'}
              onClick={() => {
                if (camHold.shouldSuppressClick()) return;
                if (!isVideo) {
                  void call.switchToVideo();
                } else {
                  call.toggleCam();
                }
              }}
              style={camHold.style}
              aria-label={
                !isVideo
                  ? 'Switch to video call'
                  : call.camMuted
                    ? 'Turn camera on'
                    : 'Turn camera off'
              }
              title={
                !isVideo
                  ? 'Switch to video call'
                  : call.camMuted
                    ? 'Turn camera on'
                    : 'Turn camera off'
              }
              className={`touch-none select-none w-11 h-11 rounded-full flex items-center justify-center text-white transition-colors disabled:opacity-45 disabled:pointer-events-none ${
                !isVideo
                  ? 'bg-zinc-800 hover:bg-zinc-700 ring-1 ring-white/20 shadow-lg shadow-black/30'
                  : call.camMuted
                    ? 'bg-amber-500 hover:bg-amber-400 shadow-lg shadow-amber-500/35'
                    : 'bg-violet-500 hover:bg-violet-400 shadow-lg shadow-violet-500/35'
              } ${camHold.lifting ? 'relative z-20' : ''}`}
            >
              {isVideo && call.camMuted ? (
                <VideoOff className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              ) : (
                <Video className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
              )}
            </button>

            <button
              type="button"
              {...endHold.handlers}
              onClick={() => {
                if (endHold.shouldSuppressClick()) return;
                void call.endCall();
              }}
              style={endHold.style}
              aria-label="End call"
              className={`bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/40 touch-none select-none w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                endHold.lifting ? 'relative z-20' : ''
              }`}
            >
              <PhoneOff className="w-[18px] h-[18px] pointer-events-none" strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
