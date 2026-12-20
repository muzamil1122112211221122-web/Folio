import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { fetchProfileMeta, sendChatMessage } from './social';
import { encodeCallMessageText, type CallLogStatusType } from './media';
import {
  resumeActiveCallRingSound,
  startIncomingRingtoneSound,
  startOutgoingRingbackSound,
  unlockCallAudio,
} from '../utils/sound';
import type { HandleProfile, UserProfile } from '../types/social';

export type CallMode = 'audio' | 'video';
export type CallState = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

function parseTurnUrls(raw: string): string[] {
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!cleaned) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of cleaned.split(/[\s,;]+/)) {
    const url = part.trim().replace(/^['"]|['"]$/g, '');
    if (!url || seen.has(url)) continue;
    if (/^(?:turns?|stuns?):/i.test(url)) {
      seen.add(url);
      out.push(url);
    }
  }
  return out;
}

function buildIceConfiguration(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnUrlsRaw = String(import.meta.env.VITE_TURN_URLS || '');
  const turnUrls = parseTurnUrls(turnUrlsRaw);
  if (turnUrls.length > 0) {
    const username = String(import.meta.env.VITE_TURN_USERNAME || '').trim().replace(/^['"]|['"]$/g, '');
    const credential = String(import.meta.env.VITE_TURN_CREDENTIAL || '').trim().replace(/^['"]|['"]$/g, '');
    const turnEntry: RTCIceServer = { urls: turnUrls };
    if (username) turnEntry.username = username;
    if (credential) turnEntry.credential = credential;
    iceServers.push(turnEntry);
  }

  return {
    iceServers,
    iceCandidatePoolSize: 2,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
}

/**
 * Safely tunes the Opus SDP parameters for clean mono voice calls over TURN/Metered:
 * - Forces mono (stereo=0;sprop-stereo=0) to avoid phase combing & feedback loops
 * - Enables DTX (usedtx=1) to stop transmitting silence/room hiss loops
 * - Enables in-band FEC (useinbandfec=1) to eliminate stutter/repetition on packet loss
 * - Locks 20ms packetization (ptime=20;minptime=20) so TURN relays don't choke or stutter
 * - Caps playback/capture rate to 16kHz wideband speech (24kbps) to kill high-pitched howling
 */
function optimizeVoiceSdp(sdp: string | undefined): string | undefined {
  if (!sdp || typeof sdp !== 'string') return sdp;
  try {
    const lines = sdp.split(/\r?\n/);
    let opusPt: string | null = null;
    for (const line of lines) {
      const m = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
      if (m) {
        opusPt = m[1];
        break;
      }
    }
    if (!opusPt) return sdp;

    const desired: Record<string, string> = {
      stereo: '0',
      'sprop-stereo': '0',
      usedtx: '1',
      useinbandfec: '1',
      ptime: '20',
      minptime: '20',
      maxplaybackrate: '16000',
      'sprop-maxcapturerate': '16000',
      maxaveragebitrate: '24000',
    };

    const fmtpPrefix = `a=fmtp:${opusPt} `;
    let foundFmtp = false;
    const updated = lines.map((line) => {
      if (!line.startsWith(fmtpPrefix)) return line;
      foundFmtp = true;
      const existingRaw = line.slice(fmtpPrefix.length).trim();
      const map = new Map<string, string>();
      if (existingRaw) {
        for (const pair of existingRaw.split(';')) {
          const trimmed = pair.trim();
          if (!trimmed) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx > 0) {
            map.set(trimmed.slice(0, eqIdx).trim().toLowerCase(), trimmed.slice(eqIdx + 1).trim());
          } else {
            map.set(trimmed.toLowerCase(), '');
          }
        }
      }
      for (const [k, v] of Object.entries(desired)) {
        map.set(k, v);
      }
      const serialized = Array.from(map.entries())
        .map(([k, v]) => (v ? `${k}=${v}` : k))
        .join(';');
      return `${fmtpPrefix}${serialized}`;
    });

    if (!foundFmtp) {
      const rtpmapIdx = updated.findIndex((l) => l.startsWith(`a=rtpmap:${opusPt} `));
      if (rtpmapIdx >= 0) {
        const serialized = Object.entries(desired)
          .map(([k, v]) => `${k}=${v}`)
          .join(';');
        updated.splice(rtpmapIdx + 1, 0, `${fmtpPrefix}${serialized}`);
      }
    }

    return updated.join('\r\n');
  } catch {
    return sdp;
  }
}

function buildVoiceAudioConstraints(strict: boolean): MediaTrackConstraints {
  const supported =
    typeof navigator !== 'undefined' && navigator.mediaDevices?.getSupportedConstraints
      ? (navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>)
      : ({} as Record<string, boolean>);

  // Disable autoGainControl (AGC) so open mics on speakerphone don't pump room bleed
  // into a piercing high-pitched acoustic feedback loop. Keep hardware AEC & NS enabled.
  const constraints: MediaTrackConstraints = strict
    ? {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 48000,
      }
    : {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: false },
        channelCount: { ideal: 1 },
      };

  // Use browser-supported hardware voice isolation when available
  if (supported.voiceIsolation) {
    (constraints as Record<string, unknown>).voiceIsolation = strict ? true : { ideal: true };
  }
  return constraints;
}

function tagAudioTracksForSpeech(stream: MediaStream): void {
  stream.getAudioTracks().forEach((track) => {
    try {
      if ('contentHint' in track) {
        track.contentHint = 'speech';
      }
    } catch {
      // Ignore unsupported contentHint
    }
  });
}

async function applyAudioSenderConstraints(pc: RTCPeerConnection): Promise<void> {
  try {
    const senders = pc.getSenders();
    for (const sender of senders) {
      if (sender.track?.kind !== 'audio') continue;
      if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
        continue;
      }
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = 24_000;
      await sender.setParameters(params).catch(() => {});
    }
  } catch {
    // Non-fatal sender tuning error
  }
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
      if (
        status === 'SUBSCRIBED' ||
        status === 'CLOSED' ||
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT'
      ) {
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

function closePeerConnection(pc: RTCPeerConnection | null): void {
  if (!pc) return;
  try {
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.getSenders().forEach((s) => {
      try {
        s.track?.stop();
      } catch {
        // Ignore
      }
    });
    pc.close();
  } catch {
    // Ignore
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
  remoteAudioStream: MediaStream | null;
  micMuted: boolean;
  camMuted: boolean;
  durationSec: number;
  ringElapsedSec: number;
  errorMsg: string | null;
  mediaWarning: string | null;
  startCall: (peer: HandleProfile, mode: CallMode) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMic: () => void;
  toggleCam: () => void;
  switchToVideo: () => Promise<void>;
  retryMedia: () => Promise<void>;
  clearError: () => void;
}

export function useCallManager(profile: UserProfile | null, soundEnabled: boolean): CallController {
  const [callState, setCallState] = useState<CallState>('idle');
  const [callMode, setCallMode] = useState<CallMode>('audio');
  const [remotePeer, setRemotePeer] = useState<HandleProfile | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteAudioStream, setRemoteAudioStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [ringElapsedSec, setRingElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const incomingMediaRef = useRef<MediaStream | null>(null);
  const remoteAudioTrackIdsRef = useRef<string>('');
  const remoteVideoTrackIdsRef = useRef<string>('');
  const micMutedRef = useRef(false);
  const callIdRef = useRef<string | null>(null);
  const callStateRef = useRef<CallState>('idle');
  const callModeRef = useRef<CallMode>('audio');
  const remotePeerRef = useRef<HandleProfile | null>(null);
  const callStartedAtRef = useRef<number>(0);
  const callConnectedAtRef = useRef<number>(0);
  const callIsOutgoingRef = useRef<boolean>(false);
  const loggedStartIdsRef = useRef<Set<string>>(new Set());
  const loggedEndIdsRef = useRef<Set<string>>(new Set());
  const durationSecRef = useRef<number>(0);
  const pendingOfferRef = useRef<{
    callId: string;
    mode: CallMode;
    fromPeer: HandleProfile;
    sdp: RTCSessionDescriptionInit;
    startedAt: number;
  } | null>(null);
  const bufferedIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimeoutRef = useRef<number | null>(null);
  const disconnectTimeoutRef = useRef<number | null>(null);
  const iceRestartAttemptedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const ringStopRef = useRef<(() => void) | null>(null);
  const ringKindRef = useRef<'outgoing' | 'incoming' | null>(null);
  const profileRef = useRef<UserProfile | null>(profile);

  profileRef.current = profile;
  soundEnabledRef.current = soundEnabled;
  callStateRef.current = callState;
  callModeRef.current = callMode;
  remotePeerRef.current = remotePeer;
  durationSecRef.current = durationSec;

  const logCallEventToChat = useCallback(
    async (params: {
      callId: string;
      peer: HandleProfile | null;
      mode: CallMode;
      status: CallLogStatusType;
      startedAt: number;
      endedAt?: number;
      durationSec?: number;
    }) => {
      const me = profileRef.current;
      const { callId, peer, mode, status, startedAt, endedAt, durationSec: dur } = params;
      if (!me || !peer || peer.uid === me.uid || !callId) return;

      if (status === 'started') {
        if (loggedStartIdsRef.current.has(callId)) return;
        loggedStartIdsRef.current.add(callId);
      } else {
        if (loggedEndIdsRef.current.has(callId)) return;
        loggedEndIdsRef.current.add(callId);
      }

      try {
        const encoded = encodeCallMessageText({
          mode,
          status,
          startedAt: startedAt || Date.now(),
          endedAt: status === 'started' ? 0 : endedAt || Date.now(),
          durationSec: dur ?? 0,
        });
        await sendChatMessage({
          me,
          peer,
          text: encoded,
        });
      } catch {
        // Non-fatal: never interrupt call teardown if chat log write fails transiently
      }
    },
    []
  );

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
      closePeerConnection(pcRef.current);
      pcRef.current = null;
    }
    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    incomingMediaRef.current = null;
    remoteAudioTrackIdsRef.current = '';
    remoteVideoTrackIdsRef.current = '';
    micMutedRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteAudioStream(null);
    setMicMuted(false);
    setCamMuted(false);
    setDurationSec(0);
    setRingElapsedSec(0);
    setMediaWarning(null);
    bufferedIceRef.current = [];
    pendingOfferRef.current = null;
    callIdRef.current = null;
    callStartedAtRef.current = 0;
    callConnectedAtRef.current = 0;
    callIsOutgoingRef.current = false;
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

  const getCleanAudioStream = useCallback(async (withVideo: boolean): Promise<MediaStream> => {
    // 1. Try strict AEC/NS (AGC off) + mono 48kHz voice constraints first
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: buildVoiceAudioConstraints(true),
        video: withVideo ? { facingMode: 'user' } : false,
      });
      tagAudioTracksForSpeech(stream);
      return stream;
    } catch {
      // 2. Fallback to ideal voice constraints (older WebViews / Safari variants)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: buildVoiceAudioConstraints(false),
        video: withVideo ? { facingMode: 'user' } : false,
      });
      tagAudioTracksForSpeech(stream);
      return stream;
    }
  }, []);

  const acquireMedia = useCallback(
    async (mode: CallMode): Promise<AcquiredMediaResult> => {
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
          const stream = await getCleanAudioStream(true);
          return {
            stream,
            hasAudio: stream.getAudioTracks().length > 0,
            hasVideo: stream.getVideoTracks().length > 0,
            warning: null,
          };
        } catch {
          try {
            const audioStream = await getCleanAudioStream(false);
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
        const stream = await getCleanAudioStream(false);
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
    },
    [getCleanAudioStream]
  );

  const computeCallDuration = useCallback((): number => {
    if (callConnectedAtRef.current > 0) {
      return Math.max(0, Math.round((Date.now() - callConnectedAtRef.current) / 1000));
    }
    return Math.max(0, durationSecRef.current);
  }, []);

  const createPeerConnection = useCallback(
    (targetUid: string, callId: string, stream: MediaStream, mode: CallMode, isOfferer: boolean) => {
      // Defensive: close any previous peer connection so two PCs can NEVER play duplicate audio
      if (pcRef.current) {
        closePeerConnection(pcRef.current);
        pcRef.current = null;
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      iceRestartAttemptedRef.current = false;

      const audioTracks = stream.getAudioTracks();
      const videoTracks = stream.getVideoTracks();

      // Guarantee at most one audio sender and one video sender per peer connection
      if (audioTracks.length > 0 && !pc.getSenders().some((s) => s.track?.kind === 'audio')) {
        pc.addTrack(audioTracks[0], stream);
      }
      if (videoTracks.length > 0 && !pc.getSenders().some((s) => s.track?.kind === 'video')) {
        pc.addTrack(videoTracks[0], stream);
      }
      void applyAudioSenderConstraints(pc);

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
      incomingMediaRef.current = incomingMedia;
      remoteAudioTrackIdsRef.current = '';
      remoteVideoTrackIdsRef.current = '';
      setRemoteStream(null);
      setRemoteAudioStream(null);

      const markConnected = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        clearRingTimeout();
        clearDisconnectTimeout();
        iceRestartAttemptedRef.current = false;
        syncRingAudio(null);
        // Unmute local mic now that ringback tone has completely stopped (respecting user mute)
        if (localStreamRef.current) {
          localStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = !micMutedRef.current;
          });
        }
        if (callConnectedAtRef.current === 0) {
          callConnectedAtRef.current = Date.now();
        }
        callStateRef.current = 'connected';
        setCallState('connected');
      };

      const handleDisconnectGrace = () => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        if (disconnectTimeoutRef.current !== null) return;

        // Attempt a single silent ICE restart for transient network switches
        if (!iceRestartAttemptedRef.current && profileRef.current?.uid && pc.signalingState === 'stable') {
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
                  const tunedSdp = optimizeVoiceSdp(offer.sdp);
                  await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
                  if (callIdRef.current !== callId || pcRef.current !== pc) return;
                  await sendToUserInbox(targetUid, 'call_renegotiate', {
                    callId,
                    fromUid: profileRef.current?.uid,
                    sdp: pc.localDescription?.toJSON() || { type: offer.type, sdp: tunedSdp },
                  });
                })
                .catch(() => {});
            } else {
              void sendToUserInbox(targetUid, 'call_ice_restart_request', {
                callId,
                fromUid: profileRef.current?.uid,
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
            const peerSnapshot = remotePeerRef.current;
            const startedAt = callStartedAtRef.current || Date.now();
            const dur = computeCallDuration();
            const wasConnected = callConnectedAtRef.current > 0;
            void sendToUserInbox(targetUid, 'call_end', {
              callId,
              fromUid: profileRef.current?.uid,
              reason: 'lost',
              durationSec: dur,
            });
            if (callIsOutgoingRef.current && peerSnapshot) {
              void logCallEventToChat({
                callId,
                peer: peerSnapshot,
                mode: callModeRef.current,
                status: wasConnected ? 'ended' : 'failed',
                startedAt,
                endedAt: Date.now(),
                durationSec: dur,
              });
            }
            setErrorMsg('Connection lost.');
            resetToIdle();
          }
        }, DISCONNECT_GRACE_MS);
      };

      pc.ontrack = (ev) => {
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        const incoming = incomingMediaRef.current;
        if (!incoming) return;

        // Add each remote track idempotently to ONE persistent MediaStream (prevents audio reset/glitches)
        const track = ev.track;
        if (!incoming.getTracks().some((t) => t.id === track.id)) {
          incoming.addTrack(track);
        }

        // Smooth out TURN relay jitter so speech never stutters or repeats
        if (track.kind === 'audio' && ev.receiver) {
          try {
            const rx = ev.receiver as RTCRtpReceiver & { playoutDelayHint?: number };
            if ('playoutDelayHint' in rx) {
              rx.playoutDelayHint = 0.08;
            }
          } catch {
            // Ignore unsupported playoutDelayHint
          }
        }

        // Keep video stream strictly VIDEO-only so <video> elements never carry an audio track
        const videoList = incoming.getVideoTracks().filter((t) => t.readyState !== 'ended');
        const nextVideoSig = videoList
          .map((t) => t.id)
          .sort()
          .join(',');
        if (nextVideoSig !== remoteVideoTrackIdsRef.current) {
          remoteVideoTrackIdsRef.current = nextVideoSig;
          setRemoteStream(videoList.length > 0 ? new MediaStream(videoList) : null);
        }

        // Only replace the dedicated audio-only MediaStream when audio track IDs actually change
        const audioList = incoming.getAudioTracks().filter((t) => t.readyState !== 'ended');
        const nextAudioSig = audioList
          .map((t) => t.id)
          .sort()
          .join(',');
        if (nextAudioSig && nextAudioSig !== remoteAudioTrackIdsRef.current) {
          remoteAudioTrackIdsRef.current = nextAudioSig;
          setRemoteAudioStream(new MediaStream(audioList));
        }

        track.onunmute = () => {
          if (callIdRef.current !== callId || pcRef.current !== pc) return;
          if (track.kind === 'video') {
            const liveVideo = incoming.getVideoTracks().filter((t) => t.readyState !== 'ended');
            setRemoteStream(liveVideo.length > 0 ? new MediaStream(liveVideo) : null);
          }
        };

        track.onended = () => {
          if (callIdRef.current !== callId || pcRef.current !== pc) return;
          const remainingVideo = incoming.getVideoTracks().filter((t) => t.readyState !== 'ended');
          const vSig = remainingVideo
            .map((t) => t.id)
            .sort()
            .join(',');
          if (vSig !== remoteVideoTrackIdsRef.current) {
            remoteVideoTrackIdsRef.current = vSig;
            setRemoteStream(remainingVideo.length > 0 ? new MediaStream(remainingVideo) : null);
          }

          const remainingAudio = incoming.getAudioTracks().filter((t) => t.readyState !== 'ended');
          const aSig = remainingAudio
            .map((t) => t.id)
            .sort()
            .join(',');
          if (aSig !== remoteAudioTrackIdsRef.current) {
            remoteAudioTrackIdsRef.current = aSig;
            setRemoteAudioStream(remainingAudio.length > 0 ? new MediaStream(remainingAudio) : null);
          }
        };
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && callIdRef.current === callId && pcRef.current === pc) {
          void sendToUserInbox(targetUid, 'call_ice', {
            callId,
            fromUid: profileRef.current?.uid,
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
            const peerSnapshot = remotePeerRef.current;
            const startedAt = callStartedAtRef.current || Date.now();
            const dur = computeCallDuration();
            void sendToUserInbox(targetUid, 'call_end', {
              callId,
              fromUid: profileRef.current?.uid,
              reason: 'failed',
              durationSec: dur,
            });
            if (callIsOutgoingRef.current && peerSnapshot) {
              void logCallEventToChat({
                callId,
                peer: peerSnapshot,
                mode: callModeRef.current,
                status: 'failed',
                startedAt,
                endedAt: Date.now(),
                durationSec: dur,
              });
            }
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
    [resetToIdle, clearRingTimeout, clearDisconnectTimeout, syncRingAudio, computeCallDuration, logCallEventToChat]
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

  // Ringing / calling timer — counts up while ringing/connecting, resets cleanly on connect
  useEffect(() => {
    const isRingingOrConnecting =
      callState === 'outgoing' || callState === 'incoming' || callState === 'connecting';
    if (!isRingingOrConnecting) {
      setRingElapsedSec(0);
      return;
    }
    if (callState === 'outgoing' || callState === 'incoming') {
      setRingElapsedSec(0);
    }
    const id = window.setInterval(() => {
      setRingElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  // Connected talk duration timer — starts fresh from 00:00 once call is accepted & connected
  useEffect(() => {
    if (callState !== 'connected') {
      setDurationSec(0);
      return;
    }
    setRingElapsedSec(0);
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
          startedAt?: number;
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
        const startedAt = typeof p.startedAt === 'number' && p.startedAt > 0 ? p.startedAt : Date.now();
        callIdRef.current = incomingCallId;
        callStartedAtRef.current = startedAt;
        callConnectedAtRef.current = 0;
        callIsOutgoingRef.current = false;
        bufferedIceRef.current = [];
        pendingOfferRef.current = {
          callId: incomingCallId,
          mode: p.mode === 'video' ? 'video' : 'audio',
          fromPeer: p.fromPeer,
          sdp: p.sdp,
          startedAt,
        };
        remotePeerRef.current = p.fromPeer;
        callStateRef.current = 'incoming';
        setCallMode(p.mode === 'video' ? 'video' : 'audio');
        setRemotePeer(p.fromPeer);
        setCallState('incoming');
        setErrorMsg(null);
        void fetchProfileMeta(p.fromPeer.uid);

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
          const tunedRemote = {
            type: p.sdp.type,
            sdp: optimizeVoiceSdp(p.sdp.sdp),
          };
          await pc.setRemoteDescription(new RTCSessionDescription(tunedRemote));
          for (const cand of bufferedIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          bufferedIceRef.current = [];
          clearRingTimeout();
          syncRingAudio(null);
          if (localStreamRef.current) {
            localStreamRef.current.getAudioTracks().forEach((t) => {
              t.enabled = !micMutedRef.current;
            });
          }
          void applyAudioSenderConstraints(pc);
          if (
            pc.connectionState === 'connected' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed'
          ) {
            if (callConnectedAtRef.current === 0) callConnectedAtRef.current = Date.now();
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
          const tunedSdp = optimizeVoiceSdp(offer.sdp);
          await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
          if (callIdRef.current !== p.callId || pcRef.current !== pc) return;
          await sendToUserInbox(expectedPeer, 'call_renegotiate', {
            callId: p.callId,
            fromUid: myUid,
            sdp: pc.localDescription?.toJSON() || { type: offer.type, sdp: tunedSdp },
          });
        } catch {
          // Ignore transient restart error
        }
      })
      .on('broadcast', { event: 'call_renegotiate' }, async ({ payload }) => {
        const p = payload as {
          callId?: string;
          sdp?: RTCSessionDescriptionInit;
          fromUid?: string;
          mode?: CallMode;
        };
        const pc = pcRef.current;
        const expectedPeer = remotePeerRef.current?.uid;
        if (!p?.callId || p.callId !== callIdRef.current || !p.sdp || !pc) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        try {
          const upgradingToVideo =
            p.mode === 'video' || Boolean(p.sdp.sdp && /\r?\nm=video\s/i.test(p.sdp.sdp));
          if (upgradingToVideo && callModeRef.current !== 'video') {
            callModeRef.current = 'video';
            setCallMode('video');
            const hasLocalVid = Boolean(
              localStreamRef.current?.getVideoTracks().some((t) => t.readyState !== 'ended')
            );
            if (!hasLocalVid) {
              setCamMuted(true);
            }
          }
          if (pc.signalingState !== 'stable') {
            await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          }
          const tunedRemote = {
            type: p.sdp.type,
            sdp: optimizeVoiceSdp(p.sdp.sdp),
          };
          await pc.setRemoteDescription(new RTCSessionDescription(tunedRemote));
          for (const cand of bufferedIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          bufferedIceRef.current = [];
          const answer = await pc.createAnswer();
          if (callIdRef.current !== p.callId || pcRef.current !== pc) return;
          const tunedSdp = optimizeVoiceSdp(answer.sdp);
          await pc.setLocalDescription({ type: answer.type, sdp: tunedSdp });
          void applyAudioSenderConstraints(pc);
          const targetUid = expectedPeer || p.fromUid;
          if (targetUid) {
            await sendToUserInbox(targetUid, 'call_answer', {
              callId: p.callId,
              fromUid: myUid,
              sdp: pc.localDescription?.toJSON() || { type: answer.type, sdp: tunedSdp },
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
        const peerSnapshot = remotePeerRef.current;
        const startedAt = callStartedAtRef.current || Date.now();
        if (!p?.callId || p.callId !== callIdRef.current) return;
        if (p.fromUid && expectedPeer && p.fromUid !== expectedPeer) return;
        if (peerSnapshot) {
          void logCallEventToChat({
            callId: p.callId,
            peer: peerSnapshot,
            mode: callModeRef.current,
            status: 'busy',
            startedAt,
            endedAt: Date.now(),
            durationSec: 0,
          });
        }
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
  }, [profile?.uid, resetToIdle, clearRingTimeout, syncRingAudio, logCallEventToChat]);

  const startCall = useCallback(
    async (peer: HandleProfile, mode: CallMode) => {
      if (!profile || peer.uid === profile.uid || callStateRef.current !== 'idle') return;
      unlockCallAudio(true);
      syncRingAudio('outgoing');
      setErrorMsg(null);
      setMediaWarning(null);
      const startedAt = Date.now();
      const callId = `call_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      callIdRef.current = callId;
      callStartedAtRef.current = startedAt;
      callConnectedAtRef.current = 0;
      callIsOutgoingRef.current = true;
      bufferedIceRef.current = [];
      remotePeerRef.current = peer;
      callStateRef.current = 'outgoing';
      setCallMode(mode);
      setRemotePeer(peer);
      setCallState('outgoing');
      void fetchProfileMeta(peer.uid);

      try {
        const acquired = await acquireMedia(mode);

        if (callIdRef.current !== callId || callStateRef.current !== 'outgoing') {
          stopMediaStream(acquired.stream);
          return;
        }

        resumeActiveCallRingSound();
        // Keep mic silent while outgoing ringback tone plays on speaker so it never leaks or howls
        acquired.stream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        localStreamRef.current = acquired.stream;
        setLocalStream(acquired.stream);
        setMediaWarning(acquired.warning);
        if (!acquired.hasAudio) {
          micMutedRef.current = true;
          setMicMuted(true);
        }
        if (mode === 'video' && !acquired.hasVideo) setCamMuted(true);

        const pc = createPeerConnection(peer.uid, callId, acquired.stream, mode, true);
        const offer = await pc.createOffer();
        if (callIdRef.current !== callId || pcRef.current !== pc) {
          return;
        }
        const tunedSdp = optimizeVoiceSdp(offer.sdp);
        await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
        if (callIdRef.current !== callId || pcRef.current !== pc) {
          return;
        }

        const sent = await sendToUserInbox(peer.uid, 'call_offer', {
          callId,
          mode,
          startedAt,
          fromPeer: {
            uid: profile.uid,
            handle: profile.handle,
            displayName: profile.displayName,
            avatarColor: profile.avatarColor,
            avatarUrl: profile.avatarUrl || '',
            pronouns: profile.pronouns || '',
            bio: profile.bio || '',
          },
          sdp: pc.localDescription?.toJSON() || { type: offer.type, sdp: tunedSdp },
        });

        if (!sent) {
          if (callIdRef.current === callId) {
            void logCallEventToChat({
              callId,
              peer,
              mode,
              status: 'failed',
              startedAt,
              endedAt: Date.now(),
              durationSec: 0,
            });
            setErrorMsg('Could not reach user. Please try again.');
            resetToIdle();
          }
          return;
        }

        // Log "Called at ..." bubble in the DM chat immediately once offer is delivered
        void logCallEventToChat({
          callId,
          peer,
          mode,
          status: 'started',
          startedAt,
        });

        clearRingTimeout();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (callIdRef.current === callId && callStateRef.current === 'outgoing') {
            setErrorMsg('No answer.');
            void sendToUserInbox(peer.uid, 'call_end', {
              callId,
              fromUid: profile.uid,
              reason: 'missed',
            });
            void logCallEventToChat({
              callId,
              peer,
              mode,
              status: 'missed',
              startedAt,
              endedAt: Date.now(),
              durationSec: 0,
            });
            resetToIdle();
          }
        }, RING_TIMEOUT_MS);
      } catch (err) {
        if (callIdRef.current === callId) {
          void logCallEventToChat({
            callId,
            peer,
            mode,
            status: 'failed',
            startedAt,
            endedAt: Date.now(),
            durationSec: 0,
          });
          setErrorMsg(err instanceof Error ? err.message : 'Could not place call right now.');
          resetToIdle();
        }
      }
    },
    [profile, acquireMedia, createPeerConnection, resetToIdle, syncRingAudio, clearRingTimeout, logCallEventToChat]
  );

  const acceptCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    if (!pending) return;
    const activeCallId = pending.callId;
    clearRingTimeout();
    unlockCallAudio();
    // Stop ringtone completely BEFORE opening microphone so mic never captures ringtone audio
    syncRingAudio(null);
    callStateRef.current = 'connecting';
    setCallState('connecting');
    setErrorMsg(null);
    setMediaWarning(null);
    try {
      const acquired = await acquireMedia(pending.mode);

      if (callIdRef.current !== activeCallId || callStateRef.current !== 'connecting') {
        stopMediaStream(acquired.stream);
        return;
      }

      localStreamRef.current = acquired.stream;
      setLocalStream(acquired.stream);
      setMediaWarning(acquired.warning);
      if (!acquired.hasAudio) {
        micMutedRef.current = true;
        setMicMuted(true);
      }
      if (pending.mode === 'video' && !acquired.hasVideo) setCamMuted(true);

      const pc = createPeerConnection(
        pending.fromPeer.uid,
        pending.callId,
        acquired.stream,
        pending.mode,
        false
      );
      const tunedOffer = {
        type: pending.sdp.type,
        sdp: optimizeVoiceSdp(pending.sdp.sdp),
      };
      await pc.setRemoteDescription(new RTCSessionDescription(tunedOffer));
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;

      for (const cand of bufferedIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      bufferedIceRef.current = [];

      const answer = await pc.createAnswer();
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;
      const tunedSdp = optimizeVoiceSdp(answer.sdp);
      await pc.setLocalDescription({ type: answer.type, sdp: tunedSdp });
      if (callIdRef.current !== activeCallId || pcRef.current !== pc) return;

      void applyAudioSenderConstraints(pc);

      const answerSent = await sendToUserInbox(pending.fromPeer.uid, 'call_answer', {
        callId: pending.callId,
        fromUid: profile?.uid,
        sdp: pc.localDescription?.toJSON() || { type: answer.type, sdp: tunedSdp },
      });

      if (!answerSent) {
        throw new Error('Could not reach caller.');
      }

      if (
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        if (callConnectedAtRef.current === 0) callConnectedAtRef.current = Date.now();
        callStateRef.current = 'connected';
        setCallState('connected');
      }
    } catch (err) {
      if (callIdRef.current === activeCallId) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not connect call.');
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
    void applyAudioSenderConstraints(pc);

    if (callIdRef.current !== callId || pcRef.current !== pc) return;

    if (needsRenegotiate && pc.signalingState === 'stable') {
      try {
        const offer = await pc.createOffer();
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        const tunedSdp = optimizeVoiceSdp(offer.sdp);
        await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
        if (callIdRef.current !== callId || pcRef.current !== pc) return;
        await sendToUserInbox(peerUid, 'call_renegotiate', {
          callId,
          fromUid: profile.uid,
          sdp: pc.localDescription?.toJSON() || { type: offer.type, sdp: tunedSdp },
        });
      } catch {
        // Ignore renegotiation error
      }
    }
  }, [acquireMedia, profile]);

  const declineCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    const peerSnapshot = pending?.fromPeer || remotePeerRef.current;
    const targetUid = peerSnapshot?.uid;
    const callId = pending?.callId || callIdRef.current;
    const mode = pending?.mode || callModeRef.current;
    const startedAt = pending?.startedAt || callStartedAtRef.current || Date.now();
    resetToIdle();
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', {
        callId,
        fromUid: profile?.uid,
        reason: 'declined',
      });
      if (peerSnapshot) {
        void logCallEventToChat({
          callId,
          peer: peerSnapshot,
          mode,
          status: 'declined',
          startedAt,
          endedAt: Date.now(),
          durationSec: 0,
        });
      }
    }
  }, [resetToIdle, profile?.uid, logCallEventToChat]);

  const endCall = useCallback(async () => {
    const peerSnapshot = remotePeerRef.current;
    const targetUid = peerSnapshot?.uid;
    const callId = callIdRef.current;
    const mode = callModeRef.current;
    const startedAt = callStartedAtRef.current || Date.now();
    const endedAt = Date.now();
    const wasConnected = callConnectedAtRef.current > 0 || callStateRef.current === 'connected';
    const dur = computeCallDuration();
    const wasOutgoing = callIsOutgoingRef.current;
    resetToIdle();
    if (targetUid && callId) {
      await sendToUserInbox(targetUid, 'call_end', {
        callId,
        fromUid: profile?.uid,
        reason: 'ended',
        durationSec: dur,
      });
      if (peerSnapshot) {
        void logCallEventToChat({
          callId,
          peer: peerSnapshot,
          mode,
          status: wasConnected ? 'ended' : wasOutgoing ? 'missed' : 'ended',
          startedAt,
          endedAt,
          durationSec: dur,
        });
      }
    }
  }, [resetToIdle, profile?.uid, computeCallDuration, logCallEventToChat]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      void retryMedia();
      return;
    }
    setMicMuted((prev) => {
      const next = !prev;
      micMutedRef.current = next;
      stream.getAudioTracks().forEach((t) => {
        t.enabled = callStateRef.current === 'outgoing' ? false : !next;
      });
      return next;
    });
  }, [retryMedia]);

  const switchToVideo = useCallback(async () => {
    const pc = pcRef.current;
    const callId = callIdRef.current;
    const peerUid = remotePeerRef.current?.uid;
    if (!pc || !callId || !peerUid || !profile) return;
    if (callStateRef.current !== 'connected' && callStateRef.current !== 'connecting') return;

    const existingStream = localStreamRef.current;
    const existingVideo = existingStream?.getVideoTracks().find((t) => t.readyState !== 'ended');
    if (existingVideo) {
      existingVideo.enabled = true;
      callModeRef.current = 'video';
      setCallMode('video');
      setCamMuted(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaWarning('Camera not available in this browser.');
      return;
    }

    let camStream: MediaStream | null = null;
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
    } catch {
      setMediaWarning('Camera permission blocked · Staying in audio call');
      return;
    }

    const videoTrack = camStream.getVideoTracks()[0];
    if (!videoTrack || callIdRef.current !== callId || pcRef.current !== pc) {
      stopMediaStream(camStream);
      return;
    }

    // Keep existing live audio tracks completely untouched so voice never drops or stutters
    const liveAudioTracks = existingStream
      ? existingStream.getAudioTracks().filter((t) => t.readyState !== 'ended')
      : [];
    const combined = new MediaStream([...liveAudioTracks, videoTrack]);
    localStreamRef.current = combined;
    setLocalStream(combined);
    setMediaWarning(null);
    callModeRef.current = 'video';
    setCallMode('video');
    setCamMuted(false);

    const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
    const existingVideoTransceiver = transceivers.find(
      (t) =>
        t.receiver?.track?.kind === 'video' ||
        t.sender?.track?.kind === 'video' ||
        t.mid === 'video'
    );
    const existingVideoSender =
      pc.getSenders().find((s) => s.track?.kind === 'video') || existingVideoTransceiver?.sender;

    if (existingVideoSender) {
      await existingVideoSender.replaceTrack(videoTrack).catch(() => {});
      if (existingVideoTransceiver && existingVideoTransceiver.direction === 'recvonly') {
        existingVideoTransceiver.direction = 'sendrecv';
      } else if (existingVideoTransceiver && existingVideoTransceiver.direction === 'inactive') {
        existingVideoTransceiver.direction = 'sendrecv';
      }
    } else {
      pc.addTrack(videoTrack, combined);
    }

    if (callIdRef.current !== callId || pcRef.current !== pc) return;

    try {
      if (pc.signalingState !== 'stable') {
        await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
      }
      const offer = await pc.createOffer();
      if (callIdRef.current !== callId || pcRef.current !== pc) return;
      const tunedSdp = optimizeVoiceSdp(offer.sdp);
      await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
      if (callIdRef.current !== callId || pcRef.current !== pc) return;
      await sendToUserInbox(peerUid, 'call_renegotiate', {
        callId,
        fromUid: profile.uid,
        mode: 'video',
        sdp: pc.localDescription?.toJSON() || { type: offer.type, sdp: tunedSdp },
      });
    } catch {
      setMediaWarning('Could not start video right now.');
    }
  }, [profile]);

  const toggleCam = useCallback(() => {
    const stream = localStreamRef.current;
    const videoTracks = stream ? stream.getVideoTracks() : [];
    if (!stream || videoTracks.length === 0 || videoTracks.every((t) => t.readyState === 'ended')) {
      void switchToVideo();
      return;
    }
    setCamMuted((prev) => {
      const next = !prev;
      videoTracks.forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, [switchToVideo]);

  const clearError = useCallback(() => setErrorMsg(null), []);

  return {
    callState,
    callMode,
    remotePeer,
    localStream,
    remoteStream,
    remoteAudioStream,
    micMuted,
    camMuted,
    durationSec,
    ringElapsedSec,
    errorMsg,
    mediaWarning,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMic,
    toggleCam,
    switchToVideo,
    retryMedia,
    clearError,
  };
}
