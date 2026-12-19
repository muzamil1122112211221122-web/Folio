import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { ActiveTab, Header } from './components/Header';
import { CommandSearch } from './components/CommandSearch';
import { DiscoverView } from './components/DiscoverView';
import { OnThisDayView } from './components/OnThisDayView';
import { SavedView } from './components/SavedView';
import { PeopleView } from './components/PeopleView';
import { ArticleView } from './components/ArticleView';
import { BottomDock } from './components/BottomDock';
import { ChatDrawer } from './components/ChatDrawer';
import { CallOverlay } from './components/CallOverlay';
import { ProfileView } from './components/ProfileView';
import { StoryOverlays } from './components/StoriesStrip';
import { UserProfileModal } from './components/UserProfileModal';
import { AuthModal } from './components/AuthModal';
import { useCallManager } from './services/calls';
import { startOnlinePresence, useOnlineUsers } from './services/presence';
import { cacheStoryViewerProfile, subscribeStories, useActiveStoryAuthorUids } from './services/stories';
import { isMissingSchemaError, logOut, supabase } from './lib/supabase';
import {
  getUserProfile,
  MissingSchemaError,
  publishPublicReaderShelf,
  removeSavedArticleRemote,
  saveArticleRemote,
  subscribeChatThreads,
  subscribeFollowers,
  subscribeFollowing,
  subscribeIncomingFriendRequests,
  subscribeOutgoingFriendRequests,
  subscribeSavedArticles,
} from './services/social';
import { fetchRandomArticleSummary } from './services/wikipedia';
import type {
  ChatThread,
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from './types/social';
import {
  HistoryArticleItem,
  ParsedArticle,
  ReaderPreferences,
  SavedArticleItem,
} from './types/wiki';
import { useKeyboardOpen } from './hooks/useKeyboardOpen';
import { playPaperClick } from './utils/sound';

const STORAGE_KEYS = {
  PREFS: 'folio_preferences_v2',
  SAVED: 'folio_saved_v1',
  HISTORY: 'folio_history_v1',
  RECENT_SEARCHES: 'folio_recent_searches_v1',
  LAST_ARTICLE: 'folio_last_article_v1',
};

const DEFAULT_PREFERENCES: ReaderPreferences = {
  theme: 'light',
  font: 'jakarta',
  size: 'md',
  language: 'en',
  soundEnabled: true,
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

function readArrayStorage<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface RouteState {
  tab: ActiveTab;
  articleTitle: string | null;
  articleLang: string;
  skipHistory?: boolean;
}

function parseHashRoute(defaultLang: string): RouteState {
  const hash = window.location.hash;
  if (hash.startsWith('#article/')) {
    const rest = hash.slice('#article/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx > 0) {
      const lang = decodeURIComponent(rest.slice(0, slashIdx)) || defaultLang;
      const title = decodeURIComponent(rest.slice(slashIdx + 1));
      if (title) {
        return { tab: 'article', articleTitle: title, articleLang: lang };
      }
    }
  }
  if (hash === '#on-this-day') {
    return { tab: 'on-this-day', articleTitle: null, articleLang: defaultLang };
  }
  if (hash === '#saved') {
    return { tab: 'saved', articleTitle: null, articleLang: defaultLang };
  }
  if (hash === '#people') {
    return { tab: 'people', articleTitle: null, articleLang: defaultLang };
  }
  if (hash === '#chat') {
    return { tab: 'chat', articleTitle: null, articleLang: defaultLang };
  }
  if (hash === '#profile') {
    return { tab: 'profile', articleTitle: null, articleLang: defaultLang };
  }
  return { tab: 'discover', articleTitle: null, articleLang: defaultLang };
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white dark:bg-[#0B0B0B] text-black dark:text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
          <h1 className="text-xl font-semibold">Something interrupted Folio.</h1>
          <p className="text-xs text-neutral-500 max-w-sm">
            Please reload the page to restore your reading session.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black"
          >
            Reload Folio
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [preferences, setPreferences] = useState<ReaderPreferences>(() =>
    readStorage(STORAGE_KEYS.PREFS, DEFAULT_PREFERENCES)
  );
  const [localSaved, setLocalSaved] = useState<SavedArticleItem[]>(() =>
    readArrayStorage<SavedArticleItem>(STORAGE_KEYS.SAVED)
  );
  const [remoteSaved, setRemoteSaved] = useState<SavedArticleItem[] | null>(null);

  const [history, setHistory] = useState<HistoryArticleItem[]>(() =>
    readArrayStorage<HistoryArticleItem>(STORAGE_KEYS.HISTORY)
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    readArrayStorage<string>(STORAGE_KEYS.RECENT_SEARCHES)
  );

  const [route, setRoute] = useState<RouteState>(() =>
    parseHashRoute(readStorage(STORAGE_KEYS.PREFS, DEFAULT_PREFERENCES).language)
  );

  const [trail, setTrail] = useState<Array<{ title: string; lang: string }>>(() =>
    route.tab === 'article' && route.articleTitle
      ? [{ title: route.articleTitle, lang: route.articleLang }]
      : []
  );
  const [trailIndex, setTrailIndex] = useState<number>(() =>
    route.tab === 'article' && route.articleTitle ? 0 : -1
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [randomLoading, setRandomLoading] = useState(false);
  const [inChatThread, setInChatThread] = useState(false);
  const [viewedProfileUser, setViewedProfileUser] = useState<HandleProfile | null>(null);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [storyViewerTarget, setStoryViewerTarget] = useState<{
    authorUid: string;
    ts: number;
  } | null>(null);
  const keyboardOpen = useKeyboardOpen();

  // Account, Social, Friend Requests & Real-time Chat State (Supabase)
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('signup');

  const [chatInitialPeer, setChatInitialPeer] = useState<HandleProfile | null>(null);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestItem[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestItem[]>([]);
  const [followers, setFollowers] = useState<FollowEdgeItem[]>([]);
  const [following, setFollowing] = useState<FollowEdgeItem[]>([]);

  // Remember last open article so sharing into Chat works seamlessly even from Home
  const [lastArticle, setLastArticle] = useState<SharedArticlePayload | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LAST_ARTICLE);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SharedArticlePayload;
      return parsed && typeof parsed.title === 'string' && parsed.title ? parsed : null;
    } catch {
      return null;
    }
  });
  const [preattachCurrentArticle, setPreattachCurrentArticle] = useState(false);

  const loadProfileForUser = useCallback(async (user: User | null) => {
    setAuthUser(user);
    if (!user) {
      setProfile(null);
      setMissingSchema(false);
      setRemoteSaved(null);
      setThreads([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setFollowers([]);
      setFollowing([]);
      setAuthReady(true);
      return;
    }

    try {
      const userProfile = await getUserProfile(user.id, user.email || '');
      setMissingSchema(false);
      setProfile(userProfile);
    } catch (err) {
      if (err instanceof MissingSchemaError || isMissingSchemaError(err)) {
        setMissingSchema(true);
      }
      setProfile(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  // Supabase Auth Listener (Compulsory Gate at Start)
  useEffect(() => {
    let active = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      void loadProfileForUser(data.session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      void loadProfileForUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

  // Supabase Realtime & Query Subscriptions (only when authReady & signed in with profile)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;
    cacheStoryViewerProfile(profile);

    const unsubSaved = subscribeSavedArticles(authUser.id, setRemoteSaved);
    const unsubChats = subscribeChatThreads(authUser.id, setThreads);
    const unsubIncoming = subscribeIncomingFriendRequests(authUser.id, setIncomingRequests);
    const unsubOutgoing = subscribeOutgoingFriendRequests(authUser.id, setOutgoingRequests);
    const unsubFollowers = subscribeFollowers(authUser.id, setFollowers);
    const unsubFollowing = subscribeFollowing(authUser.id, setFollowing);
    const unsubStories = subscribeStories(authUser.id, () => {});

    return () => {
      unsubSaved();
      unsubChats();
      unsubIncoming();
      unsubOutgoing();
      unsubFollowers();
      unsubFollowing();
      unsubStories();
    };
  }, [authReady, authUser, profile]);

  const onlineUids = useOnlineUsers();
  const activeStoryUids = useActiveStoryAuthorUids(profile?.uid);
  const callController = useCallManager(profile, preferences.soundEnabled);

  useEffect(() => {
    if (!authReady || !authUser || !profile?.uid) return;
    return startOnlinePresence(profile.uid);
  }, [authReady, authUser, profile?.uid]);

  const savedArticles = profile && remoteSaved !== null ? remoteSaved : localSaved;

  useEffect(() => {
    if (!authReady || !authUser || !profile?.uid) return;
    const timer = window.setTimeout(() => {
      void publishPublicReaderShelf({
        uid: profile.uid,
        read: history,
        saved: savedArticles,
        followersCount: followers.length,
        followingCount: following.length,
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [authReady, authUser, profile?.uid, history, savedArticles, followers.length, following.length]);

  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(preferences));
    } catch {}
  }, [preferences]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SAVED, JSON.stringify(localSaved));
    } catch {}
  }, [localSaved]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
    } catch {}
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.RECENT_SEARCHES, JSON.stringify(recentSearches));
    } catch {}
  }, [recentSearches]);

  useEffect(() => {
    try {
      if (lastArticle) {
        localStorage.setItem(STORAGE_KEYS.LAST_ARTICLE, JSON.stringify(lastArticle));
      }
    } catch {}
  }, [lastArticle]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute(preferences.language);
      setRoute(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [preferences.language]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!profile) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === '/' && !searchOpen && !authModalOpen && route.tab !== 'chat') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile, searchOpen, authModalOpen, route.tab]);

  const updatePreferences = useCallback((next: Partial<ReaderPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...next }));
  }, []);

  useEffect(() => {
    if (route.tab !== 'chat') {
      setInChatThread(false);
    }
  }, [route.tab]);

  const navigateToTab = useCallback(
    (tab: 'discover' | 'on-this-day' | 'saved' | 'people' | 'chat' | 'profile') => {
      window.location.hash = tab === 'discover' ? '#discover' : `#${tab}`;
      setRoute((prev) => ({ ...prev, tab, articleTitle: null }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const openArticle = useCallback(
    (title: string, langOverride?: string, fromSearch = false, skipHistory = false) => {
      const lang = langOverride || preferences.language;
      const cleanTitle = title.replace(/_/g, ' ').trim();
      if (!cleanTitle) return;

      playPaperClick(preferences.soundEnabled);
      window.location.hash = `#article/${encodeURIComponent(lang)}/${encodeURIComponent(
        cleanTitle
      )}`;
      setRoute({
        tab: 'article',
        articleTitle: cleanTitle,
        articleLang: lang,
        skipHistory,
      });
      setLastArticle({ title: cleanTitle, language: lang });

      setTrail((prevTrail) => {
        const sliced = prevTrail.slice(0, trailIndex + 1);
        const last = sliced[sliced.length - 1];
        if (last && last.title === cleanTitle && last.lang === lang) {
          return sliced;
        }
        const updated = [...sliced, { title: cleanTitle, lang }];
        setTrailIndex(updated.length - 1);
        return updated;
      });

      if (fromSearch) {
        setRecentSearches((prev) => {
          const filtered = prev.filter((item) => item.toLowerCase() !== cleanTitle.toLowerCase());
          return [cleanTitle, ...filtered].slice(0, 8);
        });
      }
    },
    [preferences.language, preferences.soundEnabled, trailIndex]
  );

  const handleGoBack = useCallback(() => {
    if (trailIndex > 0) {
      playPaperClick(preferences.soundEnabled);
      const nextIdx = trailIndex - 1;
      const target = trail[nextIdx];
      setTrailIndex(nextIdx);
      window.location.hash = `#article/${encodeURIComponent(target.lang)}/${encodeURIComponent(
        target.title
      )}`;
      setRoute({ tab: 'article', articleTitle: target.title, articleLang: target.lang });
    }
  }, [trail, trailIndex, preferences.soundEnabled]);

  const handleGoForward = useCallback(() => {
    if (trailIndex < trail.length - 1) {
      playPaperClick(preferences.soundEnabled);
      const nextIdx = trailIndex + 1;
      const target = trail[nextIdx];
      setTrailIndex(nextIdx);
      window.location.hash = `#article/${encodeURIComponent(target.lang)}/${encodeURIComponent(
        target.title
      )}`;
      setRoute({ tab: 'article', articleTitle: target.title, articleLang: target.lang });
    }
  }, [trail, trailIndex, preferences.soundEnabled]);

  const handleRandomArticle = useCallback(async () => {
    setRandomLoading(true);
    try {
      const summary = await fetchRandomArticleSummary(preferences.language);
      openArticle(summary.title, preferences.language, false, true);
    } catch {
      openArticle('Voyager program', preferences.language, false, true);
    } finally {
      setRandomLoading(false);
    }
  }, [preferences.language, openArticle]);

  const handleToggleSave = useCallback(
    async (article: ParsedArticle) => {
      const lang = route.articleLang;
      const exists = savedArticles.some(
        (item) => item.title === article.title && item.language === lang
      );

      if (profile && authUser) {
        if (exists) {
          await removeSavedArticleRemote(authUser.id, lang, article.title);
        } else {
          await saveArticleRemote(authUser.id, {
            title: article.title,
            language: lang,
            description: article.description,
            extract: article.extract,
            thumbnail: article.heroImage,
            savedAt: Date.now(),
          });
        }
        return;
      }

      setLocalSaved((prev) => {
        if (exists) {
          return prev.filter(
            (item) => !(item.title === article.title && item.language === lang)
          );
        }
        const nextItem: SavedArticleItem = {
          title: article.title,
          language: lang,
          description: article.description,
          extract: article.extract,
          thumbnail: article.heroImage,
          savedAt: Date.now(),
        };
        return [nextItem, ...prev];
      });
    },
    [route.articleLang, preferences.soundEnabled, savedArticles, profile, authUser]
  );

  const handleRemoveSaved = useCallback(
    async (title: string, lang: string) => {
      if (profile && authUser) {
        await removeSavedArticleRemote(authUser.id, lang, title);
        return;
      }
      setLocalSaved((prev) =>
        prev.filter((s) => !(s.title === title && s.language === lang))
      );
    },
    [profile, authUser]
  );

  const handleRecordHistory = useCallback(
    (article: ParsedArticle) => {
      if (route.skipHistory) return;
      const lang = route.articleLang;
      setHistory((prev) => {
        const filtered = prev.filter(
          (item) => !(item.title === article.title && item.language === lang)
        );
        const nextItem: HistoryArticleItem = {
          title: article.title,
          language: lang,
          description: article.description,
          thumbnail: article.heroImage,
          visitedAt: Date.now(),
        };
        return [nextItem, ...filtered].slice(0, 60);
      });
    },
    [route.articleLang, route.skipHistory]
  );

  const handleArticleLoaded = useCallback(
    (article: ParsedArticle | null) => {
      if (article) {
        setLastArticle({
          title: article.title,
          language: route.articleLang,
          description: article.description,
          extract: article.extract,
          thumbnail: article.heroImage,
        });
      }
    },
    [route.articleLang]
  );

  const isCurrentSaved =
    route.tab === 'article' &&
    Boolean(route.articleTitle) &&
    savedArticles.some(
      (s) => s.title === route.articleTitle && s.language === route.articleLang
    );

  const latestOpenedArticle = useMemo<SharedArticlePayload | null>(() => {
    if (lastArticle) return lastArticle;
    const latestHistory = history[0];
    if (latestHistory) {
      return {
        title: latestHistory.title,
        language: latestHistory.language,
        description: latestHistory.description,
        thumbnail: latestHistory.thumbnail,
      };
    }
    return null;
  }, [lastArticle, history]);

  const totalUnreadCount = useMemo(() => {
    if (!profile) return 0;
    return threads.reduce(
      (sum, t) => (t.unreadByUid === profile.uid ? sum + (t.unreadCount || 1) : sum),
      0
    );
  }, [threads, profile]);

  const handleOpenSendToChat = useCallback(() => {
    setPreattachCurrentArticle(true);
    window.location.hash = '#chat';
    setRoute((prev) => ({ ...prev, tab: 'chat', articleTitle: null }));
  }, []);

  const handleOpenAuth = useCallback((mode: 'login' | 'signup' = 'login') => {
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  }, []);

  const handleStartChatWithPeer = useCallback((peer: HandleProfile) => {
    setViewedProfileUser(null);
    setChatInitialPeer(peer);
    window.location.hash = '#chat';
    setRoute((prev) => ({ ...prev, tab: 'chat', articleTitle: null }));
  }, []);

  const handleOpenStoryAuthor = useCallback((authorUid: string) => {
    setViewedProfileUser(null);
    setStoryViewerTarget({ authorUid, ts: Date.now() });
  }, []);

  const handleOpenStoryComposer = useCallback(() => {
    setViewedProfileUser(null);
    setStoryComposerOpen(true);
  }, []);

  const storyOverlayOpen = storyComposerOpen || Boolean(storyViewerTarget);

  const handleLogout = useCallback(async () => {
    setAuthModalOpen(false);
    await logOut();
  }, []);

  // Splash while checking auth session
  if (!authReady) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#0B0B0B] text-black dark:text-white flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
      </div>
    );
  }

  // Compulsory Create Account / Login Gate at start
  if (!authUser || !profile) {
    return (
      <AppErrorBoundary>
        <AuthModal
          isOpen={true}
          requiredGate={true}
          authUser={authUser}
          profile={profile}
          missingSchema={missingSchema}
          savedCount={savedArticles.length}
          soundEnabled={preferences.soundEnabled}
          initialMode="signup"
          onClose={() => {}}
          onProfileUpdated={(nextProfile) => {
            setMissingSchema(false);
            setProfile(nextProfile);
          }}
          onRetrySchema={() => loadProfileForUser(authUser)}
        />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <div
        className={`min-h-screen flex flex-col bg-white text-black dark:bg-[#0B0B0B] dark:text-white transition-colors duration-200 ${
          route.tab === 'chat' ? 'pb-0' : 'pb-24'
        }`}
      >
        {!(
          storyOverlayOpen ||
          route.tab === 'chat' ||
          route.tab === 'saved' ||
          route.tab === 'people' ||
          route.tab === 'profile'
        ) && (
          <Header
            activeTab={route.tab}
            preferences={preferences}
            profile={profile}
            onUpdatePreferences={updatePreferences}
            onNavigate={navigateToTab}
            onRandomArticle={handleRandomArticle}
            onOpenSearch={() => setSearchOpen(true)}
            onLogout={handleLogout}
            isRandomLoading={randomLoading}
          />
        )}

        <div className="flex-1">
          {route.tab === 'discover' && (
            <DiscoverView
              preferences={preferences}
              onOpenArticle={(title) => openArticle(title, preferences.language, true)}
              onRandomArticle={handleRandomArticle}
            />
          )}

          {route.tab === 'on-this-day' && (
            <OnThisDayView
              language={preferences.language}
              onOpenArticle={(title) => openArticle(title, preferences.language)}
            />
          )}

          {route.tab === 'saved' && (
            <SavedView
              saved={savedArticles}
              history={history}
              onOpenArticle={(title, lang) =>
                openArticle(title, lang || preferences.language)
              }
              onRemoveSaved={handleRemoveSaved}
              onClearHistory={() => setHistory([])}
            />
          )}

          {route.tab === 'people' && (
            <PeopleView
              profile={profile}
              hasFirebaseAuth={Boolean(authUser)}
              incomingRequests={incomingRequests}
              outgoingRequests={outgoingRequests}
              followers={followers}
              following={following}
              soundEnabled={preferences.soundEnabled}
              onOpenAuth={handleOpenAuth}
              onStartChat={handleStartChatWithPeer}
              onOpenProfile={setViewedProfileUser}
              onOpenStory={handleOpenStoryAuthor}
            />
          )}

          {route.tab === 'chat' && (
            <ChatDrawer
              profile={profile}
              threads={threads}
              following={following}
              currentArticle={latestOpenedArticle}
              preattachCurrentArticle={preattachCurrentArticle}
              initialPeer={chatInitialPeer}
              soundEnabled={preferences.soundEnabled}
              keyboardOpen={keyboardOpen}
              onThreadActiveChange={setInChatThread}
              onOpenUserProfile={setViewedProfileUser}
              onOpenStoryAuthor={handleOpenStoryAuthor}
              onOpenStoryComposer={handleOpenStoryComposer}
              onOpenArticle={(title, lang) => openArticle(title, lang || preferences.language)}
              onStartCall={(peer, mode) => void callController.startCall(peer, mode)}
              onClearPreattach={() => setPreattachCurrentArticle(false)}
              onClearInitialPeer={() => setChatInitialPeer(null)}
            />
          )}

          {route.tab === 'profile' && (
            <ProfileView
              profile={profile}
              history={history}
              saved={savedArticles}
              followers={followers}
              following={following}
              soundEnabled={preferences.soundEnabled}
              onOpenArticle={(title, lang) =>
                openArticle(title, lang || preferences.language)
              }
              onRemoveHistory={(title, lang) =>
                setHistory((prev) =>
                  prev.filter((h) => !(h.title === title && h.language === lang))
                )
              }
              onOpenPeople={() => navigateToTab('people')}
              onDiscover={() => navigateToTab('discover')}
              onOpenStory={() => handleOpenStoryAuthor(profile.uid)}
              onAddStory={handleOpenStoryComposer}
              onProfileUpdated={(nextProfile) => setProfile(nextProfile)}
              onLogout={handleLogout}
            />
          )}

          {route.tab === 'article' && route.articleTitle && (
            <ArticleView
              title={route.articleTitle}
              language={route.articleLang}
              preferences={preferences}
              isSaved={isCurrentSaved}
              trail={trail.map((t) => t.title)}
              canGoBack={trailIndex > 0}
              canGoForward={trailIndex < trail.length - 1}
              onGoBack={handleGoBack}
              onGoForward={handleGoForward}
              onNavigateArticle={(nextTitle, lang) =>
                openArticle(nextTitle, lang || route.articleLang)
              }
              onToggleSave={handleToggleSave}
              onUpdatePreferences={updatePreferences}
              onRecordHistory={handleRecordHistory}
              onArticleLoaded={handleArticleLoaded}
              onSendToChat={() => handleOpenSendToChat()}
            />
          )}
        </div>

        {route.tab !== 'chat' && (
          <footer className="border-t border-neutral-100 dark:border-neutral-800/80 mt-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500 dark:text-neutral-400">
              <span>
                Folio · An uncluttered encyclopedia reader powered by open Wikipedia knowledge
              </span>
              <span>
                Content licensed under{' '}
                <a
                  href="https://creativecommons.org/licenses/by-sa/4.0/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-black dark:hover:text-white"
                >
                  CC BY-SA 4.0
                </a>
              </span>
            </div>
          </footer>
        )}

        <CommandSearch
          isOpen={searchOpen}
          language={preferences.language}
          recentSearches={recentSearches}
          onClose={() => setSearchOpen(false)}
          onSelectArticle={(title) => openArticle(title, preferences.language, true)}
          onRandomArticle={handleRandomArticle}
        />

        <BottomDock
          activeTab={route.tab}
          chatOpen={route.tab === 'chat'}
          accountOpen={authModalOpen}
          unreadCount={totalUnreadCount}
          requestCount={incomingRequests.length}
          hasActiveArticle={route.tab === 'article' && Boolean(lastArticle)}
          hidden={keyboardOpen || storyOverlayOpen || (route.tab === 'chat' && inChatThread)}
          profile={profile}
          onNavigate={navigateToTab}
          onToggleChat={() =>
            navigateToTab(route.tab === 'chat' ? 'discover' : 'chat')
          }
          onShareArticleToChat={handleOpenSendToChat}
          onOpenAccount={() =>
            profile ? navigateToTab('profile') : handleOpenAuth('login')
          }
        />

        <AuthModal
          isOpen={authModalOpen}
          authUser={authUser}
          profile={profile}
          missingSchema={missingSchema}
          savedCount={savedArticles.length}
          soundEnabled={preferences.soundEnabled}
          initialMode={authInitialMode}
          onClose={() => setAuthModalOpen(false)}
          onProfileUpdated={(nextProfile) => {
            setMissingSchema(false);
            setProfile(nextProfile);
          }}
          onRetrySchema={() => loadProfileForUser(authUser)}
        />

        <CallOverlay call={callController} onlineUids={onlineUids} />

        <UserProfileModal
          user={viewedProfileUser}
          me={profile}
          onlineUids={onlineUids}
          activeStoryUids={activeStoryUids}
          followers={followers}
          following={following}
          incomingRequests={incomingRequests}
          outgoingRequests={outgoingRequests}
          soundEnabled={preferences.soundEnabled}
          onOpenArticle={(title, lang) => {
            setViewedProfileUser(null);
            openArticle(title, lang || preferences.language);
          }}
          onClose={() => setViewedProfileUser(null)}
          onStartChat={handleStartChatWithPeer}
          onStartCall={(peer, mode) => {
            setViewedProfileUser(null);
            void callController.startCall(peer, mode);
          }}
          onViewStory={handleOpenStoryAuthor}
        />

        <StoryOverlays
          profile={profile}
          onlineUids={onlineUids}
          following={following}
          followers={followers}
          threads={threads}
          composerOpen={storyComposerOpen}
          viewerTarget={storyViewerTarget}
          onCloseComposer={() => setStoryComposerOpen(false)}
          onCloseViewer={() => setStoryViewerTarget(null)}
          onOpenProfile={setViewedProfileUser}
        />
      </div>
    </AppErrorBoundary>
  );
}
