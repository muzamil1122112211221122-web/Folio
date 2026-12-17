import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, Shuffle } from 'lucide-react';
import { fetchFeaturedFeed, searchArticles } from '../services/wikipedia';
import {
  FeaturedFeed,
  ReaderPreferences,
  SUPPORTED_LANGUAGES,
  WikiSearchResult,
} from '../types/wiki';
import { cleanWikiText } from '../utils/text';

interface DiscoverViewProps {
  preferences: ReaderPreferences;
  onOpenArticle: (title: string) => void;
  onRandomArticle: () => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  preferences,
  onOpenArticle,
  onRandomArticle,
}) => {
  const [feed, setFeed] = useState<FeaturedFeed | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [inlineQuery, setInlineQuery] = useState('');
  const [inlineResults, setInlineResults] = useState<WikiSearchResult[]>([]);
  const [inlineOpen, setInlineOpen] = useState(false);
  const [inlineLoading, setInlineLoading] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setFeedLoading(true);
    setFeedError(null);
    fetchFeaturedFeed(preferences.language)
      .then((data) => {
        if (active) setFeed(data);
      })
      .catch(() => {
        if (active) setFeedError('Daily highlights are temporarily unavailable.');
      })
      .finally(() => {
        if (active) setFeedLoading(false);
      });
    return () => {
      active = false;
    };
  }, [preferences.language]);

  useEffect(() => {
    const trimmed = inlineQuery.trim();
    if (!trimmed) {
      setInlineResults([]);
      setInlineLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setInlineLoading(true);
      try {
        const res = await searchArticles(trimmed, preferences.language, controller.signal);
        setInlineResults(res);
      } catch {
        // Ignore abort errors
      } finally {
        setInlineLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [inlineQuery, preferences.language]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setInlineOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === preferences.language) || SUPPORTED_LANGUAGES[0];

  const handleInlineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inlineResults.length > 0) {
      onOpenArticle(inlineResults[0].title);
      setInlineOpen(false);
    } else if (inlineQuery.trim()) {
      onOpenArticle(inlineQuery.trim());
      setInlineOpen(false);
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-14 animate-folio-enter">
      {/* Uncluttered Center Search Masthead */}
      <section className="max-w-2xl mx-auto text-center space-y-6">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-black dark:text-white text-balance leading-tight">
          Search anything. Read clearly.
        </h1>

        <div ref={searchBoxRef} className="relative text-left">
          <form onSubmit={handleInlineSubmit}>
            <div className="folio-glass flex items-center rounded-full px-2 py-1.5 focus-within:ring-2 focus-within:ring-black/15 dark:focus-within:ring-white/20 transition-all">
              <Search className="w-4.5 h-4.5 text-neutral-400 ml-3.5 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={inlineQuery}
                onFocus={() => setInlineOpen(true)}
                onChange={(e) => {
                  setInlineQuery(e.target.value);
                  setInlineOpen(true);
                }}
                placeholder={`Search ${currentLang.name} encyclopedia…`}
                className="w-full px-3 py-2.5 bg-transparent text-sm sm:text-base text-black dark:text-white placeholder:text-neutral-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={onRandomArticle}
                title="Open a random article"
                className="folio-glass-pill px-4 py-2 rounded-full text-xs font-medium text-black dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Random</span>
              </button>
            </div>
          </form>

          {inlineOpen && inlineQuery.trim().length > 0 && (
            <div className="folio-glass absolute left-0 right-0 mt-2 rounded-2xl z-30 overflow-hidden divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {inlineLoading && inlineResults.length === 0 && (
                <div className="px-4 py-4 text-sm text-neutral-500">Searching…</div>
              )}
              {!inlineLoading && inlineResults.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenArticle(inlineQuery.trim());
                    setInlineOpen(false);
                  }}
                  className="w-full text-left px-4 py-3.5 text-sm font-medium text-black dark:text-white hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between active:scale-[0.99] transition-all"
                >
                  <span>Read &ldquo;{inlineQuery.trim()}&rdquo;</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              {inlineResults.slice(0, 6).map((item) => (
                <button
                  key={item.pageid}
                  type="button"
                  onClick={() => {
                    onOpenArticle(item.title);
                    setInlineOpen(false);
                  }}
                  className="w-full text-left px-4 py-3 flex items-center gap-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 active:scale-[0.99] transition-all"
                >
                  {item.thumbnail?.source ? (
                    <img
                      src={item.thumbnail.source}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-lg object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0 font-semibold text-sm text-neutral-500">
                      {cleanWikiText(item.title).charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-black dark:text-white truncate">
                      {cleanWikiText(item.title)}
                    </div>
                    {(item.description || item.extract) && (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {cleanWikiText(item.description || item.extract)}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Daily Curated Feed */}
      {feedLoading && (
        <section className="border-t border-neutral-100 dark:border-neutral-800/80 pt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-4 w-36 bg-neutral-100 dark:bg-neutral-800 rounded" />
            <div className="h-9 w-3/4 bg-neutral-100 dark:bg-neutral-800 rounded" />
            <div className="h-24 w-full bg-neutral-100 dark:bg-neutral-800 rounded" />
          </div>
          <div className="lg:col-span-5 h-64 bg-neutral-100 dark:bg-neutral-800 rounded-2xl" />
        </section>
      )}

      {!feedLoading && feedError && (
        <section className="border-t border-neutral-100 dark:border-neutral-800/80 pt-10 text-center text-sm text-neutral-500">
          {feedError}
        </section>
      )}

      {!feedLoading && feed && (
        <div className="space-y-14">
          {/* Tier 1: Featured Article Frosted Glass Card */}
          {feed.tfa && (
            <section className="pt-2">
              <div className="folio-glass rounded-3xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                <div className="lg:col-span-7 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Featured Article
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-black dark:text-white text-balance leading-snug">
                      {cleanWikiText(feed.tfa.displaytitle, feed.tfa.title)}
                    </h2>
                    {feed.tfa.description && (
                      <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
                        {cleanWikiText(feed.tfa.description)}
                      </p>
                    )}
                    <p className="text-base leading-relaxed text-neutral-700 dark:text-neutral-300 line-clamp-4">
                      {cleanWikiText(feed.tfa.extract)}
                    </p>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenArticle(feed.tfa!.title)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 text-sm font-medium transition-all duration-150 active:scale-95 whitespace-nowrap"
                    >
                      <span>Read article</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <button
                    type="button"
                    onClick={() => onOpenArticle(feed.tfa!.title)}
                    className="w-full h-full min-h-[220px] rounded-2xl overflow-hidden bg-neutral-100/70 dark:bg-neutral-900/70 border border-black/[0.06] dark:border-white/[0.08] block group text-left active:scale-[0.985] transition-all duration-150"
                  >
                    {feed.tfa.originalimage?.source || feed.tfa.thumbnail?.source ? (
                      <img
                        src={feed.tfa.originalimage?.source || feed.tfa.thumbnail?.source}
                        alt={cleanWikiText(feed.tfa.title)}
                        referrerPolicy="no-referrer"
                        className="w-full h-full max-h-[340px] object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-8 font-semibold text-4xl text-neutral-400">
                        {cleanWikiText(feed.tfa.title).charAt(0)}
                      </div>
                    )}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Tier 2: Most Read Today */}
          {feed.mostread?.articles && feed.mostread.articles.length > 0 && (
            <section className="border-t border-neutral-100 dark:border-neutral-800/80 pt-10 space-y-5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-xl font-semibold text-black dark:text-white">
                  Most Read Today
                </h2>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Trending topics
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {feed.mostread.articles.slice(0, 6).map((article, index) => {
                  const titleText = cleanWikiText(article.displaytitle, article.title);
                  return (
                    <button
                      key={article.title}
                      type="button"
                      onClick={() => onOpenArticle(article.title)}
                      className="folio-glass group text-left flex items-start gap-3.5 p-4 rounded-2xl transition-all duration-150 active:scale-[0.98]"
                    >
                      <span className="font-mono-tabular text-xs font-medium text-neutral-400 pt-0.5 shrink-0">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="font-medium text-sm text-black dark:text-white transition-colors truncate">
                          {titleText}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">
                          {cleanWikiText(article.description || article.extract)}
                        </div>
                        {article.views && (
                          <div className="font-mono-tabular text-[11px] text-neutral-400 pt-0.5">
                            {new Intl.NumberFormat('en-US', { notation: 'compact' }).format(
                              article.views
                            )}{' '}
                            readers today
                          </div>
                        )}
                      </div>
                      {article.thumbnail?.source && (
                        <img
                          src={article.thumbnail.source}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tier 3: In the News (Card Grid) */}
          {feed.news && feed.news.length > 0 && (
            <section className="border-t border-neutral-100 dark:border-neutral-800/80 pt-10 space-y-5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-xl font-semibold text-black dark:text-white">
                  In the News
                </h2>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Current events
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {feed.news.slice(0, 6).map((item, idx) => {
                  const leadLink = item.links?.[0];
                  const thumb = item.links?.find((l) => l.thumbnail?.source)?.thumbnail?.source;
                  return (
                    <div
                      key={idx}
                      className="folio-glass flex flex-col justify-between p-5 rounded-2xl transition-all duration-150 space-y-4"
                    >
                      <div className="space-y-3">
                        {thumb && (
                          <button
                            type="button"
                            onClick={() => leadLink && onOpenArticle(leadLink.title)}
                            className="w-full h-36 rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 block active:scale-[0.985] transition-transform duration-150"
                          >
                            <img
                              src={thumb}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )}
                        <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                          {cleanWikiText(item.story)}
                        </p>
                      </div>

                      {item.links && item.links.length > 0 && (
                        <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center gap-2 text-xs">
                          {item.links.slice(0, 2).map((link) => (
                            <button
                              key={link.title}
                              type="button"
                              onClick={() => onOpenArticle(link.title)}
                              className="folio-glass-pill inline-flex items-center gap-1 px-3 py-1 rounded-full font-medium text-black dark:text-white active:scale-95 transition-transform"
                            >
                              <span className="truncate max-w-[160px]">
                                {cleanWikiText(link.displaytitle, link.title)}
                              </span>
                              <ArrowRight className="w-3 h-3 shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tier 4: Did You Know */}
          {feed.dyk && feed.dyk.length > 0 && (
            <section className="border-t border-neutral-100 dark:border-neutral-800/80 pt-10 space-y-5">
              <h2 className="text-xl font-semibold text-black dark:text-white">
                Did You Know?
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {feed.dyk.slice(0, 4).map((item, idx) => {
                  const linkMatch = item.html.match(
                    /href="(?:https?:\/\/[^/]+\/wiki\/|\/wiki\/|\.\/)([^"#?]+)"/
                  );
                  const linkedTitle = linkMatch
                    ? cleanWikiText(decodeURIComponent(linkMatch[1]))
                    : null;
                  return (
                    <div
                      key={idx}
                      className="folio-glass p-5 rounded-2xl flex flex-col justify-between gap-3"
                    >
                      <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                        {cleanWikiText(item.text)}
                      </p>
                      {linkedTitle && (
                        <div>
                          <button
                            type="button"
                            onClick={() => onOpenArticle(linkedTitle)}
                            className="folio-glass-pill inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-black dark:text-white active:scale-95 transition-transform"
                          >
                            <span>Read {linkedTitle}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
};
