import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Loader2,
  MessageCircle,
  Search,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  getHandleProfile,
  makeChatId,
  markChatAsRead,
  normalizeHandle,
  searchHandlesByPrefix,
  sendChatMessage,
  subscribeChatMessages,
} from '../services/social';
import type {
  ChatMessage,
  ChatThread,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { playMessageSendSound } from '../utils/sound';

interface ChatDrawerProps {
  profile: UserProfile;
  threads: ChatThread[];
  currentArticle: SharedArticlePayload | null;
  preattachCurrentArticle: boolean;
  initialPeer: HandleProfile | null;
  soundEnabled: boolean;
  keyboardOpen?: boolean;
  onThreadActiveChange?: (active: boolean) => void;
  onOpenArticle: (title: string, language?: string) => void;
  onClearPreattach: () => void;
  onClearInitialPeer: () => void;
}

function getSimplePeriodLabel(ms: number): string {
  const now = new Date();
  const d = new Date(ms);

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';

  if (d.getFullYear() === now.getFullYear()) {
    if (d.getMonth() === now.getMonth()) return 'This month';
    if (d.getMonth() === now.getMonth() - 1) return 'Last month';
    return d.toLocaleDateString(undefined, { month: 'long' });
  }

  if (now.getFullYear() - d.getFullYear() === 1) return 'Last year';
  return String(d.getFullYear());
}

function formatSimpleAgo(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;

  const now = new Date();
  const d = new Date(ms);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  if (d.getFullYear() === now.getFullYear()) {
    if (d.getMonth() === now.getMonth()) return 'This month';
    if (d.getMonth() === now.getMonth() - 1) return 'Last month';
    return d.toLocaleDateString(undefined, { month: 'short' });
  }
  if (now.getFullYear() - d.getFullYear() === 1) return 'Last year';
  return String(d.getFullYear());
}

function formatTinyClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function buildUnifiedSentBubblePath(w: number, h: number, withTail: boolean): string {
  const r = Math.max(8, Math.min(h * 0.5, w * 0.48, Math.max(10, w - 16)));
  if (!withTail) {
    return (
      `M ${r} 0 ` +
      `L ${w - r} 0 ` +
      `A ${r} ${r} 0 0 1 ${w} ${r} ` +
      `L ${w} ${h - r} ` +
      `A ${r} ${r} 0 0 1 ${w - r} ${h} ` +
      `L ${r} ${h} ` +
      `A ${r} ${r} 0 0 1 0 ${h - r} ` +
      `L 0 ${r} ` +
      `A ${r} ${r} 0 0 1 ${r} 0 Z`
    );
  }

  const tailJoinX = Math.max(r + 1, w - 14);
  const tuckX = Math.max(tailJoinX + 3, w - 4.8);
  const tuckQCtrlX = (tailJoinX + tuckX) * 0.5;
  const tailStartY = Math.max(r, h - 15);
  const tipX = w + 6.5;

  return (
    `M ${r} 0 ` +
    `L ${w - r} 0 ` +
    `A ${r} ${r} 0 0 1 ${w} ${r} ` +
    `L ${w} ${tailStartY} ` +
    `C ${w} ${h - 5.5}, ${w + 2} ${h - 1.5}, ${tipX} ${h} ` +
    `C ${w + 2} ${h}, ${w - 2.2} ${h - 0.8}, ${tuckX} ${h - 3.2} ` +
    `Q ${tuckQCtrlX} ${h}, ${tailJoinX} ${h} ` +
    `L ${r} ${h} ` +
    `A ${r} ${r} 0 0 1 0 ${h - r} ` +
    `L 0 ${r} ` +
    `A ${r} ${r} 0 0 1 ${r} 0 Z`
  );
}

interface UnifiedSentBubbleProps {
  withTail?: boolean;
  cornerTime?: string;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const UnifiedSentBubble: React.FC<UnifiedSentBubbleProps> = ({
  withTail = true,
  cornerTime,
  className = '',
  onClick,
  children,
}) => {
  const clipUid = useId().replace(/:/g, '');
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bubblePath = useMemo(() => {
    if (size.w <= 0 || size.h <= 0) return '';
    return buildUnifiedSentBubblePath(size.w, size.h, withTail);
  }, [size.w, size.h, withTail]);

  const fallbackClass = size.w === 0 ? 'folio-glass-yellow rounded-3xl rounded-br-[4px]' : '';

  const backdropLayer =
    bubblePath && size.w > 0 && size.h > 0 ? (
      <>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 folio-glass-yellow-fill"
          style={{
            width: withTail ? size.w + 7 : size.w,
            height: size.h,
            clipPath: `path('${bubblePath}')`,
            WebkitClipPath: `path('${bubblePath}')`,
          }}
        />
        <svg
          aria-hidden="true"
          width={size.w + (withTail ? 9 : 2)}
          height={size.h + 2}
          viewBox={`-1 -1 ${size.w + (withTail ? 9 : 2)} ${size.h + 2}`}
          className="pointer-events-none absolute -top-[1px] -left-[1px] overflow-visible folio-sent-svg-shadow"
        >
          <defs>
            <clipPath id={clipUid}>
              <path d={bubblePath} />
            </clipPath>
          </defs>
          {/* Crisp inner frosted white specular rim */}
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="2.2"
            clipPath={`url(#${clipUid})`}
            className="folio-glass-yellow-inner-rim"
          />
          {/* Delicate outer glass hairline border */}
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="1"
            className="folio-glass-yellow-border"
          />
        </svg>
      </>
    ) : null;

  const cornerTimeEl = cornerTime ? (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute bottom-[2.5px] right-[11px] z-20 text-[8px] leading-none font-medium tabular-nums text-amber-950/55 dark:text-amber-100/55"
    >
      {cornerTime}
    </span>
  ) : null;

  if (onClick) {
    return (
      <div ref={hostRef} className={`relative ${fallbackClass} ${className}`}>
        {backdropLayer}
        <button
          type="button"
          onClick={onClick}
          className="relative z-10 w-full text-left block cursor-pointer"
        >
          {children}
        </button>
        {cornerTimeEl}
      </div>
    );
  }

  return (
    <div ref={hostRef} className={`relative ${fallbackClass} ${className}`}>
      {backdropLayer}
      <div className="relative z-10">{children}</div>
      {cornerTimeEl}
    </div>
  );
};

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  profile,
  threads,
  currentArticle,
  preattachCurrentArticle,
  initialPeer,
  soundEnabled,
  keyboardOpen = false,
  onThreadActiveChange,
  onOpenArticle,
  onClearPreattach,
  onClearInitialPeer,
}) => {
  const [selectedPeer, setSelectedPeer] = useState<HandleProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState<HandleProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const [draft, setDraft] = useState('');
  const [attachedArticle, setAttachedArticle] = useState<SharedArticlePayload | null>(null);
  const [sending, setSending] = useState(false);
  const [sendPulse, setSendPulse] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const optimisticRef = useRef<ChatMessage[]>([]);
  optimisticRef.current = optimisticMessages;
  const seededChatRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const popKeysRef = useRef<Set<string>>(new Set());
  const stableKeyByDbIdRef = useRef<Map<string, string>>(new Map());

  // Notify parent when an actual chat thread is open vs inbox list
  useEffect(() => {
    onThreadActiveChange?.(Boolean(selectedPeer));
    return () => {
      onThreadActiveChange?.(false);
    };
  }, [selectedPeer, onThreadActiveChange]);

  // Sync preselected peer (e.g. clicking Message in Accounts & Friends)
  useEffect(() => {
    if (initialPeer) {
      setSelectedPeer(initialPeer);
      onClearInitialPeer();
    }
  }, [initialPeer, onClearInitialPeer]);

  // Sync preattach trigger (e.g. clicking "Send article" from ArticleView or BottomDock)
  useEffect(() => {
    if (preattachCurrentArticle && currentArticle) {
      setAttachedArticle(currentArticle);
      onClearPreattach();
    }
  }, [preattachCurrentArticle, currentArticle, onClearPreattach]);

  // Search handles directory
  useEffect(() => {
    let cancelled = false;
    setSearchingUsers(true);
    const timer = window.setTimeout(async () => {
      try {
        const clean = normalizeHandle(searchQuery);
        let results = await searchHandlesByPrefix(clean);
        if (clean.length >= 3 && !results.some((r) => r.handle === clean)) {
          const exact = await getHandleProfile(clean);
          if (exact) results = [exact, ...results];
        }
        if (!cancelled) {
          setDirectoryResults(results.filter((u) => u.uid !== profile.uid));
        }
      } catch {
        if (!cancelled) setDirectoryResults([]);
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profile.uid, searchQuery]);

  const activeChatId = useMemo(() => {
    if (!selectedPeer) return null;
    return makeChatId(profile.uid, selectedPeer.uid);
  }, [profile.uid, selectedPeer]);

  const activeThread = useMemo(() => {
    if (!activeChatId) return null;
    return threads.find((t) => t.chatId === activeChatId) || null;
  }, [threads, activeChatId]);

  const activeThreadExists = Boolean(activeThread);

  // Reset animation tracking when switching threads
  useEffect(() => {
    setOptimisticMessages([]);
    seededChatRef.current = null;
    seenIdsRef.current = new Set();
    popKeysRef.current = new Set();
    stableKeyByDbIdRef.current = new Map();
  }, [activeChatId]);

  // Only subscribe to messages when the chat thread exists in Firestore
  useEffect(() => {
    if (!activeChatId || !activeThreadExists) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    const unsub = subscribeChatMessages(
      activeChatId,
      (nextMsgs) => {
        const currentOptimistic = [...optimisticRef.current];
        const consumedOptIds = new Set<string>();
        const isFirstSeed = seededChatRef.current !== activeChatId;

        for (const msg of nextMsgs) {
          if (!seenIdsRef.current.has(msg.id)) {
            const matchIdx = currentOptimistic.findIndex(
              (opt) =>
                !consumedOptIds.has(opt.id) &&
                opt.senderUid === msg.senderUid &&
                opt.kind === msg.kind &&
                opt.text === msg.text &&
                (opt.articleTitle || '') === (msg.articleTitle || '')
            );
            if (matchIdx >= 0) {
              const matchedOpt = currentOptimistic[matchIdx];
              consumedOptIds.add(matchedOpt.id);
              stableKeyByDbIdRef.current.set(msg.id, matchedOpt.id);
              popKeysRef.current.add(matchedOpt.id);
            } else if (!isFirstSeed) {
              popKeysRef.current.add(msg.id);
            }
          }
          seenIdsRef.current.add(msg.id);
        }

        seededChatRef.current = activeChatId;
        if (consumedOptIds.size > 0) {
          setOptimisticMessages((prev) => prev.filter((opt) => !consumedOptIds.has(opt.id)));
        }
        setMessages(nextMsgs);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        setSendError(err.message || 'Could not load messages.');
      }
    );
    return () => unsub();
  }, [activeChatId, activeThreadExists]);

  useEffect(() => {
    if (activeThread && activeThread.unreadByUid === profile.uid) {
      void markChatAsRead(activeThread, profile.uid);
    }
  }, [profile.uid, activeThread]);

  const displayedMessages = useMemo(() => {
    return [...messages, ...optimisticMessages];
  }, [messages, optimisticMessages]);

  const scrollToMaxBottom = (smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) {
      endRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
      return;
    }
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    if (smooth && typeof el.scrollTo === 'function') {
      el.scrollTo({ top: maxTop, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  };

  useEffect(() => {
    if (!selectedPeer || displayedMessages.length === 0) return;
    const raf = window.requestAnimationFrame(() => scrollToMaxBottom(true));
    const timer = window.setTimeout(() => scrollToMaxBottom(false), 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [displayedMessages.length, selectedPeer]);

  useEffect(() => {
    if (!keyboardOpen || !selectedPeer) return;
    const timer = window.setTimeout(() => {
      scrollToMaxBottom(true);
    }, 100);
    const settleTimer = window.setTimeout(() => {
      scrollToMaxBottom(false);
    }, 280);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(settleTimer);
    };
  }, [keyboardOpen, selectedPeer]);

  const openThreadWith = (peer: HandleProfile) => {
    setSendError(null);
    setSelectedPeer(peer);
  };

  const openExistingThread = (thread: ChatThread) => {
    const isSelf = thread.uidA === thread.uidB;
    const isMeA = thread.uidA === profile.uid;
    if (isSelf) {
      openThreadWith({
        uid: profile.uid,
        handle: profile.handle,
        displayName: `${profile.displayName} (Saved Notes)`,
        avatarColor: profile.avatarColor,
        bio: profile.bio,
      });
      return;
    }
    openThreadWith({
      uid: isMeA ? thread.uidB : thread.uidA,
      handle: isMeA ? thread.handleB : thread.handleA,
      displayName: isMeA ? thread.displayNameB : thread.displayNameA,
      avatarColor: isMeA ? thread.avatarColorB : thread.avatarColorA,
      bio: '',
    });
  };

  const handleSend = async (e?: React.FormEvent, instantArticle?: SharedArticlePayload) => {
    if (e) e.preventDefault();
    if (!selectedPeer) return;

    const articleToSend = instantArticle || attachedArticle || undefined;
    const textToSend = instantArticle ? '' : draft.trim();
    if (!articleToSend && !textToSend) return;

    const tempId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticItem: ChatMessage = {
      id: tempId,
      senderUid: profile.uid,
      senderHandle: profile.handle,
      kind: articleToSend ? 'article' : 'text',
      text: textToSend,
      articleTitle: articleToSend?.title || '',
      articleLang: articleToSend?.language || '',
      articleDescription: articleToSend?.description || '',
      articleExtract: articleToSend?.extract || '',
      articleThumbnail: articleToSend?.thumbnail || '',
      createdAt: Date.now(),
    };

    popKeysRef.current.add(tempId);
    setOptimisticMessages((prev) => [...prev, optimisticItem]);
    playMessageSendSound(soundEnabled);
    setSendPulse(false);
    window.requestAnimationFrame(() => {
      setSendPulse(true);
      scrollToMaxBottom(true);
      window.setTimeout(() => scrollToMaxBottom(false), 140);
      window.setTimeout(() => setSendPulse(false), 300);
    });

    const prevDraft = draft;
    const prevAttached = attachedArticle;
    if (!instantArticle) {
      setDraft('');
      setAttachedArticle(null);
    }

    setSending(true);
    setSendError(null);
    try {
      await sendChatMessage({
        me: profile,
        peer: selectedPeer,
        text: textToSend,
        article: articleToSend,
      });
    } catch (err) {
      setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== tempId));
      if (!instantArticle) {
        setDraft((cur) => cur || prevDraft);
        setAttachedArticle((cur) => cur || prevAttached);
      }
      let friendly = 'Message could not be sent. Please try again.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          friendly = parsed.error || friendly;
        } catch {
          friendly = err.message || friendly;
        }
      }
      setSendError(friendly);
    } finally {
      setSending(false);
    }
  };

  const selfNotesPeer: HandleProfile = {
    uid: profile.uid,
    handle: profile.handle,
    displayName: `${profile.displayName} (Notes)`,
    avatarColor: profile.avatarColor,
    bio: 'Personal notes & saved article clips',
  };

  return (
    <main
      aria-label="Folio Chat"
      className="fixed inset-0 z-30 bg-white dark:bg-[#0B0B0B] flex flex-col animate-folio-enter"
    >
      <div className="h-full w-full overflow-hidden flex flex-col md:grid md:grid-cols-[320px_1fr]">
        {/* LEFT PANE: INBOX & SEARCH BY HANDLE */}
        <div
          className={`flex flex-col min-h-0 pt-16 sm:pt-20 transition-[padding-bottom] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] md:border-r border-black/5 dark:border-white/10 ${
            keyboardOpen
              ? 'pb-2 sm:pb-3'
              : 'pb-[max(5rem,calc(env(safe-area-inset-bottom)+4.5rem))] sm:pb-24'
          } ${
            selectedPeer ? 'hidden md:flex' : 'flex-1 flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-black/5 dark:border-white/10">
            <h1 className="text-base font-semibold text-black dark:text-white truncate">
              {profile.displayName}
            </h1>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              Messages &amp; shared articles
            </p>
          </div>

          <div className="px-3.5 pt-3 pb-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search @handle to start chat…"
                className="folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
            </div>

            {currentArticle && (
              <div className="mt-2.5 folio-glass-subtle rounded-2xl px-3 py-2 flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                <p className="text-[11px] text-neutral-700 dark:text-neutral-300 truncate">
                  Ready to share: <span className="font-semibold">{currentArticle.title}</span>
                </p>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-3">
            {/* Quick Personal Notes Space */}
            {!searchQuery.trim() && (
              <button
                type="button"
                onClick={() => openThreadWith(selfNotesPeer)}
                className={`w-full text-left px-3 py-2.5 rounded-2xl transition-colors flex items-center gap-3 active:scale-[0.99] ${
                  selectedPeer?.uid === profile.uid
                    ? 'bg-black/8 dark:bg-white/12'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <div className="folio-glass-pill w-10 h-10 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                  <Bookmark className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-black dark:text-white truncate">
                    Saved Notes
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    Keep article thoughts, notes, &amp; links for yourself.
                  </p>
                </div>
              </button>
            )}

            {/* Recent Conversations */}
            {threads.length > 0 && !searchQuery.trim() && (
              <div className="space-y-1">
                <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Recent chats
                </p>
                {threads
                  .filter((t) => t.uidA !== t.uidB)
                  .map((thread) => {
                    const isMeA = thread.uidA === profile.uid;
                    const peerUid = isMeA ? thread.uidB : thread.uidA;
                    const peerName = isMeA ? thread.displayNameB : thread.displayNameA;
                    const peerColor = isMeA ? thread.avatarColorB : thread.avatarColorA;
                    const hasUnread =
                      thread.unreadByUid === profile.uid && thread.unreadCount > 0;
                    const isActive = selectedPeer?.uid === peerUid;

                    return (
                      <button
                        key={thread.chatId}
                        type="button"
                        onClick={() => openExistingThread(thread)}
                        className={`w-full text-left px-3 py-2.5 rounded-2xl transition-colors flex items-center gap-3 active:scale-[0.99] ${
                          isActive
                            ? 'bg-black/8 dark:bg-white/12'
                            : 'hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-semibold shrink-0"
                          style={{ backgroundColor: peerColor }}
                        >
                          {peerName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-black dark:text-white truncate">
                              {peerName}
                            </span>
                            <span className="text-[10px] text-neutral-400 shrink-0 tabular-nums">
                              {formatSimpleAgo(thread.lastMessageAt)}
                            </span>
                          </div>
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              hasUnread
                                ? 'font-semibold text-black dark:text-white'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {thread.lastMessageText}
                          </p>
                        </div>
                        {hasUnread && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-black text-white dark:bg-white dark:text-black text-[10px] font-semibold flex items-center justify-center shrink-0">
                            {thread.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}

            {/* People Directory */}
            <div className="space-y-1">
              <div className="px-2 pt-1 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  {searchQuery.trim() ? 'Matching @handles' : 'People on Folio'}
                </p>
                {searchingUsers && <Loader2 className="w-3 h-3 animate-spin text-neutral-400" />}
              </div>

              {directoryResults.length === 0 && !searchingUsers ? (
                <p className="px-3 py-3 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                  {searchQuery.trim()
                    ? `No reader found for "@${normalizeHandle(searchQuery)}".`
                    : 'Share your @handle with friends so they can join Folio, follow you, and chat!'}
                </p>
              ) : (
                directoryResults.map((user) => (
                  <button
                    key={user.uid}
                    type="button"
                    onClick={() => openThreadWith(user)}
                    className="w-full text-left px-3 py-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                  >
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                      style={{ backgroundColor: user.avatarColor }}
                    >
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-black dark:text-white truncate">
                        {user.displayName}
                      </p>
                    </div>
                    <span className="folio-glass-pill px-2.5 py-1 rounded-full text-[11px] font-medium text-neutral-700 dark:text-neutral-200 shrink-0">
                      Chat
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* RIGHT PANE: CONVERSATION */}
        <div
          className={`flex-col min-h-0 ${
            selectedPeer
              ? 'flex-1 flex pt-[env(safe-area-inset-top)] pb-[max(0.5rem,env(safe-area-inset-bottom))]'
              : 'hidden md:flex md:pt-20 md:pb-24'
          }`}
        >
          {!selectedPeer ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="folio-glass-pill w-12 h-12 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300">
                <MessageCircle className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-black dark:text-white">
                Select a conversation
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs">
                Pick a chat, open your Saved Notes, or search any @handle to message and share articles.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPeer(null);
                      setSendError(null);
                    }}
                    aria-label="Back to chats"
                    className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 shrink-0 active:scale-95 transition-transform"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                    style={{ backgroundColor: selectedPeer.avatarColor }}
                  >
                    {selectedPeer.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-black dark:text-white truncate">
                      {selectedPeer.displayName}
                    </p>
                  </div>
                </div>
              </div>

              {/* Live In-Article Quick Share Banner */}
              {currentArticle && (
                <div className="px-4 pt-3">
                  <div className="folio-glass-subtle rounded-2xl p-2.5 flex items-center justify-between gap-3 max-w-2xl mx-auto">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {currentArticle.thumbnail ? (
                        <img
                          src={currentArticle.thumbnail}
                          alt=""
                          className="w-9 h-9 rounded-xl object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-xl bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4 text-neutral-500" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                          Reading now
                        </p>
                        <p className="text-xs font-semibold text-black dark:text-white truncate">
                          {currentArticle.title}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSend(undefined, currentArticle)}
                      disabled={sending}
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black shrink-0 active:scale-95 transition-all disabled:opacity-50"
                    >
                      Send article
                    </button>
                  </div>
                </div>
              )}

              {/* Messages Stream */}
              <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-4">
                <div className="max-w-2xl mx-auto space-y-3 min-h-full flex flex-col justify-end">
                  {messagesLoading && displayedMessages.length === 0 ? (
                    <div className="h-full flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
                    </div>
                  ) : displayedMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                      <p className="text-sm font-medium text-black dark:text-white">
                        Say hello to {selectedPeer.displayName}!
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Send a message, or drop an encyclopedia article right into this chat!
                      </p>
                    </div>
                  ) : (
                    displayedMessages.map((msg, idx) => {
                      const isMine = msg.senderUid === profile.uid;
                      const isLast = idx === displayedMessages.length - 1;
                      const periodLabel = getSimplePeriodLabel(msg.createdAt);
                      const prevPeriodLabel =
                        idx > 0 ? getSimplePeriodLabel(displayedMessages[idx - 1].createdAt) : null;
                      const showPeriodHeader = periodLabel !== prevPeriodLabel;
                      const renderKey = stableKeyByDbIdRef.current.get(msg.id) || msg.id;
                      const shouldPop =
                        popKeysRef.current.has(renderKey) || popKeysRef.current.has(msg.id);
                      const popClass = shouldPop
                        ? isMine
                          ? 'animate-msg-pop-sent'
                          : 'animate-msg-pop-received'
                        : '';
                      return (
                        <React.Fragment key={renderKey}>
                          {showPeriodHeader && (
                            <div className="flex justify-center pt-2 pb-1">
                              <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                                {periodLabel}
                              </span>
                            </div>
                          )}
                          <div
                            className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${popClass}`}
                          >
                              {msg.kind === 'article' && msg.articleTitle && (
                                isMine ? (
                                  <UnifiedSentBubble
                                    withTail={!msg.text}
                                    cornerTime={!isLast && !msg.text ? formatTinyClock(msg.createdAt) : undefined}
                                    onClick={() => {
                                      if (!msg.articleTitle) return;
                                      onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                                    }}
                                    className="mr-2.5 w-full max-w-[340px] p-3.5 mb-1 text-[#1A1604] dark:text-[#FEF9C3] transition-all group active:scale-[0.99] hover:brightness-[0.98] dark:hover:brightness-110"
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
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!msg.articleTitle) return;
                                      onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                                    }}
                                    className="relative bg-transparent border border-black/10 dark:border-white/15 rounded-2xl hover:bg-black/[0.03] dark:hover:bg-white/[0.04] w-full max-w-[340px] p-3.5 mb-1 text-left transition-all group active:scale-[0.99]"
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
                                          <span className="text-[10px] font-mono uppercase text-neutral-400">
                                            {msg.articleLang || 'en'} · Wikipedia
                                          </span>
                                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-neutral-400 group-hover:text-black dark:group-hover:text-white" />
                                        </div>
                                        <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white">
                                          {msg.articleTitle}
                                        </p>
                                        {msg.articleDescription && (
                                          <p className="text-xs line-clamp-2 text-neutral-500 dark:text-neutral-400">
                                            {msg.articleDescription}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                    {!isLast && !msg.text && (
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute bottom-1 right-3 text-[8px] leading-none font-medium tabular-nums text-neutral-400/80"
                                      >
                                        {formatTinyClock(msg.createdAt)}
                                      </span>
                                    )}
                                  </button>
                                )
                              )}

                              {msg.text && (
                                isMine ? (
                                  <UnifiedSentBubble
                                    withTail
                                    cornerTime={!isLast ? formatTinyClock(msg.createdAt) : undefined}
                                    className="w-fit max-w-[78%] mr-2.5 px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                                  >
                                    {msg.text}
                                  </UnifiedSentBubble>
                                ) : (
                                  <div className="max-w-[78%] text-sm leading-relaxed break-words bg-transparent px-1 py-1 text-black dark:text-white">
                                    <span>{msg.text}</span>
                                    {!isLast && (
                                      <span
                                        aria-hidden="true"
                                        className="ml-1.5 text-[8px] leading-none font-medium tabular-nums text-neutral-400/75"
                                      >
                                        {formatTinyClock(msg.createdAt)}
                                      </span>
                                    )}
                                  </div>
                                )
                              )}
                              {isLast && (
                                <span
                                  className={`text-[10px] text-neutral-400 mt-1 tabular-nums ${
                                    isMine ? 'pr-3.5 pl-1' : 'px-1'
                                  }`}
                                >
                                  {formatSimpleAgo(msg.createdAt)}
                                </span>
                              )}
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
                  <div ref={endRef} />
                </div>
              </div>

              {/* Composer (no divider line above message bar) */}
              <form onSubmit={(e) => handleSend(e)} className="px-3 sm:px-5 pt-2 pb-2">
                <div className="max-w-2xl mx-auto space-y-2">
                  {attachedArticle && (
                    <div className="folio-glass-pill px-3.5 py-1.5 rounded-full flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-black dark:text-white">
                        Attaching:{' '}
                        <span className="font-semibold">{attachedArticle.title}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachedArticle(null)}
                        className="text-neutral-500 hover:text-black dark:hover:text-white"
                        aria-label="Remove attached article"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {sendError && (
                    <p className="text-xs text-red-600 dark:text-red-400 px-1">{sendError}</p>
                  )}

                  <div className="flex items-center gap-2">
                    {currentArticle && (
                      <button
                        type="button"
                        onClick={() =>
                          setAttachedArticle((prev) =>
                            prev?.title === currentArticle.title ? null : currentArticle
                          )
                        }
                        title="Attach current article"
                        aria-label="Attach current article"
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                          attachedArticle
                            ? 'bg-black text-white dark:bg-white dark:text-black'
                            : 'folio-glass-pill text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}

                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={2000}
                      placeholder={`Message ${selectedPeer.displayName}…`}
                      className="folio-glass-subtle flex-1 min-w-0 rounded-full px-4 py-2.5 text-sm text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                    />

                    <button
                      type="submit"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      disabled={!draft.trim() && !attachedArticle}
                      aria-label="Send message"
                      className={`w-10 h-10 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-35 ${
                        sendPulse ? 'animate-send-pulse' : ''
                      }`}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
};
