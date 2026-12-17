import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar } from 'lucide-react';
import { fetchOnThisDay } from '../services/wikipedia';
import { OnThisDayEvent, OnThisDayFeed } from '../types/wiki';
import { cleanWikiText } from '../utils/text';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';

interface OnThisDayViewProps {
  language: string;
  onOpenArticle: (title: string) => void;
}

type EventCategory = 'selected' | 'events' | 'births' | 'deaths' | 'holidays';

const CATEGORY_TABS: Array<{ id: EventCategory; label: string }> = [
  { id: 'selected', label: 'Highlights' },
  { id: 'events', label: 'Events' },
  { id: 'births', label: 'Births' },
  { id: 'deaths', label: 'Deaths' },
  { id: 'holidays', label: 'Observances' },
];

export const OnThisDayView: React.FC<OnThisDayViewProps> = ({ language, onOpenArticle }) => {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [day, setDay] = useState(now.getDate());
  const [category, setCategory] = useState<EventCategory>('selected');
  const [feed, setFeed] = useState<OnThisDayFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchOnThisDay(language, month, day)
      .then((data) => {
        if (active) setFeed(data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load historical timeline.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [language, month, day]);

  const dateLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
  }).format(new Date(2024, month - 1, day));

  const items: OnThisDayEvent[] = feed?.[category] || [];

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (!val) return;
    const parts = val.split('-');
    if (parts.length === 3) {
      setMonth(Number(parts[1]));
      setDay(Number(parts[2]));
    }
  };

  const inputValue = `2024-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6">
        <div className="space-y-1">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Historical Chronicle
          </div>
          <h1 className="font-sans-ui text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white">
            On This Day · {dateLabel}
          </h1>
        </div>

        <label className="folio-glass inline-flex items-center gap-2.5 px-4 py-2 rounded-full text-sm text-black dark:text-white cursor-pointer shrink-0 w-fit">
          <Calendar className="w-4 h-4 text-neutral-500" aria-hidden="true" />
          <input
            type="date"
            value={inputValue}
            onChange={handleDateChange}
            aria-label="Choose calendar date"
            className="bg-transparent text-sm focus:outline-none font-mono-tabular"
          />
        </label>
      </div>

      {/* Draggable Category Filter Tabs */}
      <div className="w-fit max-w-full">
        <DraggableSegmentedControl<EventCategory>
          ariaLabel="Historical event categories"
          value={category}
          onChange={setCategory}
          buttonClassName="px-3.5 py-1.5 text-xs"
          options={CATEGORY_TABS}
        />
      </div>

      {loading && (
        <div className="space-y-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-neutral-100 dark:bg-neutral-900 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {error}
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
          No entries recorded in this category for {dateLabel}.
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="space-y-4">
          {items.map((event, idx) => {
            const leadPage = event.pages?.[0];
            return (
              <article
                key={`${event.year ?? 'nodate'}-${idx}`}
                className="folio-glass p-5 rounded-2xl grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-8 items-start"
              >
                <div className="md:col-span-2 font-mono-tabular text-sm font-medium text-neutral-500 dark:text-neutral-400 pt-0.5">
                  {event.year !== undefined ? event.year : 'Annual'}
                </div>

                <div className="md:col-span-7 space-y-3">
                  <p className="text-base leading-relaxed text-black dark:text-white">
                    {cleanWikiText(event.text)}
                  </p>
                  {event.pages && event.pages.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {event.pages.slice(0, 4).map((p) => (
                        <button
                          key={p.title}
                          type="button"
                          onClick={() => onOpenArticle(p.title)}
                          className="folio-glass-pill inline-flex items-center gap-1 px-3 py-1 rounded-full font-medium text-black dark:text-white active:scale-95 transition-transform"
                        >
                          <span>{cleanWikiText(p.displaytitle, p.title)}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="md:col-span-3 flex justify-end">
                  {leadPage?.thumbnail?.source && (
                    <button
                      type="button"
                      onClick={() => onOpenArticle(leadPage.title)}
                      className="w-full sm:w-36 h-24 rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 shrink-0 active:scale-95 transition-transform"
                    >
                      <img
                        src={leadPage.thumbnail.source}
                        alt={cleanWikiText(leadPage.title)}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                      />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};
