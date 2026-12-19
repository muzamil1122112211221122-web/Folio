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

function buildIceConfiguration(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  const turnUrlsRaw = String(import.meta.env.VITE_TURN_URLS || '').trim();
  if (turnUrlsRaw) {
    const urls = turnUrlsRaw
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const turnEntry: RTCIceServer = { urls };
      const username = String(import.meta.env.VITE_TURN_USERNAME || '').trim();
      const credential = String(import.meta.env.VITE_TURN_CREDENTIAL || '').trim();
      if (username) turnEntry.username = username;
      if (credential) turnEntry.credential = credential;
      iceServers.push(turnEntry);
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

const ICE_SERVERS: RTCConfiguration = buildIceConfiguration();
const RING_TIMEOUT_MS = 45_000;
const DISCONNECT_GRACE_MS = 8_000;
const OUTBOUND_IDLE_CLEANUP_MS = 30_000;

function callChannelName(uid: string): string {
  return `folio_calls_inbox_${uid}`;
}

interface OutboundEntry {
  channel: RealtimeChannel;
  ready: Promise<void>;
  idleTimer: number | null;
}

const outboundChannels = new Map<string, OutboundEntry>();

function releaseOutboundChannel(targetUid: string, immediate = false): void {
  const entry = outboundChannels.get(targetUid);
  if (!entry) return;
  if (entry.idleTimer !== null) {
    window.clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  const destroy = () => {
    if (outboundChannels.get(targetUid) !== entry) return;
    outboundChannels.delete(targetUid);
    void supabase.removeChannel(entry.channel);
  };
  if (immediate) {
    destroy();
  } else {
    entry.idleTimer = window.setTimeout(destroy, OUTBOUND_IDLE_CLEANUP_MS);
  }
}

function getOrCreateOutboundEntry(targetUid: string): OutboundEntry {
  const existing = outboundChannels.get(targetUid);
  if (existing) {
    const state = (existing.channel as unknown as { state?: string }).state;
    if (state !== 'closed' && state !== 'errored') {
      if (existing.idleTimer !== null) {
        window.clearTimeout(existing.idleTimer);
        existing.idleTimer = null;
      }
      return existing;
    }
    releaseOutboundChannel(targetUid, true);
  }

  const channel = supabase.channel(callChannelName(targetUid));
  const ready = new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' || status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        finish();
      }
    });
    window.setTimeout(finish, 2500);
  });

  const entry: OutboundEntry = { channel, ready, idleTimer: null };
  outboundChannels.set(targetUid, entry);
  return entry;
}

function clearOutboundChannels(): void {
  for (const [uid] of outboundChannels) {
    releaseOutboundChannel(uid, true);
  }
}

