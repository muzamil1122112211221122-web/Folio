import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { fetchProfileMeta } from './social';
import {
  resumeActiveCallRingSound,
  startIncomingRingtoneSound,
  startOutgoingRingbackSound,
  unlockCallAudio,
} from '../utils/sound';
import type { HandleProfile, UserProfile } from '../types/social';

export type CallMode = 'audio' | 'video';
export type CallState = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function callChannelName(uid: string): string {
  return `folio_calls_inbox_${uid}`;
}

async function sendToUserInbox(
  targetUid: string,
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ch = supabase.channel(callChannelName(targetUid));
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') finish();
    });
    window.setTimeout(finish, 2000);
  });
  try {
    await ch.send({ type: 'broadcast', event, payload });
  } finally {
    window.setTimeout(() => {
      void supabase.removeChannel(ch);
    }, 500);
  }
}

interface AcquiredMediaResult {
  stream: MediaStream;
  hasAudio: boolean;
  hasVideo: boolean;
  warning: string | null;
}

export interface CallController {
  callState: CallState;
  callMode: CallMode;
  remotePeer: HandleProfile | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  camMuted: boolean;
  durationSec: number;
  errorMsg: string | null;
  mediaWarning: string | null;
  startCall: (peer: HandleProfile, mode: CallMode) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMic: () => void;
  toggleCam: () => void;
  retryMedia: () => Promise<void>;
  clearError: () => void;
}

