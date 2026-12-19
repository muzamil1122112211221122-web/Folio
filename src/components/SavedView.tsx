import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookMarked, BookOpen, History, Search, Trash2 } from 'lucide-react';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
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

interface SavedBookRowProps {
  item: SavedArticleItem;
  index: number;
  onOpen: () => void;
  onRequestDelete: () => void;
}

const SavedBookRow: React.FC<SavedBookRowProps> = ({
  item,
  index,
  onOpen,
  onRequestDelete,
}) => {
  const cardHold = useLiquidHoldPhysics({
    baseScaleX: 1.06,
    baseScaleY: 1.06,
    maxStretchX: 0.32,
    maxStretchY: 0.32,
    holdDelayMs: 170,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    requireHoldToDrag: true,
    liftShadow: true,
  });
  const deleteHold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.42,
    maxStretchY: 0.42,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    capturePointer: true,
    liftShadow: false,
  });

  return (
    <div
      {...cardHold.handlers}
      style={cardHold.style}
      onDragStart={(e) => e.preventDefault()}
      className={`folio-glass relative p-2.5 sm:p-3 rounded-2xl flex items-center gap-3 group folio-no-select select-none touch-pan-y ${
        cardHold.lifting || deleteHold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          if (cardHold.shouldSuppressClick()) {
            e.preventDefault();
            return;
          }
          onOpen();
        }}
        className="flex items-center gap-3 text-left min-w-0 flex-1"
      >
        <span className="w-6 text-center text-xs font-medium text-neutral-400 tabular-nums shrink-0 hidden min-[420px]:inline-block pointer-events-none">
          {String(index + 1).padStart(2, '0')}
        </span>

        {item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt={cleanWikiText(item.title)}
            referrerPolicy="no-referrer"
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800 ring-1 ring-black/5 dark:ring-white/10 pointer-events-none"
          />
        ) : (
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-gradient-to-br from-neutral-200 to-neutral-100 dark:from-neutral-800 dark:to-neutral-900 ring-1 ring-black/5 dark:ring-white/10 flex items-center justify-center shrink-0 font-semibold text-lg text-neutral-600 dark:text-neutral-300 pointer-events-none">
            {cleanWikiText(item.title).charAt(0).toUpperCase()}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-0.5 pointer-events-none">
          <div className="font-semibold text-[15px] sm:text-base text-black dark:text-white group-hover:underline truncate">
            {cleanWikiText(item.title)}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
            {item.language.toUpperCase()}
            {item.description || item.extract
              ? ` · ${cleanWikiText(item.description || item.extract)}`
              : ` · Saved ${new Date(item.savedAt).toLocaleDateString()}`}
          </div>
        </div>
      </button>

      <button
        type="button"
        onPointerDown={(e) => {
          e.stopPropagation();
          deleteHold.handlers.onPointerDown(e);
        }}
        onContextMenu={(e) => {
          e.stopPropagation();
          deleteHold.handlers.onContextMenu(e);
        }}
        style={deleteHold.style}
        onDragStart={(e) => e.preventDefault()}
        onMouseDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (deleteHold.shouldSuppressClick()) {
            e.preventDefault();
            return;
          }
          onRequestDelete();
        }}
        aria-label={`Remove ${item.title} from library`}
        title="Remove from library"
        className={`folio-glass-button relative w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-red-600 dark:hover:text-red-400 shrink-0 folio-no-select select-none touch-none ${
          deleteHold.lifting ? 'z-30' : 'z-10'
        }`}
      >
        <Trash2 className="w-4 h-4 pointer-events-none" />
      </button>
    </div>
  );
};

export const SavedView: React.FC<SavedViewProps> = ({
  saved,
  history,
  onOpenArticle,
  onRemoveSaved,
  onClearHistory,
}) => {
  const [tab, setTab] = useState<'bookmarks' | 'history'>('bookmarks');
  const [filterText, setFilterText] = useState('');
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<SavedArticleItem | null>(null);
  const librarySearchInputRef = useRef<HTMLInputElement>(null);
  const librarySearchHold = useLiquidHoldPhysics({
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

  useEffect(() => {
    if (librarySearchHold.held) {
      librarySearchInputRef.current?.blur();
    }
  }, [librarySearchHold.held]);

  useEffect(() => {
    if (!confirmDeleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmDeleteTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDeleteTarget]);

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
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-6 pb-28 space-y-5">
      {/* Top Playlist Header Bar */}
      <div className="flex flex-col items-center text-center gap-4">
        <div className="space-y-0.5 flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
            <BookMarked className="w-3.5 h-3.5" />
            <span>Your Collection</span>
          </div>
          <h1 className="font-sans-ui text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-900 dark:text-white">
            Library
          </h1>
        </div>

        <div className="w-fit mx-auto">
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
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Books ({saved.length})</span>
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
      <div className="flex flex-col items-center gap-3">
        <div className="px-3.5 pt-1 pb-1 flex justify-center w-full">
          <div
            {...librarySearchHold.handlers}
            style={librarySearchHold.style}
            onDragStart={(e) => e.preventDefault()}
            className={`relative w-full max-w-[240px] rounded-full touch-none ${
              librarySearchHold.lifting ? 'z-30' : 'z-10'
            } ${librarySearchHold.held ? 'folio-no-select select-none' : ''}`}
          >
            <Search className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
            <input
              ref={librarySearchInputRef}
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              onDragStart={(e) => e.preventDefault()}
              draggable={false}
              placeholder={tab === 'bookmarks' ? 'Search Library' : 'Search History'}
              className={`folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 touch-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 ${
                librarySearchHold.held ? 'folio-no-select select-none pointer-events-none' : ''
              }`}
            />
          </div>
        </div>

        {tab === 'history' && history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-red-600 dark:hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear reading history</span>
          </button>
        )}
      </div>

      {/* Saved Books Playlist */}
      {tab === 'bookmarks' && (
        <>
          {filteredSaved.length === 0 ? (
            <div className="folio-glass py-16 px-6 text-center space-y-2 rounded-3xl">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-black/5 dark:bg-white/10 flex items-center justify-center text-neutral-500 dark:text-neutral-400">
                <BookMarked className="w-6 h-6" />
              </div>
              <p className="font-semibold text-base text-black dark:text-white">
                {saved.length === 0 ? 'Your library is empty.' : 'No matching books found.'}
              </p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
                Save any article while reading and it will appear here in your playlist with its cover photo.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredSaved.map((item, idx) => (
                <SavedBookRow
                  key={`${item.language}:${item.title}`}
                  item={item}
                  index={idx}
                  onOpen={() => onOpenArticle(item.title, item.language)}
                  onRequestDelete={() => setConfirmDeleteTarget(item)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* History Playlist */}
      {tab === 'history' && (
        <>
          {filteredHistory.length === 0 ? (
            <div className="folio-glass py-16 px-6 text-center space-y-2 rounded-3xl">
              <p className="font-semibold text-base text-black dark:text-white">
                {history.length === 0 ? 'Your reading history is empty.' : 'No matching history.'}
              </p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Articles you explore will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((item, idx) => (
                <button
                  key={`${item.language}:${item.title}:${item.visitedAt}`}
                  type="button"
                  onClick={() => onOpenArticle(item.title, item.language)}
                  className="folio-glass w-full p-2.5 sm:p-3 flex items-center justify-between gap-3 text-left group rounded-2xl transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-center text-xs font-medium text-neutral-400 tabular-nums shrink-0 hidden min-[420px]:inline-block">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={cleanWikiText(item.title)}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-cover shrink-0 bg-neutral-100 dark:bg-neutral-800 ring-1 ring-black/5 dark:ring-white/10"
                      />
                    ) : (
                      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800 ring-1 ring-black/5 dark:ring-white/10 flex items-center justify-center shrink-0 font-semibold text-base text-neutral-500">
                        {cleanWikiText(item.title).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-[15px] text-black dark:text-white group-hover:underline truncate">
                        {cleanWikiText(item.title)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {item.language.toUpperCase()} ·{' '}
                        {cleanWikiText(item.description) ||
                          new Date(item.visitedAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-black dark:group-hover:text-white shrink-0 mr-1" />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Delete Confirmation Popup */}
      {confirmDeleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-saved-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 backdrop-blur-sm animate-folio-enter"
          onClick={() => setConfirmDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="folio-glass w-full max-w-sm rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5 text-center">
              <div className="mx-auto w-11 h-11 rounded-full folio-glass-button flex items-center justify-center text-red-600 dark:text-red-400 mb-2">
                <Trash2 className="w-5 h-5" />
              </div>
              <h2
                id="remove-saved-title"
                className="text-base font-semibold text-black dark:text-white"
              >
                Remove from library?
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                Are you sure you want to remove{' '}
                <span className="font-semibold text-black dark:text-white">
                  {cleanWikiText(confirmDeleteTarget.title)}
                </span>{' '}
                from your saved books?
              </p>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="folio-glass-button flex-1 py-2.5 px-4 rounded-full text-xs font-semibold text-black dark:text-white active:scale-95 transition-transform"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteTarget;
                  setConfirmDeleteTarget(null);
                  onRemoveSaved(target.title, target.language);
                }}
                className="flex-1 py-2.5 px-4 rounded-full text-xs font-semibold bg-red-600 hover:bg-red-700 text-white active:scale-95 transition-all shadow-sm"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
