import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { fetchFeaturedFeed, searchArticles } from '../services/wikipedia';
import {
  FeaturedFeed,
  ReaderPreferences,
  WikiSearchResult,
} from '../types/wiki';
import { cleanWikiText } from '../utils/text';

interface DiscoverViewProps {
  preferences: ReaderPreferences;
  onOpenArticle: (title: string) => void;
  onRandomArticle: () => void;
}

interface MostReadCardProps {
  index: number;
  titleText: string;
  description: string;
  views?: number;
  thumbnail?: string;
  onOpen: () => void;
}

const MostReadCard: React.FC<MostReadCardProps> = ({
  index,
  titleText,
  description,
  views,
  thumbnail,
  onOpen,
}) => {
  const hold = useLiquidHoldPhysics({
    baseScaleX: 1.07,
    baseScaleY: 1.07,
    maxStretchX: 0.34,
    maxStretchY: 0.34,
    holdDelayMs: 170,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    requireHoldToDrag: true,
    liftShadow: true,
  });

  return (
    <button
      type="button"
      {...hold.handlers}
      style={hold.style}
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => {
        if (hold.shouldSuppressClick()) {
          e.preventDefault();
          return;
        }
        onOpen();
      }}
      className={`folio-glass group text-left flex items-start gap-3.5 p-4 rounded-2xl folio-no-select select-none touch-pan-y relative ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <span className="font-mono-tabular text-xs font-medium text-neutral-400 pt-0.5 shrink-0 pointer-events-none">
        {String(index + 1).padStart(2, '0')}
      </span>
      <div className="min-w-0 flex-1 space-y-1 pointer-events-none">
        <div className="font-medium text-sm text-black dark:text-white transition-colors truncate">
          {titleText}
        </div>
        <div className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">
          {description}
        </div>
        {views && (
          <div className="font-mono-tabular text-[11px] text-neutral-400 pt-0.5">
            {new Intl.NumberFormat('en-US', { notation: 'compact' }).format(views)} readers today
          </div>
        )}
      </div>
      {thumbnail && (
        <img
          src={thumbnail}
          alt=""
          referrerPolicy="no-referrer"
          className="w-12 h-12 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800 pointer-events-none"
        />
      )}
    </button>
  );
};

interface GlassActionPillProps {
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}

const GlassActionPill: React.FC<GlassActionPillProps> = ({
  onClick,
  className = '',
  children,
}) => {
  const hold = useLiquidHoldPhysics({
    baseScaleX: 1.16,
    baseScaleY: 1.16,
    maxStretchX: 0.4,
    maxStretchY: 0.4,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    capturePointer: true,
    liftShadow: false,
  });

  return (
    <button
      type="button"
      onPointerDown={(e) => {
        e.stopPropagation();
        hold.handlers.onPointerDown(e);
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        hold.handlers.onContextMenu(e);
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
      onDragStart={(e) => e.preventDefault()}
      style={hold.style}
      onClick={(e) => {
        e.stopPropagation();
        if (hold.shouldSuppressClick()) {
          e.preventDefault();
          return;
        }
        onClick();
      }}
      className={`folio-glass-button relative folio-no-select select-none touch-none ${className} ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      {children}
    </button>
  );
};

interface NewsCardProps {
  story: string;
  thumb?: string;
  links: Array<{ title: string; displaytitle?: string }>;
  onOpenArticle: (title: string) => void;
}