export function useCallManager(profile: UserProfile | null, soundEnabled: boolean): CallController {
  const [callState, setCallState] = useState<CallState>('idle');
  const [callMode, setCallMode] = useState<CallMode>('audio');
  const [remotePeer, setRemotePeer] = useState<HandleProfile | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef<string | null>(null);
  const callStateRef = useRef<CallState>('idle');
  const callModeRef = useRef<CallMode>('audio');
  const remotePeerRef = useRef<HandleProfile | null>(null);
  const pendingOfferRef = useRef<{
    callId: string;
    mode: CallMode;
    fromPeer: HandleProfile;
    sdp: RTCSessionDescriptionInit;
  } | null>(null);
  const bufferedIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimeoutRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const ringStopRef = useRef<(() => void) | null>(null);
  const ringKindRef = useRef<'outgoing' | 'incoming' | null>(null);

  soundEnabledRef.current = soundEnabled;
  callStateRef.current = callState;
  callModeRef.current = callMode;
  remotePeerRef.current = remotePeer;

  const syncRingAudio = useCallback((kind: 'outgoing' | 'incoming' | null) => {
    const effectiveKind = soundEnabledRef.current ? kind : null;
    if (effectiveKind === ringKindRef.current && (effectiveKind === null || ringStopRef.current)) {
      return;
    }
    if (ringStopRef.current) {
      ringStopRef.current();
      ringStopRef.current = null;
    }
    ringKindRef.current = effectiveKind;
    if (effectiveKind === 'outgoing') {
      ringStopRef.current = startOutgoingRingbackSound(true);
    } else if (effectiveKind === 'incoming') {
      ringStopRef.current = startIncomingRingtoneSound(true);
    }
  }, []);

  const cleanupMediaAndPc = useCallback(() => {
    syncRingAudio(null);
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCamMuted(false);
    setDurationSec(0);
    setMediaWarning(null);
    bufferedIceRef.current = [];
    pendingOfferRef.current = null;
    callIdRef.current = null;
  }, [syncRingAudio]);

  const resetToIdle = useCallback(() => {
    cleanupMediaAndPc();
    setRemotePeer(null);
    setCallState('idle');
  }, [cleanupMediaAndPc]);

  const acquireMedia = useCallback(async (mode: CallMode): Promise<AcquiredMediaResult> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        stream: new MediaStream(),
        hasAudio: false,
        hasVideo: false,
        warning: 'Browser blocked mic/camera access · Listen-only mode',
      };
    }

    if (mode === 'video') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: { facingMode: 'user' },
        });
        return {
          stream,
          hasAudio: stream.getAudioTracks().length > 0,
          hasVideo: stream.getVideoTracks().length > 0,
          warning: null,
        };
      } catch {
        // Camera might be missing or denied; try audio-only
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          return {
            stream: audioStream,
            hasAudio: audioStream.getAudioTracks().length > 0,
            hasVideo: false,
            warning: 'Camera permission unavailable · Audio-only mode',
          };
        } catch {
          return {
            stream: new MediaStream(),
            hasAudio: false,
            hasVideo: false,
            warning: 'Mic & camera access blocked · Listen-only mode',
          };
        }
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      return {
        stream,
        hasAudio: stream.getAudioTracks().length > 0,
        hasVideo: false,
        warning: null,
      };
    } catch {
      return {
        stream: new MediaStream(),
        hasAudio: false,
        hasVideo: false,
        warning: 'Microphone access blocked · Listen-only mode',
      };
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetUid: string, callId: string, stream: MediaStream, mode: CallMode, isOfferer: boolean) => {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;

      const audioTracks = stream.getAudioTracks();
      const videoTracks = stream.getVideoTracks();

      audioTracks.forEach((track) => pc.addTrack(track, stream));
      videoTracks.forEach((track) => pc.addTrack(track, stream));

      // Ensure SDP always supports receiving remote media even when local mic/cam is unavailable
      if (isOfferer) {
        if (audioTracks.length === 0) {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }
        if (mode === 'video' && videoTracks.length === 0) {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      const incomingMedia = new MediaStream();
      setRemoteStream(incomingMedia);

      pc.ontrack = (ev) => {
        if (ev.streams && ev.streams[0]) {
          setRemoteStream(new MediaStream(ev.streams[0].getTracks()));
        } else {
          incomingMedia.addTrack(ev.track);
          setRemoteStream(new MediaStream(incomingMedia.getTracks()));
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendToUserInbox(targetUid, 'call_ice', {
            callId,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState('connected');
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
        } else if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'closed'
        ) {
          resetToIdle();
        }
      };

      return pc;
    },
    [resetToIdle]
  );

  // Outgoing ringback & incoming ringtone while ringing
  useEffect(() => {
    if (!soundEnabled) {
      syncRingAudio(null);
      return;
    }
    if (callState === 'outgoing') {
      syncRingAudio('outgoing');
      return;
    }
    if (callState === 'incoming') {
      syncRingAudio('incoming');
      return;
    }
    syncRingAudio(null);
  }, [callState, soundEnabled, syncRingAudio]);

  useEffect(() => {
    return () => {
      syncRingAudio(null);
    };
  }, [syncRingAudio]);

  // Connected duration timer
  useEffect(() => {
    if (callState !== 'connected') return;
    setDurationSec(0);
    const id = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  // Subscribe to own call signaling inbox
  useEffect(() => {
    if (!profile?.uid) return;
    const myUid = profile.uid;
    let channel: RealtimeChannel | null = supabase
      .channel(callChannelName(myUid))
      .on('broadcast', { event: 'call_offer' }, ({ payload }) => {
        const p = payload as {
          callId?: string;
          mode?: CallMode;
          fromPeer?: HandleProfile;
          sdp?: RTCSessionDescriptionInit;
        };
        if (!p?.callId || !p?.fromPeer || !p?.sdp || p.fromPeer.uid === myUid) return;

        if (callStateRef.current !== 'idle') {
          void sendToUserInbox(p.fromPeer.uid, 'call_busy', { callId: p.callId });
          return;
        }

        callIdRef.current = p.callId;
        bufferedIceRef.current = [];
        pendingOfferRef.current = {
          callId: p.callId,
          mode: p.mode === 'video' ? 'video' : 'audio',
          fromPeer: p.fromPeer,
          sdp: p.sdp,
        };
        setCallMode(p.mode === 'video' ? 'video' : 'audio');
        setRemotePeer(p.fromPeer);
        setCallState('incoming');
        setErrorMsg(null);
        void fetchProfileMeta(p.fromPeer.uid);
      })
      .on('broadcast', { event: 'call_answer' }, async ({ payload }) => {
        const p = payload as { callId?: string; sdp?: RTCSessionDescriptionInit };
        if (!p?.callId || p.callId !== callIdRef.current || !p.sdp || !pcRef.current) return;
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
          for (const cand of bufferedIceRef.current) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          bufferedIceRef.current = [];
          setCallState('connected');
        } catch {
          setErrorMsg('Call connection failed.');
          resetToIdle();
        }
      })
      .on('broadcast', { event: 'call_renegotiate' }, async ({ payload }) => {
        const p = payload as { callId?: string; sdp?: RTCSessionDescriptionInit; fromUid?: string };
        if (!p?.callId || p.callId !== callIdRef.current || !p.sdp || !pcRef.current) return;
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
          const answer = await pcRef.current.createAnswer();
          await pcRef.current.setLocalDescription(answer);
          const targetUid = p.fromUid || remotePeerRef.current?.uid;
          if (targetUid) {
            await sendToUserInbox(targetUid, 'call_answer', {
              callId: p.callId,
              sdp: pcRef.current.localDescription?.toJSON() || answer,
            });
          }
        } catch {
          // Ignore renegotiation conflict
        }
      })
      .on('broadcast', { event: 'call_ice' }, async ({ payload }) => {
        const p = payload as { callId?: string; candidate?: RTCIceCandidateInit };
        if (!p?.callId || p.callId !== callIdRef.current || !p.candidate) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate)).catch(() => {});
        } else {
          bufferedIceRef.current.push(p.candidate);
        }
      })
      .on('broadcast', { event: 'call_end' }, ({ payload }) => {
        const p = payload as { callId?: string; reason?: string };
        if (!p?.callId || p.callId !== callIdRef.current) return;
        if (p.reason === 'declined') {
          setErrorMsg('Call declined.');
        }
        resetToIdle();
      })
      .on('broadcast', { event: 'call_busy' }, ({ payload }) => {
        const p = payload as { callId?: string };
        if (!p?.callId || p.callId !== callIdRef.current) return;
        setErrorMsg('User is on another call.');
        resetToIdle();
      });

    channel.subscribe();

    return () => {
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
      resetToIdle();
    };
  }, [profile?.uid, resetToIdle]);

  const startCall = useCallback(
    async (peer: HandleProfile, mode: CallMode) => {
      if (!profile || peer.uid === profile.uid || callStateRef.current !== 'idle') return;
      unlockCallAudio(true);
      syncRingAudio('outgoing');
      setErrorMsg(null);
      setMediaWarning(null);
      const callId = `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      callIdRef.current = callId;
      bufferedIceRef.current = [];
      setCallMode(mode);
      setRemotePeer(peer);
      callStateRef.current = 'outgoing';
      setCallState('outgoing');
      void fetchProfileMeta(peer.uid);

      try {
        const acquired = await acquireMedia(mode);
        if (callStateRef.current === 'outgoing' && callIdRef.current === callId) {
          resumeActiveCallRingSound();
        }
        localStreamRef.current = acquired.stream;
        setLocalStream(acquired.stream);
        setMediaWarning(acquired.warning);
        if (!acquired.hasAudio) setMicMuted(true);
        if (mode === 'video' && !acquired.hasVideo) setCamMuted(true);

        const pc = createPeerConnection(peer.uid, callId, acquired.stream, mode, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await sendToUserInbox(peer.uid, 'call_offer', {
          callId,
          mode,
          fromPeer: {
            uid: profile.uid,
            handle: profile.handle,
            displayName: profile.displayName,
            avatarColor: profile.avatarColor,
            avatarUrl: profile.avatarUrl || '',
            pronouns: profile.pronouns || '',
            bio: profile.bio || '',
          },
          sdp: pc.localDescription?.toJSON() || offer,
        });

        ringTimeoutRef.current = window.setTimeout(() => {
          if (callIdRef.current === callId && callStateRef.current === 'outgoing') {
            setErrorMsg('No answer.');
            void sendToUserInbox(peer.uid, 'call_end', { callId, reason: 'missed' });
            resetToIdle();
          }
        }, 45_000);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not place call right now.'
        );
        resetToIdle();
      }
    },
    [profile, acquireMedia, createPeerConnection, resetToIdle, syncRingAudio]
  );

  const acceptCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    if (!pending) return;
    unlockCallAudio();
    syncRingAudio(null);
    setCallState('connecting');
    setErrorMsg(null);
    setMediaWarning(null);
    try {
      const acquired = await acquireMedia(pending.mode);
      localStreamRef.current = acquired.stream;
      setLocalStream(acquired.stream);
      setMediaWarning(acquired.warning);
      if (!acquired.hasAudio) setMicMuted(true);
      if (pending.mode === 'video' && !acquired.hasVideo) setCamMuted(true);

      const pc = createPeerConnection(
        pending.fromPeer.uid,
        pending.callId,
        acquired.stream,
        pending.mode,
        false
      );
      await pc.setRemoteDescription(new RTCSessionDescription(pending.sdp));
      for (const cand of bufferedIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      bufferedIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendToUserInbox(pending.fromPeer.uid, 'call_answer', {
        callId: pending.callId,
        sdp: pc.localDescription?.toJSON() || answer,
      });
      setCallState('connected');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not connect call.'
      );
      await sendToUserInbox(pending.fromPeer.uid, 'call_end', {
        callId: pending.callId,
        reason: 'error',
      });
      resetToIdle();
    }
  }, [acquireMedia, createPeerConnection, resetToIdle]);

  const retryMedia = useCallback(async () => {
    const pc = pcRef.current;
    const callId = callIdRef.current;
    const peerUid = remotePeerRef.current?.uid;
    if (!pc || !callId || !peerUid || !profile) return;

    const acquired = await acquireMedia(callModeRef.current);
    setMediaWarning(acquired.warning);
    if (!acquired.hasAudio && !acquired.hasVideo) {
      return;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
    }
    localStreamRef.current = acquired.stream;
    setLocalStream(acquired.stream);
    setMicMuted(!acquired.hasAudio);
    setCamMuted(callModeRef.current === 'video' ? !acquired.hasVideo : false);

    let needsRenegotiate = false;
    for (const track of acquired.stream.getTracks()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
      if (sender) {
        await sender.replaceTrack(track);
      } else {
        pc.addTrack(track, acquired.stream);
        needsRenegotiate = true;
      }
    }

    if (needsRenegotiate) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendToUserInbox(peerUid, 'call_renegotiate', {
          callId,
          fromUid: profile.uid,
          sdp: pc.localDescription?.toJSON() || offer,
        });
      } catch {
        // Ignore renegotiation error
      }
    }
  }, [acquireMedia, profile]);

  const declineCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    const targetUid = pending?.fromPeer.uid || remotePeerRef.current?.uid;
    const callId = pending?.callId || callIdRef.current;
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', { callId, reason: 'declined' });
    }
    resetToIdle();
  }, [resetToIdle]);

  const endCall = useCallback(async () => {
    const targetUid = remotePeerRef.current?.uid;
    const callId = callIdRef.current;
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', { callId, reason: 'ended' });
    }
    resetToIdle();
  }, [resetToIdle]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      void retryMedia();
      return;
    }
    setMicMuted((prev) => {
      const next = !prev;
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, [retryMedia]);

  const toggleCam = useCallback(() => {
    const stream = localStreamRef.current;
    const videoTracks = stream ? stream.getVideoTracks() : [];
    if (!stream || videoTracks.length === 0 || videoTracks.every((t) => t.readyState === 'ended')) {
      void retryMedia();
      return;
    }
    setCamMuted((prev) => {
      const next = !prev;
      videoTracks.forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, [retryMedia]);

  const clearError = useCallback(() => setErrorMsg(null), []);

  return {
    callState,
    callMode,
    remotePeer,
    localStream,
    remoteStream,
    micMuted,
    camMuted,
    durationSec,
    errorMsg,
    mediaWarning,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMic,
    toggleCam,
    retryMedia,
    clearError,
  };
}
