import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock, Search, Shuffle, X } from 'lucide-react';
import { searchArticles } from '../services/wikipedia';
import { SUPPORTED_LANGUAGES, WikiSearchResult } from '../types/wiki';
import { cleanWikiText } from '../utils/text';

interface CommandSearchProps {
  isOpen: boolean;
  language: string;
  recentSearches: string[];
  onClose: () => void;
  onSelectArticle: (title: string) => void;
  onRandomArticle: () => void;
}

export const CommandSearch: React.FC<CommandSearchProps> = ({
  isOpen,
  language,
  recentSearches,
  onClose,
  onSelectArticle,
  onRandomArticle,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WikiSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const langLabel =
    SUPPORTED_LANGUAGES.find((l) => l.code === language)?.name || language.toUpperCase();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setActiveIndex(0);
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setError(null);
      try {
        const hits = await searchArticles(trimmed, language, controller.signal);
        setResults(hits);
        setActiveIndex(0);
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          setError('Search is temporarily unavailable. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, language, isOpen]);

  if (!isOpen) return null;

  const listItems = query.trim() ? results : [];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (listItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % listItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (listItems.length > 0) {
        setActiveIndex((prev) => (prev - 1 + listItems.length) % listItems.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (listItems[activeIndex]) {
        onSelectArticle(listItems[activeIndex].title);
        onClose();
      } else if (query.trim()) {
        onSelectArticle(query.trim());
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/30 backdrop-blur-sm"
      style={{ WebkitBackdropFilter: 'blur(8px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Search encyclopedia"
      onClick={onClose}
    >
      <div
        className="folio-glass w-full max-w-2xl rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Pill Search Input Row */}
        <div className="p-3 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="folio-glass-subtle flex items-center gap-3 px-4 py-2.5 rounded-full">
            <Search className="w-4.5 h-4.5 text-neutral-400 shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${langLabel} Wikipedia articles…`}
              className="w-full bg-transparent text-sm sm:text-base text-black dark:text-white placeholder:text-neutral-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="p-1 text-neutral-400 hover:text-black dark:hover:text-white rounded-full"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white px-2.5 py-1 rounded-full bg-black/[0.05] dark:bg-white/[0.1] whitespace-nowrap shrink-0"
            >
              Esc
            </button>
          </div>
        </div>

        {/* Results / Recents Body */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {error && (
            <div className="px-5 py-6 text-sm text-red-600 dark:text-red-400">{error}</div>
          )}

          {isLoading && results.length === 0 && (
            <div className="px-5 py-8 text-sm text-neutral-500 dark:text-neutral-400">
              Searching encyclopedia…
            </div>
          )}

          {!isLoading && query.trim() && results.length === 0 && !error && (
            <div className="px-5 py-8 text-center">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                No instant matches for &ldquo;{query.trim()}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  onSelectArticle(query.trim());
                  onClose();
                }}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-black dark:text-white hover:underline"
              >
                <span>Open &ldquo;{query.trim()}&rdquo; directly</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {results.map((item, idx) => (
            <button
              key={item.pageid}
              type="button"
              onClick={() => {
                onSelectArticle(item.title);
                onClose();
              }}
              onMouseEnter={() => setActiveIndex(idx)}
              className={`w-full text-left px-5 py-3.5 flex items-center gap-4 transition-colors duration-100 ${
                idx === activeIndex
                  ? 'bg-neutral-100 dark:bg-neutral-800/80'
                  : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
              }`}
            >
              {item.thumbnail?.source ? (
                <img
                  src={item.thumbnail.source}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-lg object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                />
              ) : (
                <div className="w-11 h-11 rounded-lg bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0 font-semibold text-sm text-neutral-500 dark:text-neutral-400">
                  {cleanWikiText(item.title).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm text-neutral-900 dark:text-neutral-100 truncate">
                  {cleanWikiText(item.title)}
                </div>
                {(item.description || item.extract) && (
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                    {cleanWikiText(item.description || item.extract)}
                  </div>
                )}
              </div>
              <ArrowRight
                className={`w-4 h-4 shrink-0 transition-opacity ${
                  idx === activeIndex ? 'opacity-80 text-black dark:text-white' : 'opacity-0'
                }`}
              />
            </button>
          ))}

          {!query.trim() && (
            <div className="p-4 space-y-4">
              {recentSearches.length > 0 && (
                <div>
                  <div className="px-1 pb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    Recent lookups
                  </div>
                  <div className="space-y-1">
                    {recentSearches.slice(0, 5).map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          onSelectArticle(term);
                          onClose();
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 transition-colors"
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">{term}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    onRandomArticle();
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800/60 transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Open a random article</span>
                </button>
                <span className="text-xs text-neutral-400 hidden sm:inline">
                  ↑↓ to navigate · Enter to open
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