const NewsCard: React.FC<NewsCardProps> = ({ story, thumb, links, onOpenArticle }) => {
  const leadLink = links[0];
  const cardHold = useLiquidHoldPhysics({
    baseScaleX: 1.05,
    baseScaleY: 1.05,
    maxStretchX: 0.28,
    maxStretchY: 0.28,
    holdDelayMs: 170,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    requireHoldToDrag: true,
    liftShadow: true,
  });

  return (
    <div
      {...cardHold.handlers}
      style={cardHold.style}
      onDragStart={(e) => e.preventDefault()}
      className={`folio-glass relative flex flex-col justify-between p-5 rounded-2xl space-y-4 folio-no-select select-none touch-pan-y ${
        cardHold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <div className="space-y-3">
        {thumb && (
          <button
            type="button"
            onClick={(e) => {
              if (cardHold.shouldSuppressClick()) {
                e.preventDefault();
                return;
              }
              if (leadLink) onOpenArticle(leadLink.title);
            }}
            className="w-full h-36 rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 block active:scale-[0.985] transition-transform duration-150"
          >
            <img
              src={thumb}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover pointer-events-none"
            />
          </button>
        )}
        <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300 pointer-events-none">
          {cleanWikiText(story)}
        </p>
      </div>

      {links.length > 0 && (
        <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center gap-2 text-xs">
          {links.slice(0, 2).map((link) => (
            <GlassActionPill
              key={link.title}
              onClick={() => onOpenArticle(link.title)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-medium text-black dark:text-white"
            >
              <span className="truncate max-w-[160px] pointer-events-none">
                {cleanWikiText(link.displaytitle, link.title)}
              </span>
              <ArrowRight className="w-3 h-3 shrink-0 pointer-events-none" />
            </GlassActionPill>
          ))}
        </div>
      )}
    </div>
  );
};

interface DidYouKnowCardProps {
  text: string;
  linkedTitle: string | null;
  onOpenArticle: (title: string) => void;
}

const DidYouKnowCard: React.FC<DidYouKnowCardProps> = ({
  text,
  linkedTitle,
  onOpenArticle,
}) => {
  const cardHold = useLiquidHoldPhysics({
    baseScaleX: 1.05,
    baseScaleY: 1.05,
    maxStretchX: 0.28,
    maxStretchY: 0.28,
    holdDelayMs: 170,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    requireHoldToDrag: true,
    liftShadow: true,
  });

  return (
    <div
      {...cardHold.handlers}
      style={cardHold.style}
      onDragStart={(e) => e.preventDefault()}
      className={`folio-glass relative p-5 rounded-2xl flex flex-col justify-between gap-3 folio-no-select select-none touch-pan-y ${
        cardHold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300 pointer-events-none">
        {cleanWikiText(text)}
      </p>
      {linkedTitle && (
        <div>
          <GlassActionPill
            onClick={() => onOpenArticle(linkedTitle)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-black dark:text-white"
          >
            <span className="pointer-events-none">Read {linkedTitle}</span>
            <ArrowRight className="w-3 h-3 pointer-events-none" />
          </GlassActionPill>
        </div>
      )}
    </div>
  );
};

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  preferences,
  onOpenArticle,
}) => {
  const [feed, setFeed] = useState<FeaturedFeed | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [inlineQuery, setInlineQuery] = useState('');
  const [inlineResults, setInlineResults] = useState<WikiSearchResult[]>([]);
  const [inlineOpen, setInlineOpen] = useState(false);
  const [inlineLoading, setInlineLoading] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const discoverSearchInputRef = useRef<HTMLInputElement>(null);
  const discoverSearchHold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    liftShadow: false,
  });
  const featuredReadHold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.42,
    maxStretchY: 0.42,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    liftShadow: false,
  });

  useEffect(() => {
    if (discoverSearchHold.held) {
      discoverSearchInputRef.current?.blur();
    }
  }, [discoverSearchHold.held]);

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
            <div className="px-3.5 pt-1 pb-1 flex justify-center w-full">
              <div
                {...discoverSearchHold.handlers}
                style={discoverSearchHold.style}
                onDragStart={(e) => e.preventDefault()}
                className={`relative w-full max-w-[240px] rounded-full touch-none ${
                  discoverSearchHold.lifting ? 'z-30' : 'z-10'
                } ${discoverSearchHold.held ? 'folio-no-select select-none' : ''}`}
              >
                <Search className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                <input
                  ref={discoverSearchInputRef}
                  type="text"
                  value={inlineQuery}
                  onFocus={() => setInlineOpen(true)}
                  onChange={(e) => {
                    setInlineQuery(e.target.value);
                    setInlineOpen(true);
                  }}
                  onDragStart={(e) => e.preventDefault()}
                  draggable={false}
                  placeholder="Search Articles"
                  className={`folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 touch-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 ${
                    discoverSearchHold.held ? 'folio-no-select select-none pointer-events-none' : ''
                  }`}
                />
              </div>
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
                      {...featuredReadHold.handlers}
                      style={featuredReadHold.style}
                      onDragStart={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        if (featuredReadHold.shouldSuppressClick()) {
                          e.preventDefault();
                          return;
                        }
                        onOpenArticle(feed.tfa!.title);
                      }}
                      className={`folio-glass-dark relative inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium whitespace-nowrap folio-no-select select-none touch-none ${
                        featuredReadHold.lifting ? 'z-30' : 'z-10'
                      }`}
                    >
                      <span className="pointer-events-none">Read article</span>
                      <ArrowRight className="w-4 h-4 pointer-events-none" />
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
                {feed.mostread.articles.slice(0, 6).map((article, index) => (
                  <MostReadCard
                    key={article.title}
                    index={index}
                    titleText={cleanWikiText(article.displaytitle, article.title)}
                    description={cleanWikiText(article.description || article.extract)}
                    views={article.views}
                    thumbnail={article.thumbnail?.source}
                    onOpen={() => onOpenArticle(article.title)}
                  />
                ))}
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
                  const thumb = item.links?.find((l) => l.thumbnail?.source)?.thumbnail?.source;
                  return (
                    <NewsCard
                      key={idx}
                      story={item.story}
                      thumb={thumb}
                      links={item.links || []}
                      onOpenArticle={onOpenArticle}
                    />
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
                  let linkedTitle: string | null = null;
                  if (linkMatch) {
                    try {
                      linkedTitle = cleanWikiText(decodeURIComponent(linkMatch[1]));
                    } catch {
                      linkedTitle = cleanWikiText(linkMatch[1]);
                    }
                  }
                  return (
                    <DidYouKnowCard
                      key={idx}
                      text={item.text}
                      linkedTitle={linkedTitle}
                      onOpenArticle={onOpenArticle}
                    />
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
