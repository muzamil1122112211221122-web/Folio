import React, { useState } from 'react';
import { ArrowRight, Bookmark, History, Trash2 } from 'lucide-react';
import { HistoryArticleItem, SavedArticleItem } from '../types/wiki';
import { cleanWikiText } from '../utils/text';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';

interface SavedViewProps {
  saved: SavedArticleItem[];
  history: HistoryArticleItem[];
  onOpenArticle: (title: string, language?: string) => void;
  onRemoveSaved: (title: string, language: string) => void;
  onClearHistory: () => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  saved,
  history,
  onOpenArticle,
  onRemoveSaved,
  onClearHistory,
}) => {
  const [tab, setTab] = useState<'bookmarks' | 'history'>('bookmarks');
  const [filterText, setFilterText] = useState('');

  const q = filterText.trim().toLowerCase();
  const filteredSaved = saved.filter(
    (s) =>
      s.title.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)
  );
  const filteredHistory = history.filter(
    (h) =>
      h.title.toLowerCase().includes(q) || (h.description || '').toLowerCase().includes(q)
  );

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6">
        <div className="space-y-1">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Personal Library
          </div>
          <h1 className="font-sans-ui text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            Saved &amp; Reading History
          </h1>
        </div>

        <div className="w-fit">
          <DraggableSegmentedControl<'bookmarks' | 'history'>
            ariaLabel="Library view"
            value={tab}
            onChange={setTab}
            buttonClassName="px-3.5 py-1.5 text-xs"
            deps={[saved.length, history.length]}
            options={[
              {
                id: 'bookmarks',
                label: (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Saved ({saved.length})</span>
                  </>
                ),
              },
              {
                id: 'history',
                label: (
                  <>
                    <History className="w-3.5 h-3.5" />
                    <span>History ({history.length})</span>
                  </>
                ),
              },
            ]}
          />
        </div>
      </div>

      {/* Filter & Clear */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={`Filter ${tab === 'bookmarks' ? 'saved articles' : 'reading history'}…`}
          className="folio-glass w-full sm:max-w-xs px-4 py-2 rounded-full text-sm text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/20"
        />

        {tab === 'history' && history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-red-600 dark:hover:text-red-400 transition-colors self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear reading history</span>
          </button>
        )}
      </div>

      {/* Bookmarks List */}
      {tab === 'bookmarks' && (
        <>
          {filteredSaved.length === 0 ? (
            <div className="folio-glass py-16 text-center space-y-2 rounded-2xl">
              <p className="font-semibold text-base text-black dark:text-white">
                {saved.length === 0 ? 'No saved articles yet.' : 'No matching bookmarks.'}
              </p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Bookmark any article while reading to keep it in your personal library.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSaved.map((item) => (
                <div
                  key={`${item.language}:${item.title}`}
                  className="folio-glass p-4 rounded-2xl flex items-start justify-between gap-6"
                >
                  <button
                    type="button"
                    onClick={() => onOpenArticle(item.title, item.language)}
                    className="flex items-start gap-4 text-left group min-w-0 flex-1 active:scale-[0.99] transition-transform"
                  >
                    {item.thumbnail && (
                      <img
                        src={item.thumbnail}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-lg text-black dark:text-white group-hover:underline transition-colors truncate">
                        {cleanWikiText(item.title)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        <span>{item.language.toUpperCase()} Edition</span>
                        <span aria-hidden="true"> · </span>
                        <span>Saved {new Date(item.savedAt).toLocaleDateString()}</span>
                      </div>
                      {(item.description || item.extract) && (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400 line-clamp-2">
                          {cleanWikiText(item.description || item.extract)}
                        </p>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveSaved(item.title, item.language)}
                    aria-label={`Remove ${item.title} from saved`}
                    className="folio-glass-pill p-2 rounded-full text-neutral-500 hover:text-red-600 dark:hover:text-red-400 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* History List */}
      {tab === 'history' && (
        <>
          {filteredHistory.length === 0 ? (
            <div className="folio-glass py-16 text-center space-y-2 rounded-2xl">
              <p className="font-semibold text-base text-black dark:text-white">
                {history.length === 0 ? 'Your reading history is empty.' : 'No matching history.'}
              </p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Articles you explore will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((item) => (
                <button
                  key={`${item.language}:${item.title}:${item.visitedAt}`}
                  type="button"
                  onClick={() => onOpenArticle(item.title, item.language)}
                  className="folio-glass w-full p-3.5 flex items-center justify-between gap-4 text-left group rounded-2xl transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-lg object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0 font-semibold text-sm text-neutral-500">
                        {cleanWikiText(item.title).charAt(0)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-base text-black dark:text-white group-hover:underline truncate">
                        {cleanWikiText(item.title)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {item.language.toUpperCase()} ·{' '}
                        {cleanWikiText(item.description) ||
                          new Date(item.visitedAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-black dark:group-hover:text-white shrink-0" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
};
