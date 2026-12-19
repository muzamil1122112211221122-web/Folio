import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_RATINGS = new Set(['g', 'pg', 'pg-13']);

function isSafeGiphyUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'giphy.com' || host.endsWith('.giphy.com');
  } catch {
    return false;
  }
}

interface GiphyRawImageVariant {
  url?: string;
  width?: string;
  height?: string;
}

interface GiphyRawItem {
  id?: string;
  title?: string;
  images?: {
    fixed_width?: GiphyRawImageVariant;
    fixed_width_small?: GiphyRawImageVariant;
    downsized_medium?: GiphyRawImageVariant;
    downsized?: GiphyRawImageVariant;
    original?: GiphyRawImageVariant;
  };
}

interface NormalizedGifItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  width: number;
  height: number;
}

function normalizeGiphyItem(raw: GiphyRawItem): NormalizedGifItem | null {
  const id = typeof raw?.id === 'string' ? raw.id.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  if (!id) return null;

  const imgs = raw.images || {};
  const previewCandidate =
    imgs.fixed_width?.url ||
    imgs.fixed_width_small?.url ||
    imgs.downsized_medium?.url ||
    imgs.original?.url;
  const fullCandidate =
    imgs.downsized?.url ||
    imgs.downsized_medium?.url ||
    imgs.fixed_width?.url ||
    imgs.original?.url;

  if (!isSafeGiphyUrl(previewCandidate) || !isSafeGiphyUrl(fullCandidate)) {
    return null;
  }

  const refVariant = imgs.fixed_width || imgs.downsized_medium || imgs.original;
  const width = Math.max(1, Number.parseInt(String(refVariant?.width || '200'), 10) || 200);
  const height = Math.max(1, Number.parseInt(String(refVariant?.height || '200'), 10) || 200);
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : 'GIF';

  return {
    id,
    title: title || 'GIF',
    previewUrl: previewCandidate,
    url: fullCandidate,
    width,
    height,
  };
}

function parseGiphyParams(query: express.Request['query']) {
  const rawLimit = Number.parseInt(String(query.limit ?? '24'), 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(40, Math.max(1, rawLimit)) : 24;

  const rawOffset = Number.parseInt(String(query.offset ?? '0'), 10);
  const offset = Number.isFinite(rawOffset) ? Math.min(499, Math.max(0, rawOffset)) : 0;

  const rawRating = String(query.rating ?? 'pg-13').toLowerCase();
  const rating = ALLOWED_RATINGS.has(rawRating) ? rawRating : 'pg-13';

  return { limit, offset, rating };
}

async function fetchFromGiphy(
  endpoint: 'trending' | 'search',
  params: { q?: string; limit: number; offset: number; rating: string },
  res: express.Response
) {
  const apiKey = (process.env.GIPHY_API_KEY || '').trim();
  if (!apiKey) {
    res.status(503).json({
      configured: false,
      error: 'GIPHY_API_KEY is not configured yet.',
      items: [],
      totalCount: 0,
      hasMore: false,
    });
    return;
  }

  const upstream = new URL(`https://api.giphy.com/v1/gifs/${endpoint}`);
  upstream.searchParams.set('api_key', apiKey);
  upstream.searchParams.set('limit', String(params.limit));
  upstream.searchParams.set('offset', String(params.offset));
  upstream.searchParams.set('rating', params.rating);
  if (endpoint === 'search' && params.q) {
    upstream.searchParams.set('q', params.q);
    upstream.searchParams.set('lang', 'en');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const response = await fetch(upstream.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      const status = response.status === 401 || response.status === 403 ? 401 : 502;
      res.status(status).json({
        configured: true,
        error:
          status === 401
            ? 'GIPHY rejected the configured API key. Please check GIPHY_API_KEY.'
            : 'Could not load GIFs from GIPHY right now.',
        items: [],
        totalCount: 0,
        hasMore: false,
      });
      return;
    }

    const payload = (await response.json()) as {
      data?: GiphyRawItem[];
      pagination?: { total_count?: number; count?: number; offset?: number };
    };

    const rawList = Array.isArray(payload.data) ? payload.data : [];
    const items = rawList
      .map((entry) => normalizeGiphyItem(entry))
      .filter((entry): entry is NormalizedGifItem => entry !== null);

    const totalCount = Number(payload.pagination?.total_count ?? items.length) || 0;
    const count = Number(payload.pagination?.count ?? rawList.length) || 0;
    const nextOffset = params.offset + count;
    const hasMore = count > 0 && nextOffset < totalCount && nextOffset < 499;

    res.setHeader('Cache-Control', 'private, max-age=60');
    res.json({
      configured: true,
      items,
      totalCount,
      nextOffset,
      hasMore,
    });
  } catch {
    res.status(502).json({
      configured: true,
      error: 'Unable to reach GIPHY right now. Please try again.',
      items: [],
      totalCount: 0,
      hasMore: false,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const giphyRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const GIPHY_WINDOW_MS = 60_000;
  const GIPHY_MAX_REQ = 60;
  app.use('/api/giphy', (req, res, next) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const entry = giphyRateBuckets.get(key);
    if (!entry || now >= entry.resetAt) {
      if (giphyRateBuckets.size > 500) {
        for (const [k, v] of giphyRateBuckets) {
          if (now >= v.resetAt) giphyRateBuckets.delete(k);
        }
      }
      giphyRateBuckets.set(key, { count: 1, resetAt: now + GIPHY_WINDOW_MS });
      next();
      return;
    }
    if (entry.count >= GIPHY_MAX_REQ) {
      res.status(429).json({
        configured: true,
        error: 'Too many GIF requests. Please wait a moment.',
        items: [],
        totalCount: 0,
        hasMore: false,
      });
      return;
    }
    entry.count += 1;
    next();
  });

  app.get('/api/giphy/trending', async (req, res) => {
    const params = parseGiphyParams(req.query);
    await fetchFromGiphy('trending', params, res);
  });

  app.get('/api/giphy/search', async (req, res) => {
    const rawQ = String(req.query.q ?? '').trim().slice(0, 100);
    const params = parseGiphyParams(req.query);
    if (!rawQ) {
      await fetchFromGiphy('trending', params, res);
      return;
    }
    await fetchFromGiphy('search', { ...params, q: rawQ }, res);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Blinga Pages server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
