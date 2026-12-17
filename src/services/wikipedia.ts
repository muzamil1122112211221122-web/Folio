import {
  FeaturedFeed,
  OnThisDayFeed,
  ParsedArticle,
  WikiLangLink,
  WikiSearchResult,
  WikiSection,
  WikiSummary,
} from '../types/wiki';
import { cleanWikiText } from '../utils/text';
import { parseWikiHtml } from '../utils/wikiParser';

const summaryCache = new Map<string, WikiSummary>();

function getSummaryCacheKey(title: string, lang: string): string {
  return `${lang}:${title.replace(/_/g, ' ').toLowerCase()}`;
}

export async function searchArticles(
  query: string,
  lang = 'en',
  signal?: AbortSignal
): Promise<WikiSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const prefixUrl = `https://${lang}.wikipedia.org/w/api.php?origin=*&action=query&generator=prefixsearch&gpssearch=${encodeURIComponent(
    trimmed
  )}&gpslimit=8&prop=pageimages|description|extracts&exintro=1&exsentences=1&explaintext=1&piprop=thumbnail&pithumbsize=160&format=json`;

  const res = await fetch(prefixUrl, { signal });
  if (!res.ok) {
    throw new Error('Failed to search Wikipedia.');
  }
  const data = await res.json();
  const pagesObj = data?.query?.pages;

  let results: WikiSearchResult[] = [];
  if (pagesObj) {
    results = Object.values(pagesObj)
      .sort((a: any, b: any) => (a.index ?? 999) - (b.index ?? 999))
      .map((p: any) => ({
        pageid: p.pageid,
        title: p.title,
        description: p.description,
        extract: p.extract,
        thumbnail: p.thumbnail,
      }));
  }

  // Fallback to full-text search if prefix search yields fewer than 3 hits
  if (results.length < 3) {
    const fullUrl = `https://${lang}.wikipedia.org/w/api.php?origin=*&action=query&generator=search&gsrsearch=${encodeURIComponent(
      trimmed
    )}&gsrlimit=8&prop=pageimages|description|extracts&exintro=1&exsentences=1&explaintext=1&piprop=thumbnail&pithumbsize=160&format=json`;
    const fullRes = await fetch(fullUrl, { signal });
    if (fullRes.ok) {
      const fullData = await fullRes.json();
      const fullPages = fullData?.query?.pages;
      if (fullPages) {
        const existingTitles = new Set(results.map((r) => r.title));
        const extra = (Object.values(fullPages) as any[])
          .sort((a, b) => (a.index ?? 999) - (b.index ?? 999))
          .filter((p) => !existingTitles.has(p.title))
          .map((p) => ({
            pageid: p.pageid,
            title: p.title,
            description: p.description,
            extract: p.extract,
            thumbnail: p.thumbnail,
          }));
        results = [...results, ...extra].slice(0, 8);
      }
    }
  }

  return results;
}

export async function fetchArticleSummary(
  title: string,
  lang = 'en',
  signal?: AbortSignal
): Promise<WikiSummary | null> {
  const key = getSummaryCacheKey(title, lang);
  if (summaryCache.has(key)) {
    return summaryCache.get(key)!;
  }

  const normalized = title.trim().replace(/ /g, '_');
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    normalized
  )}`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = await res.json();
    const summary: WikiSummary = {
      title: cleanWikiText(data.titles?.normalized || data.title || title),
      displaytitle: cleanWikiText(data.titles?.normalized || data.displaytitle || data.title || title),
      description: data.description,
      extract: data.extract,
      thumbnail: data.thumbnail,
      originalimage: data.originalimage,
      timestamp: data.timestamp,
      coordinates: data.coordinates,
      content_urls: data.content_urls,
    };
    summaryCache.set(key, summary);
    return summary;
  } catch {
    return null;
  }
}

export async function fetchRandomArticleSummary(lang = 'en'): Promise<WikiSummary> {
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/random/summary`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Unable to fetch a random article right now.');
  }
  const data = await res.json();
  return {
    title: cleanWikiText(data.titles?.normalized || data.title),
    displaytitle: cleanWikiText(data.titles?.normalized || data.displaytitle || data.title),
    description: data.description,
    extract: data.extract,
    thumbnail: data.thumbnail,
    originalimage: data.originalimage,
    timestamp: data.timestamp,
    content_urls: data.content_urls,
  };
}

function normalizeSummaryItem(item: any): WikiSummary {
  return {
    ...item,
    title: cleanWikiText(item.titles?.normalized || item.title),
    displaytitle: cleanWikiText(item.titles?.normalized || item.displaytitle || item.title),
    description: item.description ? cleanWikiText(item.description) : undefined,
    extract: item.extract ? cleanWikiText(item.extract) : undefined,
  };
}

function sanitizeFeaturedFeed(raw: any): FeaturedFeed {
  if (!raw || typeof raw !== 'object') return {};
  return {
    tfa: raw.tfa ? normalizeSummaryItem(raw.tfa) : undefined,
    mostread: raw.mostread?.articles
      ? {
          articles: raw.mostread.articles.map((a: any) => normalizeSummaryItem(a)),
        }
      : undefined,
    news: Array.isArray(raw.news)
      ? raw.news.map((n: any) => ({
          story: cleanWikiText(n.story),
          links: Array.isArray(n.links) ? n.links.map(normalizeSummaryItem) : [],
        }))
      : undefined,
    dyk: Array.isArray(raw.dyk)
      ? raw.dyk.map((d: any) => ({
          html: d.html || '',
          text: cleanWikiText(d.text || d.html),
        }))
      : undefined,
    image: raw.image,
  };
}

