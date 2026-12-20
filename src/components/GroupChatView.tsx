import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Camera,
  Copy,
  CornerUpLeft,
  Crown,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mic,
  Play,
  Plus,
  Send,
  Shield,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  canUserSendInGroup,
  deleteGroupMessage,
  getGroupClearedAt,
  isGroupAdmin,
  isGroupOwner,
  markGroupRead,
  sendGroupMessage,
  subscribeGroupDetail,
  syncGroupClearedAt,
  toggleGroupMessageReaction,
} from '../services/groups';
import {
  encodeGifMessageText,
  encodeMultiMediaMessageText,
  encodeReplyPrefix,
  encodeVoiceMessageText,
  formatMessagePreviewText,
  parseGifMessageText,
  parseMediaMessageList,
  parseMediaMessageText,
  parseVoiceMessageText,
  persistAndShareMedia,
  persistAndShareVoice,
  prepareMediaAttachment,
  stripLeadingMediaEmoji,
  stripReplyPrefix,
  subscribeChatMedia,
  type ParsedChatMediaItem,
  type ParsedReplyMeta,
  type PendingMediaAttachment,
} from '../services/media';
import type { GiphyGifItem } from '../services/giphy';
import type {
  GroupMessage,
  GroupRecord,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import {
  ChatMediaView,
  formatTinyClock,
  getSimplePeriodLabel,
  REACTION_EMOJIS,
  ReplyThumbnailBadge,
  UnifiedReceivedBubble,
  UnifiedSentBubble,
  type LightboxMediaEntry,
} from './ChatBubbles';
import { CameraCaptureModal } from './CameraCaptureModal';
import { GifPickerPopover } from './GifPickerPopover';
import { GroupInfoModal } from './GroupInfoModal';
import { UserAvatar } from './UserAvatar';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import { VoiceRecorderBar, type RecordedVoicePayload } from './VoiceRecorderBar';
import { getCachedProfileMeta } from '../services/social';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { playMessageSendSound } from '../utils/sound';

interface GroupChatViewProps {
  profile: UserProfile;
  groupId: string;
  initialGroup: GroupRecord;
  suggestedPeers: HandleProfile[];
  currentArticle: SharedArticlePayload | null;
  soundEnabled: boolean;
  keyboardOpen?: boolean;
  onBack: () => void;
  onOpenArticle: (title: string, lang: string) => void;
  onLeftGroup: () => void;
}

export const GroupChatView: React.FC<GroupChatViewProps> = ({
  profile,
  groupId,
  initialGroup,
  suggestedPeers,
  currentArticle,
  soundEnabled,
  keyboardOpen = false,
  onBack,
  onOpenArticle,
  onLeftGroup,
}) => {
  const [group, setGroup] = useState<GroupRecord>(initialGroup);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [reactionsMap, setReactionsMap] = useState<Record<string, Record<string, string>>>({});
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);

  const [draft, setDraft] = useState('');
  const [composerHeight, setComposerHeight] = useState(40);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaAttachment[]>([]);
  const [attachedArticle, setAttachedArticle] = useState<SharedArticlePayload | null>(null);
  const [replyingTo, setReplyingTo] = useState<{
    message: GroupMessage;
    senderName: string;
  } | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'photo' | 'video' | null>(null);
  const [groupClearedAt, setGroupClearedAt] = useState<number>(() =>
    getGroupClearedAt(profile.uid, groupId)
  );
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendPulse, setSendPulse] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [activeReactionTarget, setActiveReactionTarget] = useState<{
    message: GroupMessage;
    isMine: boolean;
  } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [swipeState, setSwipeState] = useState<{ msgId: string; offsetX: number } | null>(null);
  const [lightboxGallery, setLightboxGallery] = useState<{
    items: LightboxMediaEntry[];
    index: number;
    allowSave?: boolean;
  } | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const msgRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const sendingRef = useRef(false);

  // Gesture refs matching ChatDrawer 1:1
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const holdCancelledByMoveRef = useRef(false);
  const holdOpenedRef = useRef(false);
  const holdMenuOpenedAtRef = useRef(0);
  const swipeLockedRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeOffsetRef = useRef(0);
  const swipeHapticFiredRef = useRef(false);
  const swipeMsgIdRef = useRef<string | null>(null);
  const lastTapRef = useRef<{ msgId: string; time: number; x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  // Pop animations for newly arriving messages
  const seededGroupRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const popIdsRef = useRef<Set<string>>(new Set());

  // Liquid hold physics matching ChatDrawer 1:1
  const backHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const attachHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const msgBarScale = composerHeight <= 56 ? 1.18 : composerHeight <= 96 ? 1.12 : 1.07;
  const msgBarHold = useLiquidHoldPhysics({
    baseScaleX: msgBarScale,
    baseScaleY: msgBarScale,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 160,
    dragEngageThreshold: 5,
    suppressClickDragThreshold: 7,
    captureOnHold: true,
  });
  const micHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const sendHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(null), 1800);
  }, []);

  const dismissKeyboard = () => {
    composerRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  useEffect(() => {
    setGroup(initialGroup);
  }, [initialGroup]);

  useEffect(() => {
    seededGroupRef.current = null;
    seenIdsRef.current.clear();
    popIdsRef.current.clear();
    setLoading(true);
    const unsubDetail = subscribeGroupDetail(groupId, profile.uid, (payload) => {
      if (payload.group) setGroup(payload.group);
      if (seededGroupRef.current !== groupId) {
        seededGroupRef.current = groupId;
        payload.messages.forEach((m) => seenIdsRef.current.add(m.id));
      } else {
        for (const m of payload.messages) {
          if (!seenIdsRef.current.has(m.id)) {
            seenIdsRef.current.add(m.id);
            popIdsRef.current.add(m.id);
            window.setTimeout(() => {
              popIdsRef.current.delete(m.id);
            }, 520);
          }
        }
      }
      setMessages(payload.messages);
      setReactionsMap(payload.reactions);
      setDeletedIds(payload.deletedIds);
      setLoading(false);
      markGroupRead(profile.uid, groupId);
    });
    const unsubMedia = subscribeChatMedia(groupId);
    return () => {
      unsubDetail();
      unsubMedia();
    };
  }, [groupId, profile.uid]);

  useEffect(() => {
    setGroupClearedAt(getGroupClearedAt(profile.uid, groupId));
    void syncGroupClearedAt(profile.uid, groupId).then((ts) => {
      setGroupClearedAt((cur) => (ts > cur ? ts : cur));
    });
    const onCleared = (e: Event) => {
      const detail = (e as CustomEvent<{ groupId?: string; clearedAt?: number }>).detail;
      if (detail?.groupId === groupId && typeof detail.clearedAt === 'number') {
        setGroupClearedAt(detail.clearedAt);
      }
    };
    window.addEventListener('folio-group-cleared-sync', onCleared);
    return () => window.removeEventListener('folio-group-cleared-sync', onCleared);
  }, [groupId, profile.uid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, keyboardOpen]);

  // Auto-grow textarea like ChatDrawer
  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = '40px';
    const next = Math.min(132, Math.max(40, el.scrollHeight));
    el.style.height = `${next}px`;
    setComposerHeight(next);
  }, [draft, recordingVoice]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [attachMenuOpen]);

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) => !deletedIds.has(m.id) && (groupClearedAt <= 0 || m.createdAt > groupClearedAt)
      ),
    [messages, deletedIds, groupClearedAt]
  );

  const messageByIdMap = useMemo(() => {
    const map = new Map<string, GroupMessage>();
    for (const m of visibleMessages) map.set(m.id, m);
    return map;
  }, [visibleMessages]);

  const canSend = canUserSendInGroup(group, profile.uid);
  const amAdmin = isGroupAdmin(group, profile.uid);
  const memberByUid = useMemo(() => {
    const map = new Map<string, GroupRecord['members'][number]>();
    for (const m of group.members) {
      map.set(m.uid, m);
    }
    return map;
  }, [group.members]);
  const memberRoleByUid = useMemo(() => {
    const map = new Map<string, 'owner' | 'admin' | 'member'>();
    for (const m of group.members) {
      map.set(m.uid, m.role);
    }
    return map;
  }, [group.members]);

  const resolveSenderDisplayName = useCallback(
    (msg: GroupMessage): string => {
      const clean = (val?: string | null): string => {
        if (!val) return '';
        const trimmed = val.trim();
        if (!trimmed || trimmed.startsWith('@')) return '';
        if (msg.senderHandle && trimmed.toLowerCase() === msg.senderHandle.trim().toLowerCase()) {
          return '';
        }
        return trimmed;
      };
      const member = memberByUid.get(msg.senderUid);
      const cached = getCachedProfileMeta(msg.senderUid);
      return (
        clean(member?.displayName) ||
        clean(cached?.displayName) ||
        clean(msg.senderDisplayName) ||
        member?.displayName?.trim() ||
        cached?.displayName?.trim() ||
        msg.senderDisplayName?.trim() ||
        'Member'
      );
    },
    [memberByUid]
  );

  const resolveSenderAvatar = useCallback(
    (msg: GroupMessage): { avatarColor?: string; avatarUrl?: string } => {
      const member = memberByUid.get(msg.senderUid);
      const cached = getCachedProfileMeta(msg.senderUid);
      return {
        avatarColor: member?.avatarColor || cached?.avatarColor || msg.senderAvatarColor,
        avatarUrl: member?.avatarUrl || cached?.avatarUrl || msg.senderAvatarUrl,
      };
    },
    [memberByUid]
  );

  const canDeleteForEveryone = (msg: GroupMessage) =>
    msg.senderUid === profile.uid || amAdmin || isGroupOwner(group, profile.uid);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  const resetSwipe = () => {
    swipeLockedRef.current = false;
    swipeStartRef.current = null;
    swipeOffsetRef.current = 0;
    swipeHapticFiredRef.current = false;
    swipeMsgIdRef.current = null;
    setSwipeState(null);
  };

  const openReactionPickerForMessage = (message: GroupMessage, isMine: boolean) => {
    if (message.kind === 'system') return;
    dismissKeyboard();
    holdMenuOpenedAtRef.current = Date.now();
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(12);
      } catch {
        // Ignore unsupported vibration
      }
    }
    setActiveReactionTarget({ message, isMine });
  };

  const triggerHeartReaction = (message: GroupMessage) => {
    const myCurrent = (reactionsMap[message.id] || {})[profile.uid];
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8);
      } catch {
        // Ignore unsupported vibration
      }
    }
    void toggleGroupMessageReaction({
      groupId,
      messageId: message.id,
      uid: profile.uid,
      emoji: '❤️',
      currentMyEmoji: myCurrent,
    });
  };

  const handleReplyToMessage = (message: GroupMessage, isMine: boolean) => {
    setActiveReactionTarget(null);
    setReplyingTo({
      message,
      senderName: isMine ? 'yourself' : resolveSenderDisplayName(message),
    });
    window.setTimeout(() => {
      composerRef.current?.focus();
    }, 60);
  };

  const handleSelectReaction = (emoji: string) => {
    if (!activeReactionTarget) return;
    const { message } = activeReactionTarget;
    const myCurrent = (reactionsMap[message.id] || {})[profile.uid];
    setActiveReactionTarget(null);
    void toggleGroupMessageReaction({
      groupId,
      messageId: message.id,
      uid: profile.uid,
      emoji,
      currentMyEmoji: myCurrent,
    });
  };

  const handleCopyMessage = async (message: GroupMessage) => {
    setActiveReactionTarget(null);
    const { body } = stripReplyPrefix(message.text || '');
    const copyText =
      formatMessagePreviewText(body, message.articleTitle || undefined) ||
      message.articleTitle ||
      body;
    try {
      await navigator.clipboard.writeText(copyText);
      showToast('Copied');
    } catch {
      showToast('Could not copy');
    }
  };

  const handleDeleteMsg = async (msg: GroupMessage, scope: 'me' | 'everyone') => {
    setActiveReactionTarget(null);
    await deleteGroupMessage({
      groupId,
      messageId: msg.id,
      uid: profile.uid,
      scope,
    });
    showToast(scope === 'everyone' ? 'Deleted for everyone' : 'Deleted for you');
  };

  const handleOpenReplyTarget = (
    original: GroupMessage | undefined,
    _meta?: ParsedReplyMeta
  ) => {
    if (!original) return;
    const row = msgRowRefs.current.get(original.id);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(original.id);
      window.setTimeout(() => {
        setHighlightedMsgId((cur) => (cur === original.id ? null : cur));
      }, 1500);
    }
  };

  const getHoldHandlers = (message: GroupMessage, isMine: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button === 2 || message.kind === 'system') return;
      suppressNextClickRef.current = false;
      holdCancelledByMoveRef.current = false;
      holdOpenedRef.current = false;
      resetSwipe();
      clearHoldTimer();
      swipeMsgIdRef.current = message.id;
      const startPt = { x: e.clientX, y: e.clientY };
      holdStartRef.current = startPt;
      swipeStartRef.current = startPt;
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        holdStartRef.current = null;
        if (holdCancelledByMoveRef.current || swipeLockedRef.current) return;
        holdOpenedRef.current = true;
        suppressNextClickRef.current = true;
        openReactionPickerForMessage(message, isMine);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 450);
      }, 420);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const origin = swipeStartRef.current;
      if (!origin || swipeMsgIdRef.current !== message.id) return;
      const dx = e.clientX - origin.x;
      const dy = e.clientY - origin.y;

      if (!swipeLockedRef.current) {
        if (Math.abs(dx) >= 7 && Math.abs(dx) > Math.abs(dy)) {
          swipeLockedRef.current = true;
          holdCancelledByMoveRef.current = true;
          clearHoldTimer();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore unsupported pointer capture
          }
        } else if (dx * dx + dy * dy > 100) {
          holdCancelledByMoveRef.current = true;
          clearHoldTimer();
          return;
        } else {
          return;
        }
      }

      const clamped = Math.max(-72, Math.min(72, dx * 0.9));
      swipeOffsetRef.current = clamped;
      setSwipeState({ msgId: message.id, offsetX: clamped });
      if (Math.abs(clamped) >= 28 && !swipeHapticFiredRef.current) {
        swipeHapticFiredRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(8);
          } catch {
            // Ignore unsupported vibration
          }
        }
      } else if (Math.abs(clamped) < 24) {
        swipeHapticFiredRef.current = false;
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const wasSwipe = swipeLockedRef.current && swipeMsgIdRef.current === message.id;
      const finalOffset = swipeOffsetRef.current;
      const tapOrigin = holdStartRef.current;
      const timerWasActive = holdTimerRef.current !== null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      clearHoldTimer();
      resetSwipe();

      if (wasSwipe) {
        suppressNextClickRef.current = true;
        if (Math.abs(finalOffset) >= 28) {
          handleReplyToMessage(message, isMine);
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 280);
        return;
      }

      if (
        holdOpenedRef.current ||
        holdCancelledByMoveRef.current ||
        !timerWasActive ||
        !tapOrigin ||
        suppressNextClickRef.current ||
        e.button === 2
      ) {
        return;
      }
      const dx = e.clientX - tapOrigin.x;
      const dy = e.clientY - tapOrigin.y;
      if (dx * dx + dy * dy > 100) return;

      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        prev.msgId === message.id &&
        now - prev.time < 280 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 34
      ) {
        lastTapRef.current = null;
        suppressNextClickRef.current = true;
        triggerHeartReaction(message);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 320);
      } else {
        lastTapRef.current = { msgId: message.id, time: now, x: e.clientX, y: e.clientY };
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      const wasSwipe = swipeLockedRef.current && swipeMsgIdRef.current === message.id;
      const finalOffset = swipeOffsetRef.current;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      clearHoldTimer();
      resetSwipe();
      if (wasSwipe && Math.abs(finalOffset) >= 28) {
        handleReplyToMessage(message, isMine);
      }
    },
    onPointerLeave: () => {
      if (!swipeLockedRef.current) {
        holdCancelledByMoveRef.current = true;
        clearHoldTimer();
      }
    },
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      if (message.kind === 'system') return;
      openReactionPickerForMessage(message, isMine);
    },
  });

  const buildReplyPrefix = (): string | undefined => {
    if (!replyingTo) return undefined;
    const msg = replyingTo.message;
    const replyBundle = parseMediaMessageList(msg.text);
    const replyVoice = parseVoiceMessageText(msg.text);
    const replyGif = parseGifMessageText(msg.text);
    const snippet = formatMessagePreviewText(msg.text, msg.articleTitle || undefined)
      .replace(/\s+/g, ' ')
      .slice(0, 72);
    const senderName =
      msg.senderUid === profile.uid
        ? profile.displayName
        : resolveSenderDisplayName(msg);
    return encodeReplyPrefix({
      replyToId: msg.id,
      senderName,
      snippet: snippet || 'Message',
      mediaKind: msg.articleTitle
        ? 'article'
        : replyVoice
          ? 'audio'
          : replyGif
            ? 'gif'
            : replyBundle?.items[0]?.kind,
      mediaRef: msg.articleTitle
        ? msg.articleThumbnail || ''
        : replyVoice
          ? replyVoice.mediaId
          : replyGif
            ? replyGif.url
            : replyBundle?.items[0]?.remoteUrl || replyBundle?.items[0]?.mediaId || '',
    });
  };

  const triggerSendPulse = () => {
    setSendPulse(true);
    window.setTimeout(() => setSendPulse(false), 320);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canSend || sendingRef.current || sendHold.shouldSuppressClick()) return;
    const trimmed = draft.trim();
    if (!trimmed && !attachedArticle && pendingMedia.length === 0) return;

    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      const replyPrefix = buildReplyPrefix();
      let finalText = trimmed;

      if (pendingMedia.length > 0) {
        const uploaded = await Promise.all(
          pendingMedia.map((att) =>
            persistAndShareMedia(groupId, att, {
              storagePathPrefix: `stories/${profile.uid}/gmedia_${groupId}`,
            })
          )
        );
        const items: ParsedChatMediaItem[] = pendingMedia.map((att, idx) => ({
          kind: att.kind,
          mediaId: uploaded[idx].mediaId,
          remoteUrl: uploaded[idx].remoteUrl,
        }));
        finalText = encodeMultiMediaMessageText({
          items,
          caption: trimmed,
          replyPrefix,
        });
      } else if (replyPrefix) {
        finalText = `${replyPrefix}\n${trimmed}`;
      }

      await sendGroupMessage({
        me: profile,
        group,
        text: finalText,
        article: attachedArticle || undefined,
      });

      triggerSendPulse();
      if (soundEnabled) playMessageSendSound();
      setDraft('');
      setPendingMedia([]);
      setAttachedArticle(null);
      setReplyingTo(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleSendVoice = async (voice: RecordedVoicePayload) => {
    if (!canSend) return;
    const replyPrefix = buildReplyPrefix();
    const saved = await persistAndShareVoice(groupId, voice, {
      storagePathPrefix: `stories/${profile.uid}/gmedia_${groupId}`,
      metaPathOverride: `stories-feed/groups/${groupId}/voice_meta/${voice.id}.json`,
    });
    const text = encodeVoiceMessageText({
      mediaId: saved.mediaId,
      durationSec: voice.durationSec,
      remoteUrl: saved.remoteUrl,
      peaks: voice.peaks,
      replyPrefix,
    });
    await sendGroupMessage({ me: profile, group, text });
    if (soundEnabled) playMessageSendSound();
    setRecordingVoice(false);
    setReplyingTo(null);
  };

  const handleSendGif = async (gif: GiphyGifItem) => {
    if (!canSend || sendingRef.current) return;
    setGifPickerOpen(false);
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      const replyPrefix = buildReplyPrefix();
      const text = encodeGifMessageText({
        giphyId: gif.id,
        url: gif.url,
        aspectRatio: gif.width && gif.height ? gif.width / gif.height : 1.33,
        title: gif.title,
        replyPrefix,
      });
      await sendGroupMessage({ me: profile, group, text });
      if (soundEnabled) playMessageSendSound();
      setReplyingTo(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send GIF.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleMediaFilePicked = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'video'
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setAttachMenuOpen(false);
    if (files.length === 0) return;
    setSendError(null);
    const added: PendingMediaAttachment[] = [];
    for (const file of files.slice(0, Math.max(1, 6 - pendingMedia.length))) {
      try {
        const prepared = await prepareMediaAttachment(file, kind);
        added.push(prepared);
      } catch (err) {
        setSendError(err instanceof Error ? err.message : 'Could not attach media.');
      }
    }
    if (added.length > 0) {
      setPendingMedia((prev) => [...prev, ...added].slice(0, 6));
    }
  };

  const handleCameraCaptured = async (file: File, kind: 'image' | 'video') => {
    setSendError(null);
    try {
      const prepared = await prepareMediaAttachment(file, kind);
      setPendingMedia((prev) => [...prev, prepared].slice(0, 6));
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not attach captured media.');
    }
  };

  return (
    <>
      {/* Floating Frosted Thread Header — exact match to DM header */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-3 sm:px-5 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto relative w-fit max-w-full rounded-full p-1.5 flex items-center gap-2.5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 rounded-full folio-glass"
          />
          <button
            type="button"
            {...backHold.handlers}
            onClick={() => {
              if (backHold.shouldSuppressClick()) return;
              window.setTimeout(() => {
                onBack();
              }, 150);
            }}
            style={backHold.style}
            aria-label="Back to chats"
            className={`folio-glass-yellow relative touch-none select-none w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              backHold.lifting ? 'z-30' : 'z-10'
            }`}
          >
            <ArrowLeft className="w-4 h-4 pointer-events-none" />
          </button>

          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            aria-label="Open group info and settings"
            className="relative z-10 flex items-center gap-2 min-w-0 pr-3 hover:opacity-80 transition-opacity cursor-pointer"
          >
            <UserAvatar
              name={group.name}
              avatarColor={group.avatarColor}
              avatarUrl={group.avatarUrl}
              allowEmptyAvatar
              className="w-9 h-9 shrink-0"
              textClassName="text-xs font-semibold"
            />
            <div className="min-w-0 text-left">
              <p className="text-[13.5px] font-semibold leading-none text-black dark:text-white truncate whitespace-nowrap max-w-[190px] sm:max-w-[260px]">
                {group.name}
              </p>
              <p className="mt-1 text-[10.5px] leading-none text-neutral-500 dark:text-neutral-400 truncate whitespace-nowrap flex items-center gap-1">
                <span>{group.members.length} members</span>
                {group.sendPermission === 'admins' && (
                  <>
                    <span>·</span>
                    <Lock className="w-2.5 h-2.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                      Only admins
                    </span>
                  </>
                )}
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Messages Stream — exact match to DM stream */}
      <div
        ref={scrollContainerRef}
        onScroll={() => {
          holdCancelledByMoveRef.current = true;
          clearHoldTimer();
        }}
        className="relative z-0 isolate [contain:paint] flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col px-2 sm:px-3.5 bg-white dark:bg-[#0B0B0B] transition-[padding-bottom] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          paddingTop: 'calc(4.35rem + env(safe-area-inset-top))',
          paddingBottom: `calc(${
            4.15 +
            (replyingTo || pendingMedia.length > 0 || attachedArticle
              ? 0.45 +
                (replyingTo ? 2.75 : 0) +
                (attachedArticle ? 2.75 : 0) +
                (pendingMedia.length > 1 ? 3.5 : pendingMedia.length === 1 ? 2.75 : 0)
              : 0) +
            Math.max(0, composerHeight - 40) / 16
          }rem + env(safe-area-inset-bottom))`,
        }}
      >
        <div className="w-full max-w-2xl mx-auto shrink-0 mt-auto space-y-3 folio-no-select">
          {loading && visibleMessages.length === 0 ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-2">
              <div className="folio-glass-pill w-11 h-11 rounded-full flex items-center justify-center text-neutral-500">
                <Users className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-black dark:text-white">{group.name}</p>
              {group.bio && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs">
                  {group.bio}
                </p>
              )}
              <p className="text-[11px] text-neutral-400">
                {!canSend
                  ? 'Only admins can send messages in this group.'
                  : 'Send a message to start the conversation.'}
              </p>
            </div>
          ) : (
            visibleMessages.map((msg, idx) => {
              const periodLabel = getSimplePeriodLabel(msg.createdAt);
              const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
              const prevPeriodLabel = prevMsg ? getSimplePeriodLabel(prevMsg.createdAt) : null;
              const showPeriodHeader = periodLabel !== prevPeriodLabel;

              if (msg.kind === 'system') {
                return (
                  <React.Fragment key={msg.id}>
                    {showPeriodHeader && (
                      <div className="flex justify-center pt-2 pb-1">
                        <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                          {periodLabel}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-center py-0.5">
                      <span className="folio-glass-subtle px-3 py-1 rounded-full text-[11px] font-medium text-neutral-500 dark:text-neutral-400 text-center max-w-[85%]">
                        {msg.text}
                      </span>
                    </div>
                  </React.Fragment>
                );
              }

              const isMine = msg.senderUid === profile.uid;
              const shouldPop = popIdsRef.current.has(msg.id);
              const popClass = shouldPop
                ? isMine
                  ? 'animate-msg-pop-sent'
                  : 'animate-msg-pop-received'
                : '';

              const msgReactions = reactionsMap[msg.id] || {};
              const groupedReactions = Array.from(
                Object.entries(msgReactions).reduce(
                  (acc, [uid, emoji]) => {
                    if (!emoji) return acc;
                    const cur = acc.get(emoji) || { emoji, count: 0, mine: false };
                    cur.count += 1;
                    if (uid === profile.uid) cur.mine = true;
                    acc.set(emoji, cur);
                    return acc;
                  },
                  new Map<string, { emoji: string; count: number; mine: boolean }>()
                )
              ).map(([, v]) => v);

              const isSwiping = swipeState?.msgId === msg.id;
              const swipeOffset = isSwiping ? swipeState.offsetX : 0;
              const { reply: replyMeta, body: messageBodyText } = stripReplyPrefix(msg.text || '');
              const replyTargetLabel = replyMeta
                ? replyMeta.senderName === profile.displayName
                  ? isMine
                    ? 'yourself'
                    : 'you'
                  : replyMeta.senderName || ''
                : '';
              const isHighlighted = highlightedMsgId === msg.id;
              const senderRole = memberRoleByUid.get(msg.senderUid);
              const senderDisplayName = isMine
                ? (profile.displayName || '').trim() || resolveSenderDisplayName(msg)
                : resolveSenderDisplayName(msg);
              const senderAvatar = isMine
                ? { avatarColor: profile.avatarColor, avatarUrl: profile.avatarUrl }
                : resolveSenderAvatar(msg);
              const shortBadgeName =
                senderDisplayName.split(/\s+/)[0] || senderDisplayName || 'Member';

              const senderBadge = (
                <div
                  title={senderDisplayName}
                  className="w-7 shrink-0 mb-3 flex flex-col items-center gap-0.5 select-none"
                >
                  <div className="relative">
                    <UserAvatar
                      uid={msg.senderUid}
                      name={senderDisplayName}
                      avatarColor={senderAvatar?.avatarColor}
                      avatarUrl={senderAvatar?.avatarUrl}
                      className="w-5 h-5 ring-1 ring-black/10 dark:ring-white/15"
                      textClassName="text-[8px] font-semibold"
                    />
                    {senderRole === 'owner' && (
                      <span
                        title="Owner"
                        className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center ring-1 ring-white dark:ring-[#0B0B0B]"
                      >
                        <Crown className="w-1.5 h-1.5" />
                      </span>
                    )}
                    {senderRole === 'admin' && (
                      <span
                        title="Admin"
                        className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-neutral-800 dark:bg-white text-white dark:text-neutral-900 flex items-center justify-center ring-1 ring-white dark:ring-[#0B0B0B]"
                      >
                        <Shield className="w-1.5 h-1.5" />
                      </span>
                    )}
                  </div>
                  <span className="text-[7.5px] leading-none font-medium text-neutral-500 dark:text-neutral-400 truncate max-w-[30px] text-center">
                    {shortBadgeName}
                  </span>
                </div>
              );

              return (
                <React.Fragment key={msg.id}>
                  {showPeriodHeader && (
                    <div className="flex justify-center pt-2 pb-1">
                      <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                        {periodLabel}
                      </span>
                    </div>
                  )}

                  <div
                    {...getHoldHandlers(msg, isMine)}
                    ref={(el) => {
                      if (el) {
                        msgRowRefs.current.set(msg.id, el);
                      } else {
                        msgRowRefs.current.delete(msg.id);
                      }
                    }}
                    className={`relative flex items-end gap-[10px] touch-pan-y folio-no-select transition-all duration-300 ${popClass} ${
                      isHighlighted
                        ? 'rounded-2xl bg-amber-400/15 dark:bg-amber-300/15 ring-1 ring-amber-400/40'
                        : ''
                    }`}
                  >
                    {!isMine && senderBadge}

                    <div
                      className={`relative flex-1 min-w-0 flex flex-col ${
                        isMine ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        style={{
                          transform: swipeOffset
                            ? `translate3d(${swipeOffset}px, 0, 0)`
                            : undefined,
                          transition: isSwiping
                            ? 'none'
                            : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                        className={`w-full flex flex-col ${
                          isMine ? 'items-end' : 'items-start'
                        }`}
                      >

                        {replyMeta && (() => {
                          const repliedOriginal = replyMeta.replyToId
                            ? messageByIdMap.get(replyMeta.replyToId)
                            : undefined;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenReplyTarget(repliedOriginal, replyMeta);
                              }}
                              className={`folio-glass-pill rounded-2xl px-2.5 py-1.5 mb-1 max-w-[76%] flex items-center gap-2 text-left transition-transform active:scale-[0.98] cursor-pointer ${
                                isMine ? 'mr-1.5' : 'ml-1.5'
                              }`}
                            >
                              <span className="w-[3px] h-6 rounded-full bg-amber-500/85 dark:bg-amber-300/85 shrink-0" />
                              <ReplyThumbnailBadge
                                reply={replyMeta}
                                originalMessage={repliedOriginal}
                                myUid={profile.uid}
                              />
                              <div className="min-w-0">
                                {replyTargetLabel && (
                                  <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                                    Replied to {replyTargetLabel}
                                  </p>
                                )}
                                <p className="text-xs font-medium text-black dark:text-white leading-tight truncate">
                                  {stripLeadingMediaEmoji(replyMeta.snippet)}
                                </p>
                              </div>
                            </button>
                          );
                        })()}

                        {msg.kind === 'article' && msg.articleTitle && (
                          isMine ? (
                            <UnifiedSentBubble
                              withTail={!messageBodyText}
                              onClick={() => {
                                if (suppressNextClickRef.current) {
                                  suppressNextClickRef.current = false;
                                  return;
                                }
                                if (!msg.articleTitle) return;
                                onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                              }}
                              className="mr-1.5 w-full max-w-[340px] p-3.5 mb-1 text-[#1A1604] dark:text-[#FEF9C3] transition-all group active:scale-[0.99] hover:brightness-[0.98] dark:hover:brightness-110"
                            >
                              <div className="flex items-start gap-3">
                                {msg.articleThumbnail && (
                                  <img
                                    src={msg.articleThumbnail}
                                    alt=""
                                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-mono uppercase text-amber-950/65 dark:text-amber-200/75">
                                      {msg.articleLang || 'en'} · Wikipedia
                                    </span>
                                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-amber-950/65 dark:text-amber-200/80" />
                                  </div>
                                  <p className="text-sm font-semibold line-clamp-2 text-neutral-950 dark:text-amber-50">
                                    {msg.articleTitle}
                                  </p>
                                  {msg.articleDescription && (
                                    <p className="text-xs line-clamp-2 text-amber-950/75 dark:text-amber-100/75">
                                      {msg.articleDescription}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </UnifiedSentBubble>
                          ) : (
                            <UnifiedReceivedBubble
                              withTail={!messageBodyText}
                              onClick={() => {
                                if (suppressNextClickRef.current) {
                                  suppressNextClickRef.current = false;
                                  return;
                                }
                                if (!msg.articleTitle) return;
                                onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                              }}
                              className="ml-1.5 w-full max-w-[340px] p-3.5 mb-1 text-black dark:text-white transition-all group active:scale-[0.99] hover:brightness-[0.98] dark:hover:brightness-110"
                            >
                              <div className="flex items-start gap-3">
                                {msg.articleThumbnail && (
                                  <img
                                    src={msg.articleThumbnail}
                                    alt=""
                                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-mono uppercase text-neutral-500 dark:text-neutral-400">
                                      {msg.articleLang || 'en'} · Wikipedia
                                    </span>
                                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-neutral-500 dark:text-neutral-400 group-hover:text-black dark:group-hover:text-white" />
                                  </div>
                                  <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white">
                                    {msg.articleTitle}
                                  </p>
                                  {msg.articleDescription && (
                                    <p className="text-xs line-clamp-2 text-neutral-600 dark:text-neutral-300">
                                      {msg.articleDescription}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </UnifiedReceivedBubble>
                          )
                        )}

                        {messageBodyText && (() => {
                          const voice = parseVoiceMessageText(messageBodyText);
                          if (voice) {
                            return isMine ? (
                              <UnifiedSentBubble
                                withTail
                                className="w-fit max-w-[82%] mr-1.5 px-3 py-2 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                <VoiceMessageBubble
                                  chatId={groupId}
                                  mediaId={voice.mediaId}
                                  durationSec={voice.durationSec}
                                  remoteUrl={voice.remoteUrl}
                                  peaks={voice.peaks}
                                  isMine
                                />
                              </UnifiedSentBubble>
                            ) : (
                              <UnifiedReceivedBubble
                                withTail
                                className="w-fit max-w-[82%] ml-1.5 px-3 py-2 text-black dark:text-white"
                              >
                                <VoiceMessageBubble
                                  chatId={groupId}
                                  mediaId={voice.mediaId}
                                  durationSec={voice.durationSec}
                                  remoteUrl={voice.remoteUrl}
                                  peaks={voice.peaks}
                                  isMine={false}
                                />
                              </UnifiedReceivedBubble>
                            );
                          }

                          const gif = parseGifMessageText(messageBodyText);
                          if (gif) {
                            const openGifLightbox = () => {
                              if (suppressNextClickRef.current) {
                                suppressNextClickRef.current = false;
                                return;
                              }
                              setLightboxGallery({
                                items: [
                                  {
                                    kind: 'image',
                                    src: gif.url,
                                    title: gif.title || 'GIF',
                                  },
                                ],
                                index: 0,
                                allowSave: true,
                              });
                            };
                            const gifContent = (
                              <button
                                type="button"
                                onClick={openGifLightbox}
                                aria-label={gif.title ? `Open GIF: ${gif.title}` : 'Open GIF'}
                                style={{ aspectRatio: String(gif.aspectRatio) }}
                                className="relative block w-[220px] sm:w-[248px] max-w-full rounded-[14px] overflow-hidden bg-black/10 dark:bg-white/10 active:scale-[0.98] transition-transform"
                              >
                                <img
                                  src={gif.url}
                                  alt={gif.title || 'GIF'}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                                <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[9px] font-bold tracking-wider uppercase text-white">
                                  GIF
                                </span>
                              </button>
                            );
                            return isMine ? (
                              <UnifiedSentBubble
                                withTail
                                className="w-fit max-w-[78%] mr-1.5 p-1.5 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                {gifContent}
                              </UnifiedSentBubble>
                            ) : (
                              <UnifiedReceivedBubble
                                withTail
                                className="w-fit max-w-[78%] ml-1.5 p-1.5 text-black dark:text-white"
                              >
                                {gifContent}
                              </UnifiedReceivedBubble>
                            );
                          }

                          const bundle = parseMediaMessageList(messageBodyText);
                          if (bundle) {
                            const openMedia = (
                              entries: LightboxMediaEntry[],
                              entryIdx: number,
                              allowSave: boolean
                            ) => {
                              if (suppressNextClickRef.current) {
                                suppressNextClickRef.current = false;
                                return;
                              }
                              setLightboxGallery({
                                items: entries,
                                index: entryIdx,
                                allowSave,
                              });
                            };
                            return isMine ? (
                              <UnifiedSentBubble
                                withTail
                                className="w-fit max-w-[78%] mr-1.5 p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                <ChatMediaView
                                  items={bundle.items}
                                  caption={bundle.caption}
                                  isMine
                                  onOpenMedia={openMedia}
                                  onSavedToast={showToast}
                                />
                              </UnifiedSentBubble>
                            ) : (
                              <UnifiedReceivedBubble
                                withTail
                                className="w-fit max-w-[78%] ml-1.5 p-2 text-black dark:text-white"
                              >
                                <ChatMediaView
                                  items={bundle.items}
                                  caption={bundle.caption}
                                  isMine={false}
                                  onOpenMedia={openMedia}
                                  onSavedToast={showToast}
                                />
                              </UnifiedReceivedBubble>
                            );
                          }

                          return isMine ? (
                            <UnifiedSentBubble
                              withTail
                              className="w-fit max-w-[86%] mr-1.5 px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                            >
                              {messageBodyText}
                            </UnifiedSentBubble>
                          ) : (
                            <UnifiedReceivedBubble
                              withTail
                              className="w-fit max-w-[86%] ml-1.5 px-3.5 py-2 text-sm leading-relaxed break-words text-black dark:text-white"
                            >
                              {messageBodyText}
                            </UnifiedReceivedBubble>
                          );
                        })()}
                      </div>

                      {groupedReactions.length > 0 && (
                        <div
                          className={`relative z-10 flex items-center gap-1 ${
                            isMine ? '-mt-2 mr-3.5 mb-0.5' : '-mt-2 ml-3.5 mb-0.5'
                          }`}
                        >
                          {groupedReactions.map((r) => (
                            <button
                              key={`${r.emoji}-${r.count}`}
                              type="button"
                              onClick={() => {
                                const myCurrent = (reactionsMap[msg.id] || {})[profile.uid];
                                void toggleGroupMessageReaction({
                                  groupId,
                                  messageId: msg.id,
                                  uid: profile.uid,
                                  emoji: r.emoji,
                                  currentMyEmoji: myCurrent,
                                });
                              }}
                              aria-label={`Reaction ${r.emoji}`}
                              className={`folio-glass-pill animate-reaction-pop inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] leading-none active:scale-95 transition-transform ${
                                r.mine ? 'ring-1 ring-black/15 dark:ring-white/25' : ''
                              }`}
                            >
                              <span>{r.emoji}</span>
                              {r.count > 1 && (
                                <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-300">
                                  {r.count}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      <span
                        aria-hidden="true"
                        className={`text-[8px] leading-none font-medium text-neutral-400/75 dark:text-neutral-500/80 mt-1 tabular-nums ${
                          isMine ? 'pr-2 pl-1' : 'pl-2 pr-1'
                        }`}
                      >
                        {formatTinyClock(msg.createdAt)}
                      </span>
                    </div>

                    {isMine && senderBadge}
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Floating Frosted Composer (exact match to DM composer) OR Locked Admins Banner */}
      {!canSend ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 sm:px-5 pt-0.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto max-w-2xl mx-auto folio-glass-subtle rounded-full h-10 px-4 flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              Only admins can send messages in this group
            </p>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSend(e)}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 sm:px-5 pt-0.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]"
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleMediaFilePicked(e, 'image')}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => void handleMediaFilePicked(e, 'video')}
          />
          <input
            ref={cameraPhotoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleMediaFilePicked(e, 'image')}
          />
          <input
            ref={cameraVideoInputRef}
            type="file"
            accept="video/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleMediaFilePicked(e, 'video')}
          />

          <div
            ref={attachMenuRef}
            className="max-w-2xl mx-auto flex flex-col items-start gap-1.5 pointer-events-auto"
          >
            {gifPickerOpen && !recordingVoice && (
              <GifPickerPopover
                onSelect={(gif) => void handleSendGif(gif)}
                onClose={() => setGifPickerOpen(false)}
              />
            )}

            {attachMenuOpen && !recordingVoice && (
              <div className="folio-glass rounded-3xl p-2 w-fit max-w-full space-y-1 animate-folio-enter">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                      Upload images
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      Photos from your device
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                    <Video className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                      Upload videos
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      Clips from your device
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    dismissKeyboard();
                    setAttachMenuOpen(false);
                    setCameraMode('photo');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                      Open camera
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      Take a photo now
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    dismissKeyboard();
                    setAttachMenuOpen(false);
                    setCameraMode('video');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                    <Video className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                      Record video
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      Capture a video clip
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!currentArticle}
                  onClick={() => {
                    if (!currentArticle) return;
                    setAttachedArticle(currentArticle);
                    setAttachMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99] disabled:opacity-45 disabled:pointer-events-none"
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 max-w-[200px]">
                    <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                      Share current article
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {currentArticle ? currentArticle.title : 'Open an article first'}
                    </p>
                  </div>
                </button>
              </div>
            )}

            {(replyingTo || pendingMedia.length > 0 || attachedArticle) && (
              <div className="folio-glass w-fit max-w-full rounded-[18px] overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08] animate-folio-enter">
                {replyingTo && (() => {
                  const replyMedia = parseMediaMessageText(replyingTo.message.text);
                  return (
                    <div className="h-11 px-2.5 flex items-center gap-2 max-w-full">
                      <span className="w-[3px] h-6 rounded-full bg-amber-500/85 dark:bg-amber-300/85 shrink-0" />
                      {replyingTo.message.articleTitle || replyMedia ? (
                        <ReplyThumbnailBadge
                          originalMessage={replyingTo.message}
                          myUid={profile.uid}
                        />
                      ) : (
                        <CornerUpLeft className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />
                      )}
                      <div className="min-w-0 max-w-[230px] sm:max-w-[320px]">
                        <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                          Reply to {replyingTo.senderName}
                        </p>
                        <p className="text-xs font-medium text-black dark:text-white leading-tight truncate">
                          {formatMessagePreviewText(
                            replyingTo.message.text,
                            replyingTo.message.articleTitle || undefined
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 transition-colors"
                        aria-label="Cancel reply"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })()}

                {pendingMedia.length > 0 && (
                  <div className="p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
                    {pendingMedia.map((item, idx) => (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setLightboxGallery({
                            items: pendingMedia.map((p) => ({
                              kind: p.kind,
                              src: p.dataUrl,
                              title: p.name,
                            })),
                            index: idx,
                            allowSave: true,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setLightboxGallery({
                              items: pendingMedia.map((p) => ({
                                kind: p.kind,
                                src: p.dataUrl,
                                title: p.name,
                              })),
                              index: idx,
                              allowSave: true,
                            });
                          }
                        }}
                        className="relative w-11 h-11 rounded-[12px] overflow-hidden bg-black/10 dark:bg-white/10 shrink-0 cursor-pointer"
                      >
                        {item.kind === 'image' ? (
                          <img src={item.dataUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <>
                            <video
                              src={item.dataUrl}
                              muted
                              playsInline
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                              <Play className="w-3 h-3 text-white fill-white" />
                            </div>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingMedia((prev) => prev.filter((p) => p.id !== item.id));
                          }}
                          aria-label="Remove attachment"
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {attachedArticle && (
                  <div className="h-11 px-2.5 flex items-center gap-2 max-w-full">
                    <div className="w-7 h-7 rounded-[9px] bg-amber-400/20 dark:bg-amber-300/15 flex items-center justify-center shrink-0">
                      <BookOpen className="w-3.5 h-3.5 text-amber-800 dark:text-amber-200" />
                    </div>
                    <div className="min-w-0 max-w-[230px] sm:max-w-[320px]">
                      <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight">
                        Article attached
                      </p>
                      <p className="text-xs font-semibold text-black dark:text-white leading-tight truncate">
                        {attachedArticle.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedArticle(null)}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 transition-colors"
                      aria-label="Remove attached article"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {sendError && (
              <p className="text-xs text-red-600 dark:text-red-400 px-1">{sendError}</p>
            )}

            {recordingVoice ? (
              <VoiceRecorderBar
                onCancel={() => setRecordingVoice(false)}
                onSend={(voice) => handleSendVoice(voice)}
              />
            ) : (
              <div className="w-full flex items-end gap-2">
                <button
                  type="button"
                  {...attachHold.handlers}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (attachHold.shouldSuppressClick()) return;
                    setGifPickerOpen(false);
                    setAttachMenuOpen((v) => !v);
                  }}
                  style={attachHold.style}
                  title="Attachments"
                  aria-label="Attachments"
                  aria-expanded={attachMenuOpen}
                  className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    attachHold.lifting ? 'z-30' : 'z-10'
                  }`}
                >
                  <Plus
                    className={`w-4 h-4 pointer-events-none transition-transform duration-200 ${
                      attachMenuOpen ? 'rotate-45' : ''
                    } ${
                      attachMenuOpen || attachedArticle || pendingMedia.length > 0
                        ? 'opacity-100'
                        : 'opacity-85'
                    }`}
                  />
                </button>

                <div
                  {...msgBarHold.handlers}
                  style={msgBarHold.style}
                  className={`relative flex-1 min-w-0 flex rounded-[20px] ${
                    msgBarHold.lifting ? 'z-30 ' : 'z-10 '
                  }${
                    msgBarHold.held
                      ? 'folio-no-select touch-none'
                      : composerHeight < 132
                        ? 'touch-none'
                        : 'touch-pan-y'
                  }`}
                >
                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    maxLength={2000}
                    placeholder={`Message ${group.name}…`}
                    className={`folio-glass-subtle w-full min-h-10 max-h-[132px] resize-none rounded-[20px] pl-4 pr-12 py-[8px] text-sm leading-[22px] text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 transition-[height] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      msgBarHold.held
                        ? 'folio-no-select pointer-events-none touch-none'
                        : composerHeight < 132
                          ? 'touch-none overflow-hidden'
                          : 'touch-pan-y overflow-y-auto no-scrollbar'
                    }`}
                  />
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      dismissKeyboard();
                      setAttachMenuOpen(false);
                      setGifPickerOpen((v) => !v);
                    }}
                    aria-label="Send a GIF"
                    title="GIFs"
                    className={`absolute right-1.5 bottom-1.5 w-7 h-7 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                      gifPickerOpen
                        ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                        : 'folio-glass-pill text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="w-4 h-4 pointer-events-none"
                      fill="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="2.5"
                        y="5"
                        width="19"
                        height="14"
                        rx="4"
                        stroke="currentColor"
                        strokeWidth="1.65"
                      />
                      <text
                        x="12"
                        y="14.7"
                        textAnchor="middle"
                        fill="currentColor"
                        fontSize="7.4"
                        fontWeight="800"
                        letterSpacing="0.2"
                        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                      >
                        GIF
                      </text>
                    </svg>
                  </button>
                </div>

                <button
                  type="button"
                  {...micHold.handlers}
                  onMouseDown={(e) => e.preventDefault()}
                  style={micHold.style}
                  onClick={() => {
                    if (micHold.shouldSuppressClick()) return;
                    dismissKeyboard();
                    setAttachMenuOpen(false);
                    setGifPickerOpen(false);
                    setRecordingVoice(true);
                  }}
                  aria-label="Record voice message"
                  title="Voice message"
                  className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    micHold.lifting ? 'z-30' : 'z-10'
                  }`}
                >
                  <Mic className="w-4 h-4 pointer-events-none" />
                </button>

                <button
                  type="submit"
                  {...sendHold.handlers}
                  onMouseDown={(e) => e.preventDefault()}
                  style={sendHold.style}
                  aria-disabled={
                    sending || (!draft.trim() && !attachedArticle && pendingMedia.length === 0)
                  }
                  aria-label="Send message"
                  className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    sendHold.lifting ? 'z-30' : 'z-10'
                  } ${sendPulse && !sendHold.lifting ? 'animate-send-pulse' : ''}`}
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 pointer-events-none animate-spin opacity-85" />
                  ) : (
                    <Send
                      className={`w-4 h-4 pointer-events-none transition-opacity ${
                        !draft.trim() && !attachedArticle && pendingMedia.length === 0
                          ? 'opacity-45'
                          : 'opacity-100'
                      }`}
                    />
                  )}
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Subtle Action Toast — exact match to DM toast */}
      {actionToast && (
        <div className="pointer-events-none fixed top-14 left-1/2 -translate-x-1/2 z-[60] folio-glass-pill px-3.5 py-1.5 rounded-full text-xs font-medium text-black dark:text-white animate-folio-enter">
          {actionToast}
        </div>
      )}

      {/* Instagram-style Hold-to-React & Message Actions Overlay — exact match to DM */}
      {activeReactionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Message options"
          onClick={() => {
            if (Date.now() - holdMenuOpenedAtRef.current < 240) return;
            setActiveReactionTarget(null);
          }}
          className="fixed inset-0 z-50 bg-black/25 dark:bg-black/55 backdrop-blur-md flex flex-col justify-center px-4 py-6 overflow-y-auto folio-no-select animate-folio-enter"
        >
          {(() => {
            const { message, isMine } = activeReactionTarget;
            const myCurrent = (reactionsMap[message.id] || {})[profile.uid];
            const { body: focusedBody } = stripReplyPrefix(message.text || '');
            return (
              <div
                className={`max-w-2xl w-full mx-auto flex flex-col gap-2.5 ${
                  isMine ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="folio-glass rounded-full px-2.5 py-1.5 flex items-center gap-1 shadow-2xl"
                >
                  {REACTION_EMOJIS.map((emoji) => {
                    const selected = myCurrent === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleSelectReaction(emoji)}
                        aria-label={`React with ${emoji}`}
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xl transition-transform hover:scale-125 active:scale-95 ${
                          selected ? 'bg-black/10 dark:bg-white/20 scale-110' : ''
                        }`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>

                {/* Focused Preview */}
                <div className={`w-full flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  {message.kind === 'article' && message.articleTitle && (
                    isMine ? (
                      <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[340px] mr-2.5 mb-1">
                        <UnifiedSentBubble
                          withTail={!focusedBody}
                          className="w-full p-3.5 text-[#1A1604] dark:text-[#FEF9C3]"
                        >
                          <p className="text-[10px] font-mono uppercase text-amber-950/65 dark:text-amber-200/75">
                            {message.articleLang || 'en'} · Wikipedia
                          </p>
                          <p className="text-sm font-semibold line-clamp-2 text-neutral-950 dark:text-amber-50 mt-0.5">
                            {message.articleTitle}
                          </p>
                        </UnifiedSentBubble>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveReactionTarget(null);
                          if (message.articleTitle) {
                            onOpenArticle(message.articleTitle, message.articleLang || 'en');
                          }
                        }}
                        className="folio-glass-pill rounded-2xl w-full max-w-[340px] p-3.5 mb-1 text-left cursor-pointer active:scale-[0.99] transition-transform"
                      >
                        <p className="text-[10px] font-mono uppercase text-neutral-400">
                          {message.articleLang || 'en'} · Wikipedia
                        </p>
                        <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white mt-0.5">
                          {message.articleTitle}
                        </p>
                      </button>
                    )
                  )}

                  {focusedBody && (() => {
                    const voice = parseVoiceMessageText(focusedBody);
                    if (voice) {
                      return isMine ? (
                        <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[82%] mr-2.5">
                          <UnifiedSentBubble
                            withTail
                            className="w-full px-3 py-2 text-[#1A1604] dark:text-[#FEF9C3]"
                          >
                            <VoiceMessageBubble
                              chatId={groupId}
                              mediaId={voice.mediaId}
                              durationSec={voice.durationSec}
                              remoteUrl={voice.remoteUrl}
                              peaks={voice.peaks}
                              isMine
                            />
                          </UnifiedSentBubble>
                        </div>
                      ) : (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="folio-glass-pill w-fit max-w-[82%] rounded-2xl px-3 py-2 text-black dark:text-white"
                        >
                          <VoiceMessageBubble
                            chatId={groupId}
                            mediaId={voice.mediaId}
                            durationSec={voice.durationSec}
                            remoteUrl={voice.remoteUrl}
                            peaks={voice.peaks}
                            isMine={false}
                          />
                        </div>
                      );
                    }

                    const gif = parseGifMessageText(focusedBody);
                    if (gif) {
                      const gifNode = (
                        <div
                          style={{ aspectRatio: String(gif.aspectRatio) }}
                          className="relative w-[220px] max-w-full rounded-[14px] overflow-hidden bg-black/10 dark:bg-white/10"
                        >
                          <img
                            src={gif.url}
                            alt={gif.title || 'GIF'}
                            className="w-full h-full object-cover"
                          />
                          <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[9px] font-bold tracking-wider uppercase text-white">
                            GIF
                          </span>
                        </div>
                      );
                      return isMine ? (
                        <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                          <UnifiedSentBubble
                            withTail
                            className="w-full p-1.5 text-[#1A1604] dark:text-[#FEF9C3]"
                          >
                            {gifNode}
                          </UnifiedSentBubble>
                        </div>
                      ) : (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="folio-glass-pill w-fit max-w-[78%] rounded-2xl p-1.5 text-black dark:text-white"
                        >
                          {gifNode}
                        </div>
                      );
                    }

                    const bundle = parseMediaMessageList(focusedBody);
                    if (bundle) {
                      const openFromFocused = (
                        entries: LightboxMediaEntry[],
                        entryIdx: number,
                        allowSave: boolean
                      ) => {
                        setActiveReactionTarget(null);
                        setLightboxGallery({
                          items: entries,
                          index: entryIdx,
                          allowSave,
                        });
                      };
                      return isMine ? (
                        <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                          <UnifiedSentBubble
                            withTail
                            className="w-full p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                          >
                            <ChatMediaView
                              items={bundle.items}
                              caption={bundle.caption}
                              isMine
                              isPreviewOnly
                              onOpenMedia={openFromFocused}
                            />
                          </UnifiedSentBubble>
                        </div>
                      ) : (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="folio-glass-pill w-fit max-w-[78%] rounded-2xl p-2 text-black dark:text-white"
                        >
                          <ChatMediaView
                            items={bundle.items}
                            caption={bundle.caption}
                            isMine={false}
                            isPreviewOnly
                            onOpenMedia={openFromFocused}
                          />
                        </div>
                      );
                    }

                    return isMine ? (
                      <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                        <UnifiedSentBubble
                          withTail
                          className="w-full px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                        >
                          {focusedBody}
                        </UnifiedSentBubble>
                      </div>
                    ) : (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="folio-glass-pill max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words text-black dark:text-white"
                      >
                        {focusedBody}
                      </div>
                    );
                  })()}
                </div>

                {/* Actions Menu */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="folio-glass rounded-2xl w-56 overflow-hidden divide-y divide-black/5 dark:divide-white/10 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => handleReplyToMessage(message, isMine)}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Reply</span>
                    <CornerUpLeft className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>

                  {(message.text || message.articleTitle) && (
                    <button
                      type="button"
                      onClick={() => void handleCopyMessage(message)}
                      className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      <span>Copy</span>
                      <Copy className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                    </button>
                  )}

                  {canDeleteForEveryone(message) && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteMsg(message, 'everyone')}
                      className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-red-600 dark:text-red-400 flex items-center justify-between hover:bg-red-500/10 transition-colors"
                    >
                      <span>Delete for everyone</span>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDeleteMsg(message, 'me')}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-neutral-700 dark:text-neutral-300 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Delete for me</span>
                    <EyeOff className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Lightbox Media Gallery */}
      {lightboxGallery && (() => {
        const current = lightboxGallery.items[lightboxGallery.index];
        if (!current) return null;
        return (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setLightboxGallery(null)}
            className="fixed inset-0 z-50 bg-black/92 flex flex-col items-center justify-center p-4 animate-folio-enter"
          >
            <button
              type="button"
              onClick={() => setLightboxGallery(null)}
              aria-label="Close media viewer"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            {current.kind === 'video' ? (
              <video
                src={current.src}
                controls
                autoPlay
                playsInline
                onClick={(e) => e.stopPropagation()}
                className="max-w-full max-h-[82vh] rounded-2xl"
              />
            ) : (
              <img
                src={current.src}
                alt={current.title || 'Shared media'}
                onClick={(e) => e.stopPropagation()}
                className="max-w-full max-h-[82vh] object-contain rounded-2xl"
              />
            )}
            {lightboxGallery.items.length > 1 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-3 flex items-center gap-2 overflow-x-auto max-w-full"
              >
                {lightboxGallery.items.map((item, idx) => (
                  <button
                    key={`${item.src}-${idx}`}
                    type="button"
                    onClick={() => setLightboxGallery((g) => (g ? { ...g, index: idx } : g))}
                    className={`relative w-10 h-10 rounded-xl overflow-hidden shrink-0 transition-all ${
                      idx === lightboxGallery.index
                        ? 'ring-2 ring-amber-400 scale-105'
                        : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    {item.kind === 'image' ? (
                      <img src={item.src} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <>
                        <video src={item.src} muted playsInline className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <Play className="w-3 h-3 text-white fill-white" />
                        </div>
                      </>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Group Info & Admin Settings Modal */}
      <GroupInfoModal
        isOpen={infoOpen}
        group={group}
        profile={profile}
        suggestedPeers={suggestedPeers}
        onClose={() => setInfoOpen(false)}
        onLeftGroup={() => {
          setInfoOpen(false);
          onLeftGroup();
        }}
      />

      <CameraCaptureModal
        isOpen={Boolean(cameraMode)}
        mode={cameraMode || 'photo'}
        onClose={() => setCameraMode(null)}
        onCapture={(file, kind) => void handleCameraCaptured(file, kind)}
        onFallbackNative={(kind) => {
          if (kind === 'image') cameraPhotoInputRef.current?.click();
          else cameraVideoInputRef.current?.click();
        }}
      />
    </>
  );
};
