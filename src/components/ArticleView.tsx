import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Images,
  List,
  MapPin,
  Send,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { fetchArticleSummary, fetchFullArticle } from '../services/wikipedia';
import {
  ArticleMediaItem,
  CitationItem,
  ParsedArticle,
  ReaderPreferences,
  WikiSummary,
} from '../types/wiki';
import { cleanWikiText } from '../utils/text';

interface ArticleViewProps {
  title: string;
  language: string;
  preferences: ReaderPreferences;
  isSaved: boolean;
  trail: string[];
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onNavigateArticle: (title: string, lang?: string) => void;
  onToggleSave: (article: ParsedArticle) => void;
  onUpdatePreferences: (next: Partial<ReaderPreferences>) => void;
  onRecordHistory: (article: ParsedArticle) => void;
  onArticleLoaded?: (article: ParsedArticle | null) => void;
  onSendToChat?: (article: ParsedArticle) => void;
}

interface HoverPreviewState {
  title: string;
  summary: WikiSummary | null;
  loading: boolean;
  x: number;
  y: number;
}

export const ArticleView: React.FC<ArticleViewProps> = ({
  title,
  language,
  preferences,
  isSaved,
  trail,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onNavigateArticle,
  onToggleSave,
  onUpdatePreferences,
  onRecordHistory,
  onArticleLoaded,
  onSendToChat,
}) => {
  const [article, setArticle] = useState<ParsedArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('');
  const [tocOpen, setTocOpen] = useState(false);
  const [factsExpanded, setFactsExpanded] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [langFilter, setLangFilter] = useState('');
  const [copied, setCopied] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const closeHoverTimerRef = useRef<number | null>(null);

  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const proseRef = useRef<HTMLDivElement>(null);
  const floatingBarRef = useRef<HTMLDivElement>(null);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  useEffect(() => {
    return () => stopSpeech();
  }, [title, language, stopSpeech]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActiveCitation(null);
    setHoverPreview(null);
    setLightboxIndex(null);
    setTocOpen(false);
    setLangMenuOpen(false);
    setFactsExpanded(false);
    setRefsOpen(false);
    onArticleLoaded?.(null);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

    fetchFullArticle(title, language, controller.signal)
      .then((parsed) => {
        setArticle(parsed);
        onRecordHistory(parsed);
        onArticleLoaded?.(parsed);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Unable to load this article.');
        }
      })
      .finally(() => {
        setLoading(false);
      });

    return () => {
      controller.abort();
      onArticleLoaded?.(null);
    };
  }, [title, language]);

  useEffect(() => {
    const onScroll = () => {
      const docHeight =
        document.documentElement.scrollHeight - document.documentElement.clientHeight;
      if (docHeight > 0) {
        setScrollProgress(Math.min(100, Math.max(0, (window.scrollY / docHeight) * 100)));
      }

      if (article?.sections.length && proseRef.current) {
        let current = '';
        for (const sec of article.sections) {
          const el = document.getElementById(sec.anchor);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= 160) {
              current = sec.anchor;
            }
          }
        }
        setActiveSection(current);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [article]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (floatingBarRef.current && !floatingBarRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
        setTocOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (lightboxIndex === null || !article) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % article.mediaGallery.length
        );
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + article.mediaGallery.length) % article.mediaGallery.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIndex, article]);

  const toggleSpeech = () => {
    if (!article || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(
      `${article.displayTitle}. ${article.plainTextForSpeech.slice(0, 12000)}`
    );
    utterance.lang = language;
    utterance.rate = 1;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setIsSpeaking(true);
  };

  const handleShare = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const scrollToSection = (anchor: string) => {
    const el = document.getElementById(anchor);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTocOpen(false);
    }
  };

  const handleProseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    const imgEl = target.closest('img[data-gallery-src]') as HTMLImageElement | null;
    if (imgEl && article) {
      const src = imgEl.getAttribute('data-gallery-src');
      const idx = article.mediaGallery.findIndex((m) => m.src === src);
      if (idx >= 0) {
        e.preventDefault();
        setLightboxIndex(idx);
        return;
      }
    }

    const citeLink = target.closest('a[data-citation-id]') as HTMLAnchorElement | null;
    if (citeLink && article) {
      e.preventDefault();
      const citeId = citeLink.getAttribute('data-citation-id') || '';
      const cite = article.citations[citeId];
      if (cite) {
        setActiveCitation(cite);
      }
      return;
    }

    const wikiLink = target.closest('a[data-wiki-title]') as HTMLAnchorElement | null;
    if (wikiLink) {
      e.preventDefault();
      const nextTitle = wikiLink.getAttribute('data-wiki-title');
      if (nextTitle) {
        setHoverPreview(null);
        onNavigateArticle(nextTitle, language);
      }
    }
  };

  const handleProseMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const wikiLink = target.closest('a[data-wiki-title]') as HTMLAnchorElement | null;
    if (!wikiLink) return;

    if (closeHoverTimerRef.current) {
      window.clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }

    const nextTitle = wikiLink.getAttribute('data-wiki-title');
    if (!nextTitle) return;

    const rect = wikiLink.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 336, Math.max(16, rect.left));
    const y = rect.bottom + 10 > window.innerHeight - 200 ? rect.top - 170 : rect.bottom + 8;

    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(async () => {
      setHoverPreview({ title: nextTitle, summary: null, loading: true, x, y });
      const summary = await fetchArticleSummary(nextTitle, language);
      setHoverPreview((curr) =>
        curr && curr.title === nextTitle ? { ...curr, summary, loading: false } : curr
      );
    }, 280);
  };

  const handleProseMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (!target.closest('a[data-wiki-title]')) return;
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    closeHoverTimerRef.current = window.setTimeout(() => {
      setHoverPreview(null);
    }, 220);
  };

  const filteredLangLinks = useMemo(() => {
    if (!article) return [];
    const q = langFilter.trim().toLowerCase();
    if (!q) return article.langLinks;
    return article.langLinks.filter(
      (l) =>
        l.autonym.toLowerCase().includes(q) ||
        l.lang.toLowerCase().includes(q) ||
        l.title.toLowerCase().includes(q)
    );
  }, [article, langFilter]);

  const proseClasses = [
    'folio-prose',
    preferences.font === 'dm' ? 'folio-alt' : '',
    preferences.size === 'sm'
      ? 'folio-size-sm'
      : preferences.size === 'lg'
        ? 'folio-size-lg'
        : 'folio-size-md',
  ].join(' ');

  if (loading) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6 animate-pulse">
        <div className="h-10 w-64 mx-auto bg-neutral-100 dark:bg-neutral-900 rounded-full" />
        <div className="h-10 w-3/4 bg-neutral-100 dark:bg-neutral-900 rounded" />
        <div className="h-56 w-full bg-neutral-100 dark:bg-neutral-900 rounded-2xl" />
        <div className="space-y-3 pt-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-4 bg-neutral-100 dark:bg-neutral-900 rounded w-full" />
          ))}
        </div>
      </main>
    );
  }

  if (error || !article) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-20 text-center space-y-5 animate-folio-enter">
        <h1 className="text-3xl font-semibold text-black dark:text-white">
          Article unavailable
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {error || 'We could not locate that entry in this edition.'}
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          {canGoBack && (
            <button
              type="button"
              onClick={onGoBack}
              className="folio-glass-subtle px-4 py-2 rounded-full text-sm font-medium active:scale-95 transition-all"
            >
              Go back
            </button>
          )}
          <a
            href={`https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-sm font-medium bg-black text-white dark:bg-white dark:text-black"
          >
            <span>Check on Wikipedia</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </main>
    );
  }

  const formattedUpdate = article.timestamp
    ? new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date(article.timestamp))
    : null;

  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const visibleFactRows = article.infobox
    ? factsExpanded
      ? article.infobox.rows
      : article.infobox.rows.slice(0, 6)
    : [];

  return (
    <div className="relative animate-folio-enter">
      {/* Subtle Top Reading Progress Line */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 h-[2px] z-50 pointer-events-none"
      >
        <div
          className="h-full bg-black dark:bg-white transition-[width] duration-75"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>

      {/* Floating Frosted-Glass Pill Bar */}
      <div className="sticky top-[3.75rem] sm:top-[4.25rem] z-30 flex justify-center px-3 sm:px-6 pt-2 pointer-events-none">
        <div ref={floatingBarRef} className="relative max-w-full pointer-events-auto">
          <div className="folio-glass rounded-full px-2 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            {/* Back / Forward */}
            <button
              type="button"
              onClick={onGoBack}
              disabled={!canGoBack}
              aria-label="Back in reading trail"
              className="p-1.5 rounded-full text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-95 transition-all shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onGoForward}
              disabled={!canGoForward}
              aria-label="Forward in reading trail"
              className="p-1.5 rounded-full text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-95 transition-all shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
            </button>

            {trail.length > 1 && (
              <>
                <span className="hidden md:inline-block h-4 w-px bg-black/10 dark:bg-white/15 mx-0.5 shrink-0" />
                <button
                  type="button"
                  onClick={() => onNavigateArticle(trail[trail.length - 2], language)}
                  className="hidden md:inline-flex items-center px-2 py-1 text-xs text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white truncate max-w-[110px] shrink-0"
                  title={`Back to ${cleanWikiText(trail[trail.length - 2])}`}
                >
                  {cleanWikiText(trail[trail.length - 2])}
                </button>
              </>
            )}

            <span className="h-4 w-px bg-black/10 dark:bg-white/15 mx-0.5 shrink-0" />

            {/* Chapters */}
            {article.sections.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTocOpen((v) => !v);
                  setLangMenuOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                  tocOpen
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chapters</span>
              </button>
            )}

            {/* Language */}
            {article.langLinks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLangMenuOpen((v) => !v);
                  setTocOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                  langMenuOpen
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{language.toUpperCase()}</span>
              </button>
            )}

            {/* Listen */}
            {speechSupported && (
              <button
                type="button"
                onClick={toggleSpeech}
                title={isSpeaking ? 'Stop audio narration' : 'Listen to article'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                  isSpeaking
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Listen</span>
                  </>
                )}
              </button>
            )}

            {/* Save */}
            <button
              type="button"
              onClick={() => onToggleSave(article)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                isSaved
                  ? 'bg-black text-white dark:bg-white dark:text-black'
                  : 'text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              {isSaved ? (
                <>
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>Save</span>
                </>
              )}
            </button>

            {/* Share */}
            <button
              type="button"
              onClick={handleShare}
              title="Copy link to article"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all whitespace-nowrap shrink-0"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Share'}</span>
            </button>

            {/* Discuss in Chat */}
            {onSendToChat && (
              <button
                type="button"
                onClick={() => onSendToChat(article)}
                title="Send this article in chat"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chat</span>
              </button>
            )}
          </div>

          {/* Chapters Frosted Glass Popover */}
          {tocOpen && article.sections.length > 0 && (
            <div className="folio-glass absolute left-1/2 -translate-x-1/2 mt-2 w-72 max-w-[calc(100vw-2rem)] p-2 rounded-2xl z-40 max-h-72 overflow-y-auto space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  setTocOpen(false);
                }}
                className={`block w-full text-left px-3 py-1.5 rounded-xl text-xs transition-colors truncate ${
                  activeSection === ''
                    ? 'font-semibold bg-black/10 dark:bg-white/15 text-black dark:text-white'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                Overview
              </button>
              {article.sections.map((sec) => (
                <button
                  key={sec.index}
                  type="button"
                  onClick={() => scrollToSection(sec.anchor)}
                  className={`block w-full text-left px-3 py-1.5 rounded-xl text-xs transition-colors truncate ${
                    Number(sec.level) >= 3 ? 'pl-6' : ''
                  } ${
                    activeSection === sec.anchor
                      ? 'font-semibold bg-black/10 dark:bg-white/15 text-black dark:text-white'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  {cleanWikiText(sec.line)}
                </button>
              ))}
            </div>
          )}

          {/* Language Frosted Glass Popover */}
          {langMenuOpen && article.langLinks.length > 0 && (
            <div className="folio-glass absolute left-1/2 -translate-x-1/2 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl z-40 overflow-hidden">
              <div className="p-2 border-b border-black/[0.06] dark:border-white/[0.08]">
                <input
                  type="text"
                  value={langFilter}
                  onChange={(e) => setLangFilter(e.target.value)}
                  placeholder={`Filter ${article.langLinks.length} languages…`}
                  className="w-full px-3 py-1.5 text-xs rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-black dark:text-white focus:outline-none"
                />
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {filteredLangLinks.map((ll) => (
                  <button
                    key={ll.lang}
                    type="button"
                    onClick={() => {
                      setLangMenuOpen(false);
                      setLangFilter('');
                      onUpdatePreferences({ language: ll.lang });
                      onNavigateArticle(ll.title, ll.lang);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-black dark:text-white truncate">
                      {ll.autonym}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-neutral-500 uppercase shrink-0">
                      {ll.lang}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modern Single-Column Editorial Reader */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular">
            <span>{article.readingTimeMinutes} min read</span>
            <span aria-hidden="true">·</span>
            <span>{article.wordCount.toLocaleString()} words</span>
            {formattedUpdate && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formattedUpdate}</span>
              </>
            )}
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight text-black dark:text-white text-balance leading-[1.12]">
            {cleanWikiText(article.displayTitle, article.title)}
          </h1>

          {article.description && (
            <p className="text-base sm:text-lg text-neutral-500 dark:text-neutral-400 leading-relaxed">
              {cleanWikiText(article.description)}
            </p>
          )}

          {article.heroImage && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => article.mediaGallery.length > 0 && setLightboxIndex(0)}
                className="w-full rounded-2xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 border border-black/[0.08] dark:border-white/[0.1] block group relative active:scale-[0.99] transition-transform duration-150"
              >
                <img
                  src={article.heroImage}
                  alt={article.heroImageAlt || article.displayTitle}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[400px] object-cover group-hover:scale-[1.015] transition-transform duration-300"
                />
                {article.mediaGallery.length > 1 && (
                  <span className="folio-glass absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-black dark:text-white">
                    <Images className="w-3.5 h-3.5" />
                    <span>{article.mediaGallery.length} photos</span>
                  </span>
                )}
              </button>
              {article.infobox?.image?.caption && (
                <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                  {article.infobox.image.caption}
                </p>
              )}
            </div>
          )}
        </header>

        {/* Frosted Key Facts Card */}
        {article.infobox && article.infobox.rows.length > 0 && (
          <section className="folio-glass p-5 rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Key Facts
              </h2>
              {article.coordinates && (
                <a
                  href={`https://www.openstreetmap.org/?mlat=${article.coordinates.lat}&mlon=${article.coordinates.lon}#map=11/${article.coordinates.lat}/${article.coordinates.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-black dark:text-white hover:underline font-mono-tabular"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>
                    {article.coordinates.lat.toFixed(2)}, {article.coordinates.lon.toFixed(2)}
                  </span>
                </a>
              )}
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
              {visibleFactRows.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="pb-2.5 border-b border-black/[0.06] dark:border-white/[0.08]"
                >
                  <dt className="font-medium text-neutral-500 dark:text-neutral-400 mb-0.5">
                    {row.label}
                  </dt>
                  <dd className="text-black dark:text-white font-medium break-words">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>

            {article.infobox.rows.length > 6 && (
              <button
                type="button"
                onClick={() => setFactsExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-black dark:text-white hover:underline"
              >
                <span>
                  {factsExpanded
                    ? 'Show fewer facts'
                    : `Show all ${article.infobox.rows.length} facts`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    factsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </section>
        )}

        {/* Main Clean Article Prose */}
        <article>
          <div
            ref={proseRef}
            onClick={handleProseClick}
            onMouseOver={handleProseMouseOver}
            onMouseOut={handleProseMouseOut}
            className={`${proseClasses} text-black dark:text-white`}
            dangerouslySetInnerHTML={{ __html: article.cleanHtml }}
          />
        </article>

        {/* Collapsible References */}
        {article.citationList.length > 0 && (
          <section
            id="folio-references"
            className="pt-6 border-t border-neutral-200/80 dark:border-neutral-800"
          >
            <button
              type="button"
              onClick={() => setRefsOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left py-2"
            >
              <h2 className="text-lg font-semibold text-black dark:text-white">
                References &amp; Sources ({article.citationList.length})
              </h2>
              <ChevronDown
                className={`w-5 h-5 text-neutral-500 transition-transform ${
                  refsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {refsOpen && (
              <ol className="mt-4 space-y-2.5 text-xs text-neutral-600 dark:text-neutral-400">
                {article.citationList.map((cite) => (
                  <li key={cite.id} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="font-mono-tabular text-neutral-400 shrink-0 w-7">
                      [{cite.number}]
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <span>{cite.text}</span>
                      {cite.url && (
                        <div>
                          <a
                            href={cite.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-black dark:text-white font-medium hover:underline"
                          >
                            <span>External source</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {/* Categories */}
        {article.categories.length > 0 && (
          <section className="pt-6 border-t border-neutral-200/80 dark:border-neutral-800">
            <div className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              <span className="font-medium text-black dark:text-white mr-2">Topics:</span>
              {article.categories.map((cat, idx) => (
                <React.Fragment key={cat}>
                  {idx > 0 && <span aria-hidden="true"> · </span>}
                  <span>{cat}</span>
                </React.Fragment>
              ))}
            </div>
          </section>
        )}

        {/* Continue Exploring */}
        {article.related.length > 0 && (
          <section className="pt-8 border-t border-neutral-200/80 dark:border-neutral-800 space-y-4">
            <h2 className="text-xl font-semibold text-black dark:text-white">
              Continue Exploring
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {article.related.slice(0, 4).map((rel) => (
                <button
                  key={rel.title}
                  type="button"
                  onClick={() => onNavigateArticle(rel.title, language)}
                  className="folio-glass text-left p-4 rounded-2xl transition-all duration-150 active:scale-[0.98] flex items-start gap-3.5"
                >
                  {rel.thumbnail?.source && (
                    <img
                      src={rel.thumbnail.source}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium text-sm text-black dark:text-white truncate">
                      {cleanWikiText(rel.displaytitle, rel.title)}
                    </div>
                    {rel.description && (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">
                        {cleanWikiText(rel.description)}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Article Attribution */}
        <footer className="pt-6 border-t border-neutral-200/80 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500 dark:text-neutral-400">
          <span>
            Text available under CC BY-SA 4.0 · Sourced live from Wikipedia contributors
          </span>
          <a
            href={article.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-black dark:text-white hover:underline"
          >
            <span>View original page</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </footer>
      </main>

      {/* Link Hover Preview Card (Frosted Glass) */}
      {hoverPreview && (
        <div
          onMouseEnter={() => {
            if (closeHoverTimerRef.current) {
              window.clearTimeout(closeHoverTimerRef.current);
              closeHoverTimerRef.current = null;
            }
          }}
          onMouseLeave={() => setHoverPreview(null)}
          style={{ left: hoverPreview.x, top: hoverPreview.y }}
          className="folio-glass fixed z-50 w-80 p-3.5 rounded-2xl pointer-events-auto"
        >
          {hoverPreview.loading && (
            <div className="text-xs text-neutral-500 py-2">Loading preview…</div>
          )}
          {!hoverPreview.loading && hoverPreview.summary && (
            <div className="space-y-2.5">
              <div className="flex items-start gap-3">
                {hoverPreview.summary.thumbnail?.source && (
                  <img
                    src={hoverPreview.summary.thumbnail.source}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                  />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-black dark:text-white leading-snug">
                    {cleanWikiText(hoverPreview.summary.displaytitle, hoverPreview.title)}
                  </div>
                  {hoverPreview.summary.description && (
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                      {cleanWikiText(hoverPreview.summary.description)}
                    </div>
                  )}
                </div>
              </div>
              {hoverPreview.summary.extract && (
                <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 line-clamp-3">
                  {cleanWikiText(hoverPreview.summary.extract)}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setHoverPreview(null);
                  onNavigateArticle(hoverPreview.title, language);
                }}
                className="text-xs font-medium text-black dark:text-white hover:underline"
              >
                Open article →
              </button>
            </div>
          )}
          {!hoverPreview.loading && !hoverPreview.summary && (
            <div className="text-xs text-neutral-500">Click to open &ldquo;{hoverPreview.title}&rdquo;.</div>
          )}
        </div>
      )}

      {/* Inline Citation Popover (Frosted Glass) */}
      {activeCitation && (
        <div
          className="folio-glass fixed bottom-6 right-6 z-50 w-[calc(100%-3rem)] max-w-md p-4 rounded-2xl space-y-2"
          role="dialog"
          aria-label={`Source ${activeCitation.number}`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono-tabular text-xs font-semibold text-black dark:text-white">
              Source [{activeCitation.number}]
            </span>
            <button
              type="button"
              onClick={() => setActiveCitation(null)}
              aria-label="Close citation"
              className="p-1 text-neutral-500 hover:text-black dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-neutral-800 dark:text-neutral-200">
            {activeCitation.text}
          </p>
          {activeCitation.url && (
            <a
              href={activeCitation.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-black dark:text-white hover:underline pt-1"
            >
              <span>Open cited source</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxIndex !== null && article.mediaGallery[lightboxIndex] && (
        <LightboxModal
          items={article.mediaGallery}
          currentIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
        />
      )}
    </div>
  );
};

interface LightboxModalProps {
  items: ArticleMediaItem[];
  currentIndex: number;
  onClose: () => void;
  onChangeIndex: (idx: number) => void;
}

const LightboxModal: React.FC<LightboxModalProps> = ({
  items,
  currentIndex,
  onClose,
  onChangeIndex,
}) => {
  const current = items[currentIndex];
  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-8"
      style={{ WebkitBackdropFilter: 'blur(16px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl flex flex-col items-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between text-xs text-neutral-300">
          <span className="font-mono-tabular">
            {currentIndex + 1} / {items.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media viewer"
            className="p-2 rounded-full hover:bg-white/10 text-neutral-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative w-full flex items-center justify-center">
          {items.length > 1 && (
            <button
              type="button"
              onClick={() =>
                onChangeIndex((currentIndex - 1 + items.length) % items.length)
              }
              aria-label="Previous image"
              className="p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white mr-3 shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <img
            src={current.src}
            alt={current.alt}
            referrerPolicy="no-referrer"
            className="max-h-[72vh] max-w-full rounded-xl object-contain bg-neutral-900"
          />

          {items.length > 1 && (
            <button
              type="button"
              onClick={() => onChangeIndex((currentIndex + 1) % items.length)}
              aria-label="Next image"
              className="p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white ml-3 shrink-0"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>

        {(current.caption || current.alt) && (
          <p className="text-xs sm:text-sm text-neutral-300 text-center max-w-2xl leading-relaxed">
            {current.caption || current.alt}
          </p>
        )}
      </div>
    </div>
  );
};