export async function fetchFeaturedFeed(
  lang = 'en',
  date = new Date()
): Promise<FeaturedFeed> {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');

  const url = `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${yyyy}/${mm}/${dd}`;
  const res = await fetch(url);
  if (!res.ok) {
    // Fallback to yesterday UTC if today's feed isn't generated yet
    const yesterday = new Date(date.getTime() - 86400000);
    const yY = yesterday.getUTCFullYear();
    const yM = String(yesterday.getUTCMonth() + 1).padStart(2, '0');
    const yD = String(yesterday.getUTCDate()).padStart(2, '0');
    const fallbackRes = await fetch(
      `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${yY}/${yM}/${yD}`
    );
    if (!fallbackRes.ok) {
      return {};
    }
    return sanitizeFeaturedFeed(await fallbackRes.json());
  }
  return sanitizeFeaturedFeed(await res.json());
}

export async function fetchOnThisDay(
  lang = 'en',
  month: number,
  day: number
): Promise<OnThisDayFeed> {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const url = `https://${lang}.wikipedia.org/api/rest_v1/feed/onthisday/all/${mm}/${dd}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Historical events could not be loaded for this edition.');
  }
  const raw = await res.json();
  const mapEvents = (arr?: any[]) =>
    Array.isArray(arr)
      ? arr.map((ev) => ({
          text: cleanWikiText(ev.text),
          year: ev.year,
          pages: Array.isArray(ev.pages) ? ev.pages.map(normalizeSummaryItem) : [],
        }))
      : undefined;

  return {
    selected: mapEvents(raw.selected),
    births: mapEvents(raw.births),
    deaths: mapEvents(raw.deaths),
    events: mapEvents(raw.events),
    holidays: mapEvents(raw.holidays),
  };
}

export async function fetchFullArticle(
  title: string,
  lang = 'en',
  signal?: AbortSignal
): Promise<ParsedArticle> {
  const cleanTitle = title.trim().replace(/_/g, ' ');
  const parseUrl = `https://${lang}.wikipedia.org/w/api.php?origin=*&action=parse&page=${encodeURIComponent(
    cleanTitle
  )}&prop=text|sections|displaytitle|categories|langlinks|revid&redirects=1&format=json`;

  const parseRes = await fetch(parseUrl, { signal });
  if (!parseRes.ok) {
    throw new Error('Could not reach Wikipedia to load this article.');
  }
  const parseJson = await parseRes.json();

  if (parseJson.error) {
    throw new Error(parseJson.error.info || `Article "${cleanTitle}" was not found.`);
  }

  const parse = parseJson.parse;
  const resolvedTitle: string = cleanWikiText(parse.title || cleanTitle);

  const [summary, relatedJson] = await Promise.all([
    fetchArticleSummary(resolvedTitle, lang, signal),
    fetch(
      `https://${lang}.wikipedia.org/api/rest_v1/page/related/${encodeURIComponent(
        resolvedTitle.replace(/ /g, '_')
      )}`,
      { signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  const rawHtml: string = parse.text?.['*'] || '';
  const apiSections: WikiSection[] = (parse.sections || []).map((s: any) => ({
    index: s.index,
    level: s.level,
    line: cleanWikiText(s.line || ''),
    anchor: s.anchor,
  }));

  const categories: string[] = (parse.categories || [])
    .filter((c: any) => !c.hidden)
    .map((c: any) => cleanWikiText(String(c['*'] || '')))
    .slice(0, 8);

  const langLinks: WikiLangLink[] = (parse.langlinks || []).map((l: any) => ({
    lang: l.lang,
    autonym: l.autonym || l.lang,
    title: l['*'],
  }));

  const parsed = parseWikiHtml(rawHtml, apiSections, lang);

  const related: WikiSummary[] = (relatedJson?.pages || [])
    .slice(0, 6)
    .map((p: any) => normalizeSummaryItem(p));

  const plainDisplayTitle = cleanWikiText(parse.displaytitle || resolvedTitle);

  return {
    title: resolvedTitle,
    displayTitle: plainDisplayTitle,
    description: summary?.description,
    extract: summary?.extract,
    heroImage: summary?.originalimage?.source || summary?.thumbnail?.source || parsed.infobox?.image?.src,
    heroImageAlt: plainDisplayTitle,
    timestamp: summary?.timestamp,
    revisionId: parse.revid,
    sourceUrl:
      summary?.content_urls?.desktop?.page ||
      `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(resolvedTitle.replace(/ /g, '_'))}`,
    coordinates: summary?.coordinates,
    sections: parsed.sections,
    cleanHtml: parsed.cleanHtml,
    plainTextForSpeech: parsed.plainTextForSpeech,
    wordCount: parsed.wordCount,
    readingTimeMinutes: parsed.readingTimeMinutes,
    infobox: parsed.infobox,
    citations: parsed.citations,
    citationList: parsed.citationList,
    mediaGallery: parsed.mediaGallery,
    categories,
    langLinks,
    related,
  };
}

