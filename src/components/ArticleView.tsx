import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Home,
  Images,
  List,
  MapPin,
  Send,
  X,
} from 'lucide-react';
import { fetchFullArticle } from '../services/wikipedia';
import {
  ArticleMediaItem,
  CitationItem,
  ParsedArticle,
  ReaderPreferences,
} from '../types/wiki';
import { cleanWikiText } from '../utils/text';

interface ArticleRailButtonProps {
  disabled?: boolean;
  active?: boolean;
  ariaLabel: string;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}

const ArticleRailButton: React.FC<ArticleRailButtonProps> = ({
  disabled = false,
  active = false,
  ariaLabel,
  title,
  onClick,
  children,
}) => (
  <button
    type="button"
    disabled={disabled}
    aria-label={ariaLabel}
    title={title ?? ariaLabel}
    onClick={onClick}
    className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors disabled:opacity-30 ${
      active
        ? 'bg-black text-white dark:bg-white dark:text-black'
        : 'text-neutral-800 dark:text-neutral-200 hover:bg-black/[0.06] dark:hover:bg-white/10'
    }`}
  >
    {children}
  </button>
);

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
  onClose?: () => void;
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
  onClose,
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
  const [refsOpen, setRefsOpen] = useState(false);

  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const proseRef = useRef<HTMLDivElement>(null);
  const floatingBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActiveCitation(null);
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
        onNavigateArticle(nextTitle, language);
      }
    }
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

  const visibleFactRows = article.infobox
    ? factsExpanded
      ? article.infobox.rows
      : article.infobox.rows.slice(0, 6)
    : [];

  return (
    <div className="relative animate-folio-enter">
      {/* Top Frosted-Glass Reading Progress Pill Bar */}
      <div
        aria-hidden="true"
        className="fixed top-0 inset-x-0 z-30 pointer-events-none flex justify-center px-4 pt-[max(0.75rem,env(safe-area-inset-top))]"
      >
        <div className="folio-glass relative rounded-full p-1.5 w-full max-w-[260px] sm:max-w-[340px] shadow-[0_12px_32px_-10px_rgba(0,0,0,0.18)] dark:shadow-[0_14px_36px_-8px_rgba(0,0,0,0.6)] backdrop-blur-2xl">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-white/60 via-white/15 to-white/40 dark:from-white/[0.14] dark:via-white/[0.03] dark:to-white/[0.09] ring-1 ring-inset ring-white/80 dark:ring-white/15"
          />
          <div className="relative z-10 h-2 w-full rounded-full bg-black/[0.06] dark:bg-white/[0.09] overflow-hidden">
            <div
              className={`folio-glass-yellow h-full rounded-full transition-[width,opacity] duration-100 ${
                scrollProgress > 0.2 ? 'opacity-100' : 'opacity-0'
              }`}
              style={{ width: `${scrollProgress}%` }}
            />
          </div>
        </div>
      </div>

      {/* Vertical Frosted-Glass Pill Bar (Right Side) */}
      <div className="fixed right-2.5 sm:right-4 top-1/2 -translate-y-1/2 z-30 pointer-events-none">
        <div ref={floatingBarRef} className="relative pointer-events-auto">
          <div className="folio-glass relative rounded-full p-1.5 flex flex-col items-center gap-1 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.2)] dark:shadow-[0_16px_42px_-8px_rgba(0,0,0,0.65)] backdrop-blur-2xl">
            {/* Inner specular frosted glass rim & sheen */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-white/60 via-white/15 to-white/40 dark:from-white/[0.14] dark:via-white/[0.03] dark:to-white/[0.09] ring-1 ring-inset ring-white/80 dark:ring-white/15"
            />

            {/* Close Article / Back to Home (Top) */}
            {onClose && (
              <>
                <ArticleRailButton onClick={onClose} ariaLabel="Close article">
                  <Home className="w-4 h-4 pointer-events-none" />
                </ArticleRailButton>
                <span className="relative z-10 w-5 h-px bg-black/10 dark:bg-white/15 my-0.5 shrink-0" />
              </>
            )}

            {/* Back / Forward */}
            <ArticleRailButton
              onClick={onGoBack}
              disabled={!canGoBack}
              ariaLabel="Back in reading trail"
              title={
                trail.length > 1
                  ? `Back to ${cleanWikiText(trail[trail.length - 2])}`
                  : 'Back in reading trail'
              }
            >
              <ArrowLeft className="w-4 h-4 pointer-events-none" />
            </ArticleRailButton>
            <ArticleRailButton
              onClick={onGoForward}
              disabled={!canGoForward}
              ariaLabel="Forward in reading trail"
            >
              <ArrowRight className="w-4 h-4 pointer-events-none" />
            </ArticleRailButton>

            <span className="relative z-10 w-5 h-px bg-black/10 dark:bg-white/15 my-0.5 shrink-0" />

            {/* Chapters */}
            {article.sections.length > 0 && (
              <ArticleRailButton
                active={tocOpen}
                onClick={() => {
                  setTocOpen((v) => !v);
                  setLangMenuOpen(false);
                }}
                ariaLabel="Chapters"
              >
                <List className="w-4 h-4 pointer-events-none" />
              </ArticleRailButton>
            )}

            {/* Language */}
            {article.langLinks.length > 0 && (
              <ArticleRailButton
                active={langMenuOpen}
                onClick={() => {
                  setLangMenuOpen((v) => !v);
                  setTocOpen(false);
                }}
                ariaLabel={`Language (${language.toUpperCase()})`}
              >
                <span className="text-[10px] font-bold tracking-wide leading-none pointer-events-none">
                  {language.toUpperCase()}
                </span>
              </ArticleRailButton>
            )}

            {/* Save */}
            <ArticleRailButton
              active={isSaved}
              onClick={() => onToggleSave(article)}
              ariaLabel={isSaved ? 'Remove from saved' : 'Save article'}
            >
              {isSaved ? (
                <BookmarkCheck className="w-4 h-4 pointer-events-none" />
              ) : (
                <Bookmark className="w-4 h-4 pointer-events-none" />
              )}
            </ArticleRailButton>

            {/* Discuss in Chat */}
            {onSendToChat && (
              <ArticleRailButton
                onClick={() => onSendToChat(article)}
                ariaLabel="Send this article in chat"
              >
                <Send className="w-4 h-4 pointer-events-none" />
              </ArticleRailButton>
            )}
          </div>

          {/* Chapters Frosted Glass Popover */}
          {tocOpen && article.sections.length > 0 && (
            <div className="folio-glass absolute right-full mr-2.5 top-1/2 -translate-y-1/2 w-64 sm:w-72 max-w-[calc(100vw-4.75rem)] p-2 rounded-2xl z-40 max-h-72 overflow-y-auto space-y-0.5">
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
            <div className="folio-glass absolute right-full mr-2.5 top-1/2 -translate-y-1/2 w-64 sm:w-72 max-w-[calc(100vw-4.75rem)] rounded-2xl z-40 overflow-hidden">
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
      <main className="max-w-3xl mx-auto pl-4 pr-[4.25rem] sm:pl-6 sm:pr-[5rem] lg:px-6 pt-[calc(3.75rem+env(safe-area-inset-top))] sm:pt-16 pb-10 space-y-8">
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

        <div className="pt-4 flex justify-end">
          <a
            href={article.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white hover:underline"
          >
            <span>View original page</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </main>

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