async function sendToUserInbox(
  targetUid: string,
  event: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  if (!targetUid) return false;
  const entry = getOrCreateOutboundEntry(targetUid);
  await entry.ready;
  try {
    const res = await entry.channel.send({ type: 'broadcast', event, payload });
    return res === 'ok';
  } catch {
    return false;
  } finally {
    // Keep the channel warm briefly to reuse across rapid ICE candidates
    releaseOutboundChannel(targetUid, false);
  }
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      // Ignore
    }
  });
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
  const disconnectTimeoutRef = useRef<number | null>(null);
  const iceRestartAttemptedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const ringStopRef = useRef<(() => void) | null>(null);
  const ringKindRef = useRef<'outgoing' | 'incoming' | null>(null);

  soundEnabledRef.current = soundEnabled;
  callStateRef.current = callState;
  callModeRef.current = callMode;
  remotePeerRef.current = remotePeer;

  const clearRingTimeout = useCallback(() => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  }, []);

  const clearDisconnectTimeout = useCallback(() => {
    if (disconnectTimeoutRef.current !== null) {
      window.clearTimeout(disconnectTimeoutRef.current);
      disconnectTimeoutRef.current = null;
    }
  }, []);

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
    clearRingTimeout();
    clearDisconnectTimeout();
    iceRestartAttemptedRef.current = false;

    const peerUid = remotePeerRef.current?.uid;
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCamMuted(false);
    setDurationSec(0);
    setMediaWarning(null);
    bufferedIceRef.current = [];
    pendingOfferRef.current = null;
    callIdRef.current = null;
    if (peerUid) {
      releaseOutboundChannel(peerUid, false);
    }
  }, [syncRingAudio, clearRingTimeout, clearDisconnectTimeout]);

  const resetToIdle = useCallback(() => {
    cleanupMediaAndPc();
    remotePeerRef.current = null;
    callStateRef.current = 'idle';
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
      iceRestartAttemptedRef.current = false;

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

      const markConnected = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        clearRingTimeout();
        clearDisconnectTimeout();
        iceRestartAttemptedRef.current = false;
        syncRingAudio(null);
        callStateRef.current = 'connected';
        setCallState('connected');
      };

      const handleDisconnectGrace = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        if (disconnectTimeoutRef.current !== null) return;

        // Attempt a single silent ICE restart for transient network switches
        if (!iceRestartAttemptedRef.current && profile?.uid && pc.signalingState === 'stable') {
          iceRestartAttemptedRef.current = true;
          try {
            if (isOfferer) {
              if (typeof pc.restartIce === 'function') {
                pc.restartIce();
              }
              void pc
                .createOffer({ iceRestart: true })
                .then(async (offer) => {
                  if (callIdRef.current !== callId || pcRef.current !== pc) return;
                  await pc.setLocalDescription(offer);
                  if (callIdRef.current !== callId || pcRef.current !== pc) return;
                  await sendToUserInbox(targetUid, 'call_renegotiate', {
                    callId,
                    fromUid: profile.uid,
                    sdp: pc.localDescription?.toJSON() || offer,
                  });
                })
                .catch(() => {});
            } else {
              // Answerer asks offerer to issue a fresh ICE-restart offer
              void sendToUserInbox(targetUid, 'call_ice_restart_request', {
                callId,
                fromUid: profile.uid,
              });
            }
          } catch {
            // Grace timer below handles hard disconnect fallback
          }
        }

        disconnectTimeoutRef.current = window.setTimeout(() => {
          disconnectTimeoutRef.current = null;
          if (callIdRef.current !== callId || pcRef.current !== pc) return;
          if (
            pc.connectionState === 'disconnected' ||
            pc.connectionState === 'failed' ||
            pc.iceConnectionState === 'disconnected' ||
            pc.iceConnectionState === 'failed'
          ) {
            void sendToUserInbox(targetUid, 'call_end', {
              callId,
              fromUid: profile?.uid,
              reason: 'lost',
            });
            setErrorMsg('Connection lost.');
            resetToIdle();
          }
        }, DISCONNECT_GRACE_MS);
      };

      pc.ontrack = (ev) => {
        if (ev.streams && ev.streams[0]) {
          setRemoteStream(new MediaStream(ev.streams[0].getTracks()));
        } else {
          incomingMedia.addTrack(ev.track);
          setRemoteStream(new MediaStream(incomingMedia.getTracks()));
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && callIdRef.current === callId) {
          void sendToUserInbox(targetUid, 'call_ice', {
            callId,
            fromUid: profile?.uid,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        const st = pc.connectionState;
        if (st === 'connected') {
          markConnected();
        } else if (st === 'disconnected') {
          handleDisconnectGrace();
        } else if (st === 'failed') {
          if (!iceRestartAttemptedRef.current) {
            handleDisconnectGrace();
          } else {
            void sendToUserInbox(targetUid, 'call_end', {
              callId,
              fromUid: profile?.uid,
              reason: 'failed',
            });
            setErrorMsg('Call connection failed.');
            resetToIdle();
          }
        } else if (st === 'closed') {
          resetToIdle();
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        const ist = pc.iceConnectionState;
        if (ist === 'connected' || ist === 'completed') {
          markConnected();
        } else if (ist === 'disconnected') {
          handleDisconnectGrace();
        } else if (ist === 'failed') {
          if (!iceRestartAttemptedRef.current) {
            handleDisconnectGrace();
          } else {
            setErrorMsg('Call connection failed.');
            resetToIdle();
          }
        }
      };

      return pc;
    },
    [resetToIdle, clearRingTimeout, clearDisconnectTimeout, syncRingAudio, profile?.uid]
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
        if (
          !p?.callId ||
          !p?.fromPeer?.uid ||
          !p?.sdp ||
          p.sdp.type !== 'offer' ||
          p.fromPeer.uid === myUid
        ) {
          return;
        }

        if (callStateRef.current !== 'idle') {
          void sendToUserInbox(p.fromPeer.uid, 'call_busy', {
            callId: p.callId,
            fromUid: myUid,
          });
          return;
        }

        const incomingCallId = p.callId;
        callIdRef.current = incomingCallId;
        bufferedIceRef.current = [];
        pendingOfferRef.current = {
          callId: incomingCallId,
          mode: p.mode === 'video' ? 'video' : 'audio',
          fromPeer: p.fromPeer,
          sdp: p.sdp,
        };
        remotePeerRef.current = p.fromPeer;
        callStateRef.current = 'incoming';
        setCallMode(p.mode === 'video' ? 'video' : 'audio');
        setRemotePeer(p.fromPeer);
        setCallState('incoming');
        setErrorMsg(null);
        void fetchProfileMeta(p.fromPeer.uid);

        // Auto-stop ringing if caller disappears without sending call_end
        clearRingTimeout();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (callIdRef.current === incomingCallId && callStateRef.current === 'incoming') {
            resetToIdle();
          }
        }, RING_TIMEOUT_MS);
      })
      .on('broadcast', { event: 'call_answer' }, async ({ payload }) => {
        const p = payload as { callId?: string; fromUid?: string; sdp?: RTCSessionDescriptionInit };
        const pc = pcRef.current;
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current || !p.sdp || !pc) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        if (pc.signalingState !== 'have-local-offer') return;

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
          for (const cand of bufferedIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          bufferedIceRef.current = [];
          clearRingTimeout();
          syncRingAudio(null);
          // Only move to connecting until WebRTC actually establishes media connection
          if (
            pc.connectionState === 'connected' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed'
          ) {
            callStateRef.current = 'connected';
            setCallState('connected');
          } else if (callStateRef.current !== 'connected') {
            callStateRef.current = 'connecting';
            setCallState('connecting');
          }
        } catch {
          setErrorMsg('Call connection failed.');
          resetToIdle();
        }
      })
      .on('broadcast', { event: 'call_ice_restart_request' }, async ({ payload }) => {
        const p = payload as { callId?: string; fromUid?: string };
        const pc = pcRef.current;
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current || !pc || !expectedPeer) return;
        if (p.fromUid && p.fromUid !== expectedPeer) return;
        if (pc.signalingState !== 'stable') return;
        try {
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
          const offer = await pc.createOffer({ iceRestart: true });
          if (callIdRef.current !== p.callId || pcRef.current !== pc) return;
          await pc.setLocalDescription(offer);
          if (callIdRef.current !== p.callId || pcRef.current !== pc) return;
          await sendToUserInbox(expectedPeer, 'call_renegotiate', {
            callId: p.callId,
            fromUid: myUid,
            sdp: pc.localDescription?.toJSON() || offer,
          });
        } catch {
          // Ignore transient restart error
        }
      })
      .on('broadcast', { event: 'call_renegotiate' }, async ({ payload }) => {
        const p = payload as { callId?: string; sdp?: RTCSessionDescriptionInit; fromUid?: string };
        const pc = pcRef.current;
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current || !p.sdp || !pc) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        try {
          // Handle glare cleanly by rolling back any colliding local offer
          if (pc.signalingState !== 'stable') {
            await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          }
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
          for (const cand of bufferedIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          bufferedIceRef.current = [];
          const answer = await pc.createAnswer();
          if (callIdRef.current !== p.callId || pcRef.current !== pc) return;
          await pc.setLocalDescription(answer);
          const targetUid = expectedPeer || p.fromUid;
          if (targetUid) {
            await sendToUserInbox(targetUid, 'call_answer', {
              callId: p.callId,
              fromUid: myUid,
              sdp: pc.localDescription?.toJSON() || answer,
            });
          }
        } catch {
          // Ignore transient renegotiation conflict
        }
      })
      .on('broadcast', { event: 'call_ice' }, async ({ payload }) => {
        const p = payload as { callId?: string; fromUid?: string; candidate?: RTCIceCandidateInit };
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current || !p.candidate) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate)).catch(() => {});
        } else {
          bufferedIceRef.current.push(p.candidate);
        }
      })
      .on('broadcast', { event: 'call_end' }, ({ payload }) => {
        const p = payload as { callId?: string; fromUid?: string; reason?: string };
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        if (p.reason === 'declined') {
          setErrorMsg('Call declined.');
        } else if (p.reason === 'lost') {
          setErrorMsg('Connection lost.');
        }
        resetToIdle();
      })
      .on('broadcast', { event: 'call_busy' }, ({ payload }) => {
        const p = payload as { callId?: string; fromUid?: string };
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        setErrorMsg('User is on another call.');
        resetToIdle();
      });

    channel.subscribe();

    return () => {
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
      clearOutboundChannels();
      resetToIdle();
    };
  }, [profile?.uid, resetToIdle, clearRingTimeout, syncRingAudio]);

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
      remotePeerRef.current = peer;
      callStateRef.current = 'outgoing';
      setCallMode(mode);
      setRemotePeer(peer);
      setCallState('outgoing');
      void fetchProfileMeta(peer.uid);

      try {
        const acquired = await acquireMedia(mode);

        // Guard against user cancelling while waiting for mic/camera permission
        if (callIdRef.current !== callId || callStateRef.current !== 'outgoing') {
          stopMediaStream(acquired.stream);
          return;
        }

        resumeActiveCallRingSound();
        localStreamRef.current = acquired.stream;
        setLocalStream(acquired.stream);
        setMediaWarning(acquired.warning);
        if (!acquired.hasAudio) setMicMuted(true);
        if (mode === 'video' && !acquired.hasVideo) setCamMuted(true);

        const pc = createPeerConnection(peer.uid, callId, acquired.stream, mode, true);
        const offer = await pc.createOffer();
        if (callIdRef.current !== callId || pcRef.current !== pc) {
          return;
        }
        await pc.setLocalDescription(offer);
        if (callIdRef.current !== callId || pcRef.current !== pc) {
          return;
        }

        const sent = await sendToUserInbox(peer.uid, 'call_offer', {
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

        if (!sent) {
          if (callIdRef.current === callId) {
            setErrorMsg('Could not reach user. Please try again.');
            resetToIdle();
          }
          return;
        }

        clearRingTimeout();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (callIdRef.current === callId && callStateRef.current === 'outgoing') {
            setErrorMsg('No answer.');
            void sendToUserInbox(peer.uid, 'call_end', {
              callId,
              fromUid: profile.uid,
              reason: 'missed',
            });
            resetToIdle();
          }
        }, RING_TIMEOUT_MS);
      } catch (err) {
        if (callIdRef.current === callId) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Could not place call right now.'
          );
          resetToIdle();
        }
      }
    },
    [profile, acquireMedia, createPeerConnection, resetToIdle, syncRingAudio, clearRingTimeout]
  );

  const acceptCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    if (!pending) return;
    const activeCallId = pending.callId;
    clearRingTimeout();
    unlockCallAudio();
    syncRingAudio(null);
    callStateRef.current = 'connecting';
    setCallState('connecting');
    setErrorMsg(null);
    setMediaWarning(null);
    try {
      const acquired = await acquireMedia(pending.mode);

      // Guard against caller ending or user cancelling while mic/cam prompt was open
      if (callIdRef.current !== activeCallId || callStateRef.current !== 'connecting') {
        stopMediaStream(acquired.stream);
        return;
      }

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
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;

      for (const cand of bufferedIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      bufferedIceRef.current = [];

      const answer = await pc.createAnswer();
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;
      await pc.setLocalDescription(answer);
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;

      const answerSent = await sendToUserInbox(pending.fromPeer.uid, 'call_answer', {
        callId: pending.callId,
        fromUid: profile?.uid,
        sdp: pc.localDescription?.toJSON() || answer,
      });

      if (!answerSent) {
        throw new Error('Could not reach caller.');
      }

      // Only transition to connected once WebRTC connection state reports connected/completed
      if (
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        callStateRef.current = 'connected';
        setCallState('connected');
      }
    } catch (err) {
      if (callIdRef.current === activeCallId) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not connect call.'
        );
        await sendToUserInbox(pending.fromPeer.uid, 'call_end', {
          callId: pending.callId,
          fromUid: profile?.uid,
          reason: 'error',
        });
        resetToIdle();
      }
    }
  }, [acquireMedia, createPeerConnection, resetToIdle, syncRingAudio, clearRingTimeout, profile?.uid]);

  const retryMedia = useCallback(async () => {
    const pc = pcRef.current;
    const callId = callIdRef.current;
    const peerUid = remotePeerRef.current?.uid;
    if (!pc || !callId || !peerUid || !profile) return;

    const acquired = await acquireMedia(callModeRef.current);
    if (callIdRef.current !== callId || pcRef.current !== pc) {
      stopMediaStream(acquired.stream);
      return;
    }
    setMediaWarning(acquired.warning);
    if (!acquired.hasAudio && !acquired.hasVideo) {
      return;
    }

    stopMediaStream(localStreamRef.current);
    localStreamRef.current = acquired.stream;
    setLocalStream(acquired.stream);
    setMicMuted(!acquired.hasAudio);
    setCamMuted(callModeRef.current === 'video' ? !acquired.hasVideo : false);

    let needsRenegotiate = false;
    const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
    for (const track of acquired.stream.getTracks()) {
      const existingByTrack = pc.getSenders().find((s) => s.track?.kind === track.kind);
      const existingByTransceiver = transceivers.find(
        (t) => t.receiver?.track?.kind === track.kind
      );
      const sender = existingByTrack || existingByTransceiver?.sender;
      if (sender) {
        await sender.replaceTrack(track);
        if (existingByTransceiver && existingByTransceiver.direction === 'recvonly') {
          existingByTransceiver.direction = 'sendrecv';
          needsRenegotiate = true;
        }
      } else {
        pc.addTrack(track, acquired.stream);
        needsRenegotiate = true;
      }
    }

    if (callIdRef.current !== callId || pcRef.current !== pc) return;

    if (needsRenegotiate && pc.signalingState === 'stable') {
      try {
        const offer = await pc.createOffer();
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        await pc.setLocalDescription(offer);
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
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
    resetToIdle();
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', {
        callId,
        fromUid: profile?.uid,
        reason: 'declined',
      });
    }
  }, [resetToIdle, profile?.uid]);

  const endCall = useCallback(async () => {
    const targetUid = remotePeerRef.current?.uid;
    const callId = callIdRef.current;
    resetToIdle();
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', {
        callId,
        fromUid: profile?.uid,
        reason: 'ended',
      });
    }
  }, [resetToIdle, profile?.uid]);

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
