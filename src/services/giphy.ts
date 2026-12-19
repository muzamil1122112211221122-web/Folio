export interface GiphyGifItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  width: number;
  height: number;
}

export interface GiphySearchResponse {
  configured: boolean;
  items: GiphyGifItem[];
  totalCount: number;
  nextOffset: number;
  hasMore: boolean;
  error?: string;
}

export const GIF_QUICK_CATEGORIES = [
  'Trending',
  'Reactions',
  'Funny',
  'Love',
  'Clap',
  'Dance',
  'Cats',
  'Shocked',
  'Thumbs up',
  'Sad',
] as const;

export function isSafeGiphyUrl(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'giphy.com' || host.endsWith('.giphy.com');
  } catch {
    return false;
  }
}

export async function fetchGiphyGifs(params: {
  query?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}): Promise<GiphySearchResponse> {
  const cleanQuery = (params.query || '').trim();
  const limit = Math.min(40, Math.max(1, params.limit ?? 24));
  const offset = Math.max(0, params.offset ?? 0);

  const searchParams = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    rating: 'pg-13',
  });
  let endpoint = '/api/giphy/trending';
  if (cleanQuery) {
    endpoint = '/api/giphy/search';
    searchParams.set('q', cleanQuery);
  }

  const res = await fetch(`${endpoint}?${searchParams.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: params.signal,
  });

  let data: Partial<GiphySearchResponse> = {};
  try {
    data = (await res.json()) as Partial<GiphySearchResponse>;
  } catch {
    // Non-JSON upstream response
  }

  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems.filter(
    (item): item is GiphyGifItem =>
      Boolean(item) &&
      typeof item.id === 'string' &&
      isSafeGiphyUrl(item.previewUrl) &&
      isSafeGiphyUrl(item.url)
  );

  if (!res.ok) {
    return {
      configured: data.configured ?? res.status !== 503,
      items: [],
      totalCount: 0,
      nextOffset: offset,
      hasMore: false,
      error: data.error || 'Could not load GIFs right now.',
    };
  }

  return {
    configured: data.configured !== false,
    items,
    totalCount: Number(data.totalCount ?? items.length) || 0,
    nextOffset: Number(data.nextOffset ?? offset + items.length) || offset + items.length,
    hasMore: Boolean(data.hasMore),
  };
}
