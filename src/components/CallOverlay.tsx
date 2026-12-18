import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff, X } from 'lucide-react';
import type { CallController } from '../services/calls';

interface CallOverlayProps {
  call: CallController;
  onlineUids: Set<string>;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({ call, onlineUids }) => {
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (remoteVideoRef.current && call.remoteStream) {
      remoteVideoRef.current.srcObject = call.remoteStream;
    }
    if (remoteAudioRef.current && call.remoteStream) {
      remoteAudioRef.current.srcObject = call.remoteStream;
    }
  }, [call.remoteStream, call.callState, call.callMode]);

  useEffect(() => {
    if (localVideoRef.current && call.localStream) {
      localVideoRef.current.srcObject = call.localStream;
    }
  }, [call.localStream, call.callState, call.callMode]);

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
  const isIncoming = call.callState === 'incoming';
  const isVideo = call.callMode === 'video';
  const hasRemoteVideo = Boolean(call.remoteStream && call.remoteStream.getVideoTracks().length > 0);
  const hasLocalVideo = Boolean(
    call.localStream && call.localStream.getVideoTracks().length > 0 && !call.camMuted
  );
  const isPeerOnline = peer ? onlineUids.has(peer.uid) : false;

  const statusText =
    call.callState === 'incoming'
      ? isVideo
        ? 'Incoming video call…'
        : 'Incoming audio call…'
      : call.callState === 'outgoing'
        ? 'Calling…'
        : call.callState === 'connecting'
          ? 'Connecting…'
          : formatDuration(call.durationSec);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video call' : 'Audio call'}
      className="fixed inset-0 z-[90] bg-neutral-950/92 backdrop-blur-2xl flex flex-col justify-between p-5 sm:p-8 text-white animate-folio-enter"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {isVideo && hasRemoteVideo && call.callState === 'connected' && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="fixed inset-0 w-full h-full object-cover z-0"
        />
      )}

      {isVideo && hasRemoteVideo && call.callState === 'connected' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 bg-gradient-to-b from-black/55 via-transparent to-black/70 pointer-events-none"
        />
      )}

      {/* Top Peer Info + Optional Permission Warning Pill */}
      <div className="relative z-10 space-y-2.5 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between">
          <div className="folio-glass-pill px-3 py-1.5 rounded-full text-[11px] font-semibold text-black dark:text-white flex items-center gap-1.5">
            {isVideo ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
            <span>{isVideo ? 'Folio Video' : 'Folio Audio'}</span>
          </div>

          <span className="text-xs font-mono tabular-nums text-white/80 bg-black/35 px-3 py-1 rounded-full">
            {statusText}
          </span>
        </div>

        {call.mediaWarning && !isIncoming && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => void call.retryMedia()}
              className="bg-white/12 hover:bg-white/20 border border-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full text-[11px] text-white/90 flex items-center gap-2 transition-colors active:scale-95"
            >
              <span>{call.mediaWarning}</span>
              <span className="inline-flex items-center gap-1 text-yellow-300 font-semibold">
                <RefreshCw className="w-3 h-3" />
                Retry
              </span>
            </button>
          </div>
        )}
      </div>

      {(!isVideo || !hasRemoteVideo || call.callState !== 'connected') && (
        <div className="relative z-10 flex flex-col items-center justify-center text-center gap-4 my-auto">
          <div className="relative">
            <div
              className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center text-3xl sm:text-4xl font-semibold text-white ring-4 ring-white/20 shadow-2xl ${
                call.callState === 'incoming' || call.callState === 'outgoing'
                  ? 'animate-pulse'
                  : ''
              }`}
              style={{ backgroundColor: peer?.avatarColor || '#27272A' }}
            >
              {(peer?.displayName || 'F').slice(0, 1).toUpperCase()}
            </div>
            {isPeerOnline && (
              <span
                aria-label="Online"
                className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-yellow-400 ring-2 ring-neutral-950"
              />
            )}
          </div>
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">
              {peer?.displayName || 'Reader'}
            </h2>
            {peer?.handle && (
              <p className="text-xs font-mono text-white/65">@{peer.handle}</p>
            )}
            <p className="text-xs text-white/75 pt-1">{statusText}</p>
          </div>
        </div>
      )}

      {isVideo && hasLocalVideo && (
        <div className="fixed right-4 bottom-28 sm:right-6 sm:bottom-32 z-20 w-24 h-34 sm:w-28 sm:h-40 rounded-2xl overflow-hidden border border-white/25 shadow-2xl bg-black">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover scale-x-[-1]"
          />
        </div>
      )}

      <div className="relative z-10 pb-[max(1rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-4">
        {isIncoming ? (
          <>
            <button
              type="button"
              onClick={() => void call.declineCall()}
              aria-label="Decline call"
              className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shadow-xl active:scale-95 transition-transform"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={() => void call.acceptCall()}
              aria-label="Accept call"
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-xl active:scale-95 transition-transform"
            >
              {isVideo ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
            </button>
          </>
        ) : (
          <div className="folio-glass rounded-full px-4 py-2.5 flex items-center gap-3">
            <button
              type="button"
              onClick={call.toggleMic}
              aria-label={call.micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                call.micMuted
                  ? 'bg-white text-black'
                  : 'bg-black/35 text-white hover:bg-black/50'
              }`}
            >
              {call.micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isVideo && (
              <button
                type="button"
                onClick={call.toggleCam}
                aria-label={call.camMuted ? 'Turn camera on' : 'Turn camera off'}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                  call.camMuted
                    ? 'bg-white text-black'
                    : 'bg-black/35 text-white hover:bg-black/50'
                }`}
              >
                {call.camMuted ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => void call.endCall()}
              aria-label="End call"
              className="w-12 h-12 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
