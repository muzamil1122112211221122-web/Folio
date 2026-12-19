import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { isMissingSchemaError, supabase } from '../lib/supabase';
import {
  getChatMediaLocal,
  prepareMediaAttachment,
  saveChatMediaLocal,
  type ChatMediaKind,
} from './media';
import type { UserProfile } from '../types/social';

export type StoryKind = 'text' | 'image' | 'video';
export type StoryFontStyle = 'classic' | 'modern' | 'neon' | 'typewriter' | 'editorial';
export type StoryTextBgMode = 'none' | 'solid' | 'translucent';
export type StoryCanvasLayout =
  | 'full'
  | 'framed'
  | 'polaroid'
  | 'split-2'
  | 'split-3'
  | 'grid-4';
export type StoryVisibility = 'everyone' | 'selected';
export type StoryDurationSec = 15 | 30 | 45 | 60;

export const STORY_DURATION_OPTIONS: Array<{ seconds: StoryDurationSec; label: string; shortLabel: string }> = [
  { seconds: 15, label: '15 sec', shortLabel: '15s' },
  { seconds: 30, label: '30 sec', shortLabel: '30s' },
  { seconds: 45, label: '45 sec', shortLabel: '45s' },
  { seconds: 60, label: '1 min', shortLabel: '1m' },
];

export interface StoryOverlayTransform {
  x: number;
  y: number;
  scale: number;
}

export interface StoryThemePreset {
  id: string;
  label: string;
  gradientClass: string;
  textClass: string;
  swatchHex: string;
}

const LEGACY_ADAPTIVE_THEME: StoryThemePreset = {
  id: 'adaptive',
  label: 'Auto',
  gradientClass: 'bg-white dark:bg-[#0B0B0B]',
  textClass: 'text-neutral-950 dark:text-white',
  swatchHex: '#737373',
};

export const STORY_THEMES: StoryThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Black',
    gradientClass: 'bg-[#0B0B0B]',
    textClass: 'text-white',
    swatchHex: '#0B0B0B',
  },
  {
    id: 'paper',
    label: 'White',
    gradientClass: 'bg-white',
    textClass: 'text-neutral-950',
    swatchHex: '#FFFFFF',
  },
  {
    id: 'amber',
    label: 'Sunlit',
    gradientClass: 'bg-gradient-to-br from-amber-300 via-yellow-200 to-orange-300',
    textClass: 'text-amber-950',
    swatchHex: '#FCD34D',
  },
  {
    id: 'emerald',
    label: 'Forest',
    gradientClass: 'bg-gradient-to-br from-emerald-700 via-teal-700 to-emerald-950',
    textClass: 'text-white',
    swatchHex: '#047857',
  },
  {
    id: 'indigo',
    label: 'Twilight',
    gradientClass: 'bg-gradient-to-br from-indigo-600 via-violet-700 to-slate-900',
    textClass: 'text-white',
    swatchHex: '#4F46E5',
  },
  {
    id: 'rose',
    label: 'Sunset',
    gradientClass: 'bg-gradient-to-br from-rose-500 via-pink-600 to-amber-500',
    textClass: 'text-white',
    swatchHex: '#F43F5E',
  },
];

export interface StoryRecord {
  id: string;
  authorUid: string;
  authorHandle: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  kind: StoryKind;
  text?: string;
  themeId?: string;
  fontStyle?: StoryFontStyle;
  textColor?: string;
  textBgMode?: StoryTextBgMode;
  canvasLayout?: StoryCanvasLayout;
  textTransform?: StoryOverlayTransform;
  mediaTransform?: StoryOverlayTransform;
  visibility?: StoryVisibility;
  allowedUids?: string[];
  durationSec?: number;
  mediaId?: string;
  remoteUrl?: string;
  createdAt: number;
  expiresAt: number;
}

export interface StoryActivityEntry {
  uid: string;
  handle: string;
  displayName: string;
  avatarColor: string;
  at: number;
}

export interface StoryActivity {
  views: StoryActivityEntry[];
  likes: StoryActivityEntry[];
}

export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const STORIES_STORAGE_KEY = 'folio_stories_v1';
const DELETED_STORIES_KEY = 'folio_deleted_stories_v1';
const VIEWED_BY_ME_PREFIX = 'folio_story_seen_v1_';
const LIKED_BY_ME_PREFIX = 'folio_story_liked_v1_';
const CREATOR_ACTIVITY_PREFIX = 'folio_story_creator_activity_v1_';
const STORY_CHANNEL_NAME = 'folio_stories_v1';

const BUCKET_NAME = 'chat-media';
const FEED_FOLDER = 'stories-feed';
const DELETED_FOLDER = 'stories-deleted';
const ACTIVITY_FOLDER = 'stories-activity';
const STORY_BC_NAME = 'folio_stories_bc_v1';

let sharedChannel: RealtimeChannel | null = null;
let sharedSubscribed = false;
let sharedSubscribePromise: Promise<RealtimeChannel> | null = null;
let subscriberCount = 0;
let activeSubscriberUid = '';
let storyActivityTableMissing = false;
let chatMediaBucketMissing = false;

let storyBc: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    storyBc = new BroadcastChannel(STORY_BC_NAME);
  }
} catch {
  storyBc = null;
}

export function cacheStoryViewerProfile(profile: UserProfile | null | undefined): void {
  if (!profile?.uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `folio_profile_cache_${profile.uid}`,
      JSON.stringify({
        handle: profile.handle,
        displayName: profile.displayName,
        avatarColor: profile.avatarColor,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedViewerEntry(uid: string): StoryActivityEntry {
  if (typeof window !== 'undefined' && uid) {
    try {
      const raw = window.localStorage.getItem(`folio_profile_cache_${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UserProfile>;
        if (parsed.handle || parsed.displayName) {
          return {
            uid,
            handle: parsed.handle || 'reader',
            displayName: parsed.displayName || parsed.handle || 'Reader',
            avatarColor: parsed.avatarColor || '#111111',
            at: Date.now(),
          };
        }
      }
    } catch {
      // Ignore parse errors
    }
  }
  return {
    uid,
    handle: 'reader',
    displayName: 'Reader',
    avatarColor: '#111111',
    at: Date.now(),
  };
}

function emitStorySync(topic: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(topic));
  }
}

export function getStoryTheme(themeId?: string): StoryThemePreset {
  if (themeId === 'adaptive') return LEGACY_ADAPTIVE_THEME;
  return STORY_THEMES.find((t) => t.id === themeId) || STORY_THEMES[0];
}

export function canUserViewStory(story: StoryRecord | null | undefined, viewerUid: string): boolean {
  if (!story || !viewerUid) return false;
  if (story.authorUid === viewerUid) return true;
  if (story.visibility !== 'selected') return true;
  const allowed = Array.isArray(story.allowedUids) ? story.allowedUids : [];
  return allowed.includes(viewerUid);
}

function readDeletedStoryIds(): Set<string> {
  return readUidSet(DELETED_STORIES_KEY);
}

function markStoryDeletedLocal(storyId: string) {
  if (!storyId) return;
  const set = readDeletedStoryIds();
  if (!set.has(storyId)) {
    set.add(storyId);
    writeUidSet(DELETED_STORIES_KEY, set, 'folio-stories-sync');
  }
}

export function readActiveStories(viewerUid?: string): StoryRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const deletedSet = readDeletedStoryIds();
    const valid = (parsed as StoryRecord[]).filter(
      (s) =>
        s &&
        typeof s.id === 'string' &&
        typeof s.expiresAt === 'number' &&
        s.expiresAt > now &&
        !deletedSet.has(s.id)
    );
    if (valid.length !== parsed.length) {
      window.localStorage.setItem(STORIES_STORAGE_KEY, JSON.stringify(valid));
    }
    const sorted = valid.sort((a, b) => a.createdAt - b.createdAt);
    return viewerUid ? sorted.filter((s) => canUserViewStory(s, viewerUid)) : sorted;
  } catch {
    return [];
  }
}

function writeActiveStories(list: StoryRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const deletedSet = readDeletedStoryIds();
    const valid = list
      .filter((s) => s.expiresAt > now && !deletedSet.has(s.id))
      .slice(-80);
    window.localStorage.setItem(STORIES_STORAGE_KEY, JSON.stringify(valid));
  } catch {
    // Ignore storage quota errors
  }
  emitStorySync('folio-stories-sync');
}

function upsertStoryLocal(story: StoryRecord) {
  if (!story || story.expiresAt <= Date.now() || readDeletedStoryIds().has(story.id)) return;
  const list = readActiveStories();
  const next = list.filter((s) => s.id !== story.id);
  next.push(story);
  writeActiveStories(next);
}

function removeStoryLocal(storyId: string) {
  markStoryDeletedLocal(storyId);
  const list = readActiveStories();
  const next = list.filter((s) => s.id !== storyId);
  if (next.length !== list.length) {
    writeActiveStories(next);
  } else {
    emitStorySync('folio-stories-sync');
  }
}

function readUidSet(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeUidSet(key: string, set: Set<string>, topic: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // Ignore
  }
  emitStorySync(topic);
}

export function readViewedStoryIds(myUid: string): Set<string> {
  return readUidSet(`${VIEWED_BY_ME_PREFIX}${myUid}`);
}

export function readMyLikedStoryIds(myUid: string): Set<string> {
  return readUidSet(`${LIKED_BY_ME_PREFIX}${myUid}`);
}

function readCreatorActivityMap(creatorUid: string): Record<string, StoryActivity> {
  if (typeof window === 'undefined' || !creatorUid) return {};
  try {
    const raw = window.localStorage.getItem(`${CREATOR_ACTIVITY_PREFIX}${creatorUid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoryActivity>) : {};
  } catch {
    return {};
  }
}

function writeCreatorActivityMap(creatorUid: string, map: Record<string, StoryActivity>) {
  if (typeof window === 'undefined' || !creatorUid) return;
  try {
    window.localStorage.setItem(`${CREATOR_ACTIVITY_PREFIX}${creatorUid}`, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
  emitStorySync('folio-story-activity-sync');
}

function upsertCreatorView(creatorUid: string, storyId: string, viewer: StoryActivityEntry) {
  if (!creatorUid || !storyId || !viewer.uid || viewer.uid === creatorUid) return;
  const map = readCreatorActivityMap(creatorUid);
  const entry = map[storyId] || { views: [], likes: [] };
  if (entry.views.some((v) => v.uid === viewer.uid)) return;
  entry.views = [...entry.views, viewer];
  map[storyId] = entry;
  writeCreatorActivityMap(creatorUid, map);
}

function upsertCreatorLike(
  creatorUid: string,
  storyId: string,
  liker: StoryActivityEntry,
  liked: boolean
) {
  if (!creatorUid || !storyId || !liker.uid || liker.uid === creatorUid) return;
  const map = readCreatorActivityMap(creatorUid);
  const entry = map[storyId] || { views: [], likes: [] };
  const filteredLikes = entry.likes.filter((l) => l.uid !== liker.uid);
  entry.likes = liked ? [...filteredLikes, liker] : filteredLikes;
  if (liked && !entry.views.some((v) => v.uid === liker.uid)) {
    entry.views = [...entry.views, liker];
  }
  map[storyId] = entry;
  writeCreatorActivityMap(creatorUid, map);
}

// Strict privacy enforcement: returns views & likes ONLY when the caller is the story's creator
export function getStoryActivityForCreator(
  story: StoryRecord | null | undefined,
  myUid: string
): StoryActivity | null {
  if (!story || !myUid || story.authorUid !== myUid) return null;
  const map = readCreatorActivityMap(myUid);
  return map[story.id] || { views: [], likes: [] };
}

// --- Persistent Cloud Feed via Supabase Storage (works even when poster is offline) ---

function isBucketNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  const code = String((err as { statusCode?: unknown; code?: unknown }).statusCode || (err as { code?: unknown }).code || '').toLowerCase();
  return msg.includes('bucket not found') || code === 'nosuchbucket' || code === '404';
}

async function uploadStoryJson(path: string, data: unknown): Promise<void> {
  if (chatMediaBucketMissing) return;
  try {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, blob, {
      contentType: 'application/json',
      upsert: false,
    });
    if (error) {
      if (isBucketNotFoundError(error)) {
        chatMediaBucketMissing = true;
        return;
      }
      if (!String(error.message || '').toLowerCase().includes('already exists')) {
        const { error: upsertErr } = await supabase.storage.from(BUCKET_NAME).upload(path, blob, {
          contentType: 'application/json',
          upsert: true,
        });
        if (upsertErr && isBucketNotFoundError(upsertErr)) {
          chatMediaBucketMissing = true;
        }
      }
    }
  } catch {
    // Graceful fallback if storage unavailable
  }
}

async function fetchJsonFromPublicBucket<T>(path: string): Promise<T | null> {
  if (chatMediaBucketMissing) return null;
  try {
    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
    if (data?.publicUrl) {
      const sep = data.publicUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${data.publicUrl}${sep}t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        return (await res.json()) as T;
      }
    }
  } catch {
    // Try authenticated download fallback below
  }
  try {
    const { data: blob, error } = await supabase.storage.from(BUCKET_NAME).download(path);
    if (!error && blob) {
      return JSON.parse(await blob.text()) as T;
    }
  } catch {
    // Ignore storage download errors
  }
  return null;
}

let remoteSyncInFlight = false;

export async function syncStoriesFromCloud(myUid: string): Promise<void> {
  if (!myUid || remoteSyncInFlight) return;
  remoteSyncInFlight = true;
  try {
    if (!chatMediaBucketMissing) {
      const [feedRes, deletedRes] = await Promise.all([
        supabase.storage.from(BUCKET_NAME).list(FEED_FOLDER, {
          limit: 100,
          sortBy: { column: 'created_at', order: 'desc' },
        }),
        supabase.storage.from(BUCKET_NAME).list(DELETED_FOLDER, { limit: 200 }),
      ]);

      const deletedSet = readDeletedStoryIds();
      for (const file of deletedRes.data || []) {
        if (file.name.endsWith('.json')) {
          const deletedId = file.name.slice(0, -5);
          if (deletedId) deletedSet.add(deletedId);
        }
      }
      if (deletedSet.size > 0) {
        writeUidSet(DELETED_STORIES_KEY, deletedSet, 'folio-stories-sync');
      }

      if (!feedRes.error && feedRes.data) {
        const now = Date.now();
        const existingMap = new Map(readActiveStories().map((s) => [s.id, s]));
        const activeFiles = feedRes.data.filter((f) => {
          if (!f.name.endsWith('.json')) return false;
          const sep = f.name.indexOf('_');
          if (sep <= 0) return false;
          const exp = Number(f.name.slice(0, sep));
          const id = f.name.slice(sep + 1, -5);
          if (!Number.isFinite(exp) || exp <= now || deletedSet.has(id)) return false;
          return !existingMap.has(id);
        });

        if (activeFiles.length > 0) {
          const fetched = await Promise.all(
            activeFiles.slice(0, 40).map((f) =>
              fetchJsonFromPublicBucket<StoryRecord>(`${FEED_FOLDER}/${f.name}`)
            )
          );
          let changed = false;
          const merged = readActiveStories();
          const seenIds = new Set(merged.map((s) => s.id));
          for (const st of fetched) {
            if (
              st &&
              typeof st.id === 'string' &&
              typeof st.expiresAt === 'number' &&
              st.expiresAt > now &&
              !deletedSet.has(st.id) &&
              !seenIds.has(st.id)
            ) {
              seenIds.add(st.id);
              merged.push(st);
              changed = true;
            }
          }
          if (changed) {
            writeActiveStories(merged);
          }
        }
      }
    }

    // Sync views & likes strictly for MY own active stories
    const myStories = readActiveStories().filter((s) => s.authorUid === myUid);
    await Promise.all(
      myStories.slice(0, 24).map((story) => syncCreatorActivityForStory(story.id, myUid))
    );
  } catch {
    // Offline fallback
  } finally {
    remoteSyncInFlight = false;
  }
}

let lastActivitySyncBroadcastAt = 0;

export async function syncCreatorActivityForStory(
  storyId: string,
  creatorUid: string
): Promise<void> {
  if (!storyId || !creatorUid) return;
  const now = Date.now();
  if (now - lastActivitySyncBroadcastAt > 3000) {
    lastActivitySyncBroadcastAt = now;
    void broadcastEvent('story_sync_request', { uid: creatorUid });
  }

  const existingMap = readCreatorActivityMap(creatorUid);
  const current = existingMap[storyId] || { views: [], likes: [] };
  const viewsByUid = new Map<string, StoryActivityEntry>(
    current.views.map((v) => [v.uid, v])
  );
  const latestLikeByUid = new Map<
    string,
    { entry: StoryActivityEntry; liked: boolean; at: number }
  >();

  for (const l of current.likes) {
    latestLikeByUid.set(l.uid, { entry: l, liked: true, at: l.at });
  }

  let updated = false;

  // 1. Read from Postgres story_activity table if provisioned
  if (!storyActivityTableMissing) {
    try {
      const { data: rows, error } = await supabase
        .from('story_activity')
        .select('*')
        .eq('story_id', storyId)
        .eq('author_uid', creatorUid);

      if (error) {
        if (isMissingSchemaError(error)) {
          storyActivityTableMissing = true;
        }
      } else if (rows && rows.length > 0) {
        for (const r of rows as Array<Record<string, unknown>>) {
          const viewerUid = String(r.viewer_uid || '');
          if (!viewerUid || viewerUid === creatorUid) continue;
          const viewedAt = r.viewed_at ? new Date(String(r.viewed_at)).getTime() : now;
          const likedAt = r.liked_at ? new Date(String(r.liked_at)).getTime() : viewedAt;
          const entry: StoryActivityEntry = {
            uid: viewerUid,
            handle: String(r.viewer_handle || 'reader'),
            displayName: String(r.viewer_display_name || 'Reader'),
            avatarColor: String(r.viewer_avatar_color || '#111111'),
            at: Number.isFinite(viewedAt) ? viewedAt : now,
          };
          if (!viewsByUid.has(viewerUid)) {
            viewsByUid.set(viewerUid, entry);
          }
          const isLiked = Boolean(r.liked);
          const likeEntry: StoryActivityEntry = {
            ...entry,
            at: Number.isFinite(likedAt) ? likedAt : entry.at,
          };
          const prev = latestLikeByUid.get(viewerUid);
          if (!prev || likeEntry.at >= prev.at) {
            latestLikeByUid.set(viewerUid, {
              entry: likeEntry,
              liked: isLiked,
              at: likeEntry.at,
            });
          }
        }
        updated = true;
      }
    } catch {
      // Fall back gracefully
    }
  }

  // 2. Also read from Supabase Storage bucket if available
  if (!chatMediaBucketMissing) {
    try {
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .list(`${ACTIVITY_FOLDER}/${storyId}`, {
          limit: 200,
          sortBy: { column: 'created_at', order: 'asc' },
        });
      if (error && isBucketNotFoundError(error)) {
        chatMediaBucketMissing = true;
      } else if (!error && data && data.length > 0) {
        const payloads = await Promise.all(
          data
            .filter((f) => f.name.endsWith('.json'))
            .map(async (f) => ({
              name: f.name,
              data: await fetchJsonFromPublicBucket<
                StoryActivityEntry & { kind?: 'view' | 'like'; liked?: boolean }
              >(`${ACTIVITY_FOLDER}/${storyId}/${f.name}`),
            }))
        );

        for (const item of payloads) {
          const d = item.data;
          if (!d || !d.uid || d.uid === creatorUid) continue;
          const cleanEntry: StoryActivityEntry = {
            uid: d.uid,
            handle: d.handle,
            displayName: d.displayName,
            avatarColor: d.avatarColor,
            at: d.at || Date.now(),
          };
          if (item.name.startsWith('view_') || d.kind === 'view') {
            if (!viewsByUid.has(d.uid)) {
              viewsByUid.set(d.uid, cleanEntry);
            }
          } else if (item.name.startsWith('like_') || d.kind === 'like') {
            if (!viewsByUid.has(d.uid)) {
              viewsByUid.set(d.uid, cleanEntry);
            }
            const prev = latestLikeByUid.get(d.uid);
            if (!prev || cleanEntry.at >= prev.at) {
              latestLikeByUid.set(d.uid, {
                entry: cleanEntry,
                liked: Boolean(d.liked),
                at: cleanEntry.at,
              });
            }
          }
          updated = true;
        }
      }
    } catch {
      // Ignore storage activity read failures
    }
  }

  if (updated) {
    existingMap[storyId] = {
      views: Array.from(viewsByUid.values()).sort((a, b) => a.at - b.at),
      likes: Array.from(latestLikeByUid.values())
        .filter((x) => x.liked)
        .map((x) => x.entry)
        .sort((a, b) => a.at - b.at),
    };
    writeCreatorActivityMap(creatorUid, existingMap);
  }
}

function handleIncomingStoryBroadcast(event: string, payload: unknown) {
  if (!payload || typeof payload !== 'object') return;
  const uid = activeSubscriberUid;

  if (event === 'story_upsert') {
    upsertStoryLocal(payload as StoryRecord);
    return;
  }

  if (event === 'story_media') {
    const p = payload as {
      id?: string;
      kind?: ChatMediaKind;
      mimeType?: string;
      name?: string;
      dataUrl?: string;
      createdAt?: number;
    };
    if (!p.id || !p.dataUrl || (p.kind !== 'image' && p.kind !== 'video')) return;
    void saveChatMediaLocal({
      id: p.id,
      kind: p.kind,
      mimeType: p.mimeType || (p.kind === 'image' ? 'image/jpeg' : 'video/mp4'),
      name: p.name || 'story',
      dataUrl: p.dataUrl,
      createdAt: p.createdAt || Date.now(),
    });
    return;
  }

  if (event === 'story_delete') {
    const storyId = (payload as { storyId?: string })?.storyId;
    if (storyId) removeStoryLocal(storyId);
    return;
  }

  if (event === 'story_view') {
    const p = payload as {
      storyId?: string;
      authorUid?: string;
      viewer?: StoryActivityEntry;
    };
    if (p?.storyId && p?.authorUid && p.viewer) {
      if (p.authorUid === uid || readActiveStories().some((s) => s.id === p.storyId && s.authorUid === p.authorUid)) {
        upsertCreatorView(p.authorUid, p.storyId, p.viewer);
      }
    }
    return;
  }

  if (event === 'story_like') {
    const p = payload as {
      storyId?: string;
      authorUid?: string;
      liker?: StoryActivityEntry;
      liked?: boolean;
    };
    if (p?.storyId && p?.authorUid && p.liker) {
      if (p.authorUid === uid || readActiveStories().some((s) => s.id === p.storyId && s.authorUid === p.authorUid)) {
        upsertCreatorLike(p.authorUid, p.storyId, p.liker, Boolean(p.liked));
      }
    }
    return;
  }

  if (event === 'story_sync_request') {
    if (!uid) return;
    const requester = (payload as { uid?: string })?.uid;
    if (requester === uid) return;

    const mine = readActiveStories().filter((s) => s.authorUid === uid);
    for (const s of mine) {
      if (requester && !canUserViewStory(s, requester)) continue;
      void broadcastEvent('story_upsert', s as unknown as Record<string, unknown>);
      if (s.mediaId && !s.remoteUrl) {
        void getChatMediaLocal(s.mediaId).then((m) => {
          if (m && m.dataUrl.length <= 750_000) {
            void broadcastEvent('story_media', m as unknown as Record<string, unknown>);
          }
        });
      }
    }

    // Resend recorded views & likes on the requester's active stories
    const requesterStories = readActiveStories().filter((s) =>
      requester ? s.authorUid === requester : s.authorUid !== uid
    );
    if (requesterStories.length > 0) {
      const seenSet = readViewedStoryIds(uid);
      const likedSet = readMyLikedStoryIds(uid);
      const viewerEntry = readCachedViewerEntry(uid);
      for (const s of requesterStories) {
        if (seenSet.has(s.id)) {
          void broadcastEvent('story_view', {
            storyId: s.id,
            authorUid: s.authorUid,
            viewer: viewerEntry,
          });
        }
        if (likedSet.has(s.id)) {
          void broadcastEvent('story_like', {
            storyId: s.id,
            authorUid: s.authorUid,
            liker: viewerEntry,
            liked: true,
          });
        }
      }
    }
  }
}

async function getOrCreateStoryChannel(): Promise<RealtimeChannel> {
  if (sharedChannel) {
    const chState = (sharedChannel as unknown as { state?: string }).state;
    if (chState === 'closed' || chState === 'errored') {
      const dead = sharedChannel;
      sharedChannel = null;
      sharedSubscribed = false;
      sharedSubscribePromise = null;
      void supabase.removeChannel(dead);
    }
  }

  if (sharedChannel && sharedSubscribed) return sharedChannel;
  if (sharedSubscribePromise) return sharedSubscribePromise;

  sharedSubscribePromise = new Promise<RealtimeChannel>((resolve) => {
    const channel = supabase
      .channel(STORY_CHANNEL_NAME, {
        config: { broadcast: { ack: false, self: false } },
      })
      .on('broadcast', { event: 'story_upsert' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_upsert', payload)
      )
      .on('broadcast', { event: 'story_media' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_media', payload)
      )
      .on('broadcast', { event: 'story_delete' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_delete', payload)
      )
      .on('broadcast', { event: 'story_view' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_view', payload)
      )
      .on('broadcast', { event: 'story_like' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_like', payload)
      )
      .on('broadcast', { event: 'story_sync_request' }, ({ payload }) =>
        handleIncomingStoryBroadcast('story_sync_request', payload)
      );

    sharedChannel = channel;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      sharedSubscribePromise = null;
      resolve(channel);
    };

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        sharedSubscribed = true;
        finish();
        if (activeSubscriberUid) {
          void channel.send({
            type: 'broadcast',
            event: 'story_sync_request',
            payload: { uid: activeSubscriberUid },
          });
        }
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        if (sharedChannel === channel) {
          sharedSubscribed = false;
          sharedChannel = null;
          sharedSubscribePromise = null;
        }
        finish();
      }
    });

    window.setTimeout(finish, 3500);
  });

  return sharedSubscribePromise;
}

async function broadcastEvent(event: string, payload: Record<string, unknown>) {
  try {
    storyBc?.postMessage({ event, payload });
  } catch {
    // Ignore BroadcastChannel errors
  }
  try {
    const ch = await getOrCreateStoryChannel();
    await ch.send({
      type: 'broadcast',
      event,
      payload,
    });
  } catch {
    // Offline/fallback handled via storage, DB & localStorage
  }
}

export function subscribeStories(
  myUid: string,
  onStories: (stories: StoryRecord[]) => void,
  onCreatorActivity?: (map: Record<string, StoryActivity>) => void,
  onViewerFlags?: (flags: { seen: Set<string>; liked: Set<string> }) => void
): () => void {
  activeSubscriberUid = myUid;

  const pushAll = () => {
    onStories(readActiveStories(myUid));
    onCreatorActivity?.(readCreatorActivityMap(myUid));
    onViewerFlags?.({
      seen: readViewedStoryIds(myUid),
      liked: readMyLikedStoryIds(myUid),
    });
  };
  pushAll();
  void syncStoriesFromCloud(myUid);

  const onSyncStories = () => onStories(readActiveStories(myUid));
  const onSyncActivity = () => onCreatorActivity?.(readCreatorActivityMap(myUid));
  const onSyncFlags = () =>
    onViewerFlags?.({
      seen: readViewedStoryIds(myUid),
      liked: readMyLikedStoryIds(myUid),
    });
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === STORIES_STORAGE_KEY || e.key === DELETED_STORIES_KEY) {
      onSyncStories();
    }
    if (!e.key || e.key.startsWith(CREATOR_ACTIVITY_PREFIX)) onSyncActivity();
    if (!e.key || e.key.startsWith(VIEWED_BY_ME_PREFIX) || e.key.startsWith(LIKED_BY_ME_PREFIX)) {
      onSyncFlags();
    }
  };
  const onBcMessage = (e: MessageEvent) => {
    const data = e.data as { event?: string; payload?: unknown } | null;
    if (data?.event) {
      handleIncomingStoryBroadcast(data.event, data.payload);
    }
  };

  window.addEventListener('folio-stories-sync', onSyncStories);
  window.addEventListener('folio-story-activity-sync', onSyncActivity);
  window.addEventListener('folio-story-flags-sync', onSyncFlags);
  window.addEventListener('storage', onStorage);
  storyBc?.addEventListener('message', onBcMessage);

  const onWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void getOrCreateStoryChannel().then((ch) => {
      if (sharedSubscribed && activeSubscriberUid === myUid) {
        void ch.send({
          type: 'broadcast',
          event: 'story_sync_request',
          payload: { uid: myUid },
        });
      }
    });
    void syncStoriesFromCloud(myUid);
  };
  window.addEventListener('focus', onWake);
  window.addEventListener('online', onWake);
  document.addEventListener('visibilitychange', onWake);

  const expiryTimer = window.setInterval(onSyncStories, 15_000);
  const cloudSyncTimer = window.setInterval(() => {
    void syncStoriesFromCloud(myUid);
    if (!sharedChannel || !sharedSubscribed) {
      void getOrCreateStoryChannel();
    }
  }, 25_000);

  subscriberCount += 1;
  void getOrCreateStoryChannel().then((ch) => {
    if (sharedSubscribed && activeSubscriberUid === myUid) {
      void ch.send({
        type: 'broadcast',
        event: 'story_sync_request',
        payload: { uid: myUid },
      });
    }
  });

  // Subscribe to Postgres story_activity changes if table exists
  let activityPgChannel: RealtimeChannel | null = null;
  if (!storyActivityTableMissing && myUid) {
    activityPgChannel = supabase
      .channel(`story_activity_${myUid}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'story_activity',
          filter: `author_uid=eq.${myUid}`,
        },
        (payload) => {
          const row = (payload.new || payload.old) as Record<string, unknown> | undefined;
          const sid = row?.story_id ? String(row.story_id) : '';
          if (sid) {
            void syncCreatorActivityForStory(sid, myUid);
          }
        }
      )
      .subscribe();
  }

  return () => {
    window.clearInterval(expiryTimer);
    window.clearInterval(cloudSyncTimer);
    window.removeEventListener('folio-stories-sync', onSyncStories);
    window.removeEventListener('folio-story-activity-sync', onSyncActivity);
    window.removeEventListener('folio-story-flags-sync', onSyncFlags);
    window.removeEventListener('storage', onStorage);
    storyBc?.removeEventListener('message', onBcMessage);
    window.removeEventListener('focus', onWake);
    window.removeEventListener('online', onWake);
    document.removeEventListener('visibilitychange', onWake);
    if (activityPgChannel) {
      void supabase.removeChannel(activityPgChannel);
    }
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0 && sharedChannel) {
      const ch = sharedChannel;
      sharedChannel = null;
      sharedSubscribed = false;
      sharedSubscribePromise = null;
      void supabase.removeChannel(ch);
    }
  };
}

export function useActiveStoryAuthorUids(viewerUid?: string): Set<string> {
  const [uids, setUids] = useState<Set<string>>(() => {
    return new Set(readActiveStories(viewerUid).map((s) => s.authorUid));
  });

  useEffect(() => {
    const refresh = () => {
      setUids(new Set(readActiveStories(viewerUid).map((s) => s.authorUid)));
    };
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === STORIES_STORAGE_KEY || e.key === DELETED_STORIES_KEY) refresh();
    };
    window.addEventListener('folio-stories-sync', refresh);
    window.addEventListener('storage', onStorage);
    const timer = window.setInterval(refresh, 20_000);
    return () => {
      window.removeEventListener('folio-stories-sync', refresh);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
    };
  }, [viewerUid]);

  return uids;
}

export function useUnviewedStoryAuthorUids(viewerUid?: string): Set<string> {
  const compute = (uid?: string) => {
    if (!uid) return new Set<string>();
    const seen = readViewedStoryIds(uid);
    const stories = readActiveStories(uid);
    const unviewed = new Set<string>();
    for (const s of stories) {
      if (s.authorUid !== uid && !seen.has(s.id)) {
        unviewed.add(s.authorUid);
      }
    }
    return unviewed;
  };

  const [uids, setUids] = useState<Set<string>>(() => compute(viewerUid));

  useEffect(() => {
    const refresh = () => {
      setUids(compute(viewerUid));
    };
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === STORIES_STORAGE_KEY ||
        e.key === DELETED_STORIES_KEY ||
        e.key.startsWith(VIEWED_BY_ME_PREFIX)
      ) {
        refresh();
      }
    };
    window.addEventListener('folio-stories-sync', refresh);
    window.addEventListener('folio-story-flags-sync', refresh);
    window.addEventListener('storage', onStorage);
    const timer = window.setInterval(refresh, 20_000);
    return () => {
      window.removeEventListener('folio-stories-sync', refresh);
      window.removeEventListener('folio-story-flags-sync', refresh);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
    };
  }, [viewerUid]);

  return uids;
}

export async function publishTextStory(params: {
  profile: UserProfile;
  text: string;
  themeId: string;
  fontStyle?: StoryFontStyle;
  textColor?: string;
  textBgMode?: StoryTextBgMode;
  canvasLayout?: StoryCanvasLayout;
  textTransform?: StoryOverlayTransform;
  visibility?: StoryVisibility;
  allowedUids?: string[];
  durationSec?: StoryDurationSec;
}): Promise<StoryRecord> {
  const cleanText = params.text.trim().slice(0, 280);
  if (!cleanText) throw new Error('Write something for your status.');
  const now = Date.now();
  const expiresAt = now + STORY_TTL_MS;
  const visibility: StoryVisibility = params.visibility === 'selected' ? 'selected' : 'everyone';
  const allowedUids =
    visibility === 'selected'
      ? Array.from(new Set((params.allowedUids || []).filter((u) => u && u !== params.profile.uid)))
      : undefined;

  if (visibility === 'selected' && (!allowedUids || allowedUids.length === 0)) {
    throw new Error('Select at least one @handle for Friends Only.');
  }

  const story: StoryRecord = {
    id: `st_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    authorUid: params.profile.uid,
    authorHandle: params.profile.handle,
    authorDisplayName: params.profile.displayName,
    authorAvatarColor: params.profile.avatarColor,
    kind: 'text',
    text: cleanText,
    themeId: params.themeId,
    fontStyle: params.fontStyle || 'classic',
    textColor: params.textColor,
    textBgMode: params.textBgMode || 'none',
    canvasLayout: params.canvasLayout || 'full',
    textTransform: params.textTransform || { x: 0, y: 0, scale: 1 },
    visibility,
    allowedUids,
    durationSec: params.durationSec || 15,
    createdAt: now,
    expiresAt,
  };
  upsertStoryLocal(story);
  await Promise.all([
    uploadStoryJson(`${FEED_FOLDER}/${expiresAt}_${story.id}.json`, story),
    broadcastEvent('story_upsert', story as unknown as Record<string, unknown>),
  ]);
  return story;
}

export async function publishMediaStory(params: {
  profile: UserProfile;
  file: File;
  kind: 'image' | 'video';
  caption?: string;
  themeId?: string;
  fontStyle?: StoryFontStyle;
  textColor?: string;
  textBgMode?: StoryTextBgMode;
  canvasLayout?: StoryCanvasLayout;
  textTransform?: StoryOverlayTransform;
  mediaTransform?: StoryOverlayTransform;
  visibility?: StoryVisibility;
  allowedUids?: string[];
  durationSec?: StoryDurationSec;
}): Promise<StoryRecord> {
  const prepared = await prepareMediaAttachment(params.file, params.kind);
  const now = Date.now();
  const expiresAt = now + STORY_TTL_MS;
  const visibility: StoryVisibility = params.visibility === 'selected' ? 'selected' : 'everyone';
  const allowedUids =
    visibility === 'selected'
      ? Array.from(new Set((params.allowedUids || []).filter((u) => u && u !== params.profile.uid)))
      : undefined;

  if (visibility === 'selected' && (!allowedUids || allowedUids.length === 0)) {
    throw new Error('Select at least one @handle for Friends Only.');
  }

  const mediaRecord = {
    id: prepared.id,
    kind: prepared.kind,
    mimeType: prepared.mimeType,
    name: prepared.name,
    dataUrl: prepared.dataUrl,
    createdAt: now,
  };
  await saveChatMediaLocal(mediaRecord);

  let remoteUrl: string | undefined;
  try {
    const ext =
      prepared.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '').slice(0, 6) ||
      (params.kind === 'image' ? 'jpg' : 'mp4');
    const path = `stories/${params.profile.uid}/${prepared.id}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, prepared.file, {
      contentType: prepared.mimeType,
      upsert: true,
    });
    if (!error) {
      const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
      if (data?.publicUrl) remoteUrl = data.publicUrl;
    }
  } catch {
    // Optional bucket; broadcast payload delivers media directly
  }

  if (prepared.dataUrl.length <= 750_000) {
    await broadcastEvent('story_media', mediaRecord as unknown as Record<string, unknown>);
  }

  const story: StoryRecord = {
    id: `st_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    authorUid: params.profile.uid,
    authorHandle: params.profile.handle,
    authorDisplayName: params.profile.displayName,
    authorAvatarColor: params.profile.avatarColor,
    kind: params.kind,
    text: params.caption?.trim().slice(0, 220) || undefined,
    themeId: params.themeId,
    fontStyle: params.fontStyle || 'classic',
    textColor: params.textColor,
    textBgMode: params.textBgMode || 'translucent',
    canvasLayout: params.canvasLayout || 'full',
    textTransform: params.textTransform || { x: 0, y: 22, scale: 1 },
    mediaTransform: params.mediaTransform || { x: 0, y: 0, scale: 1 },
    visibility,
    allowedUids,
    durationSec: params.durationSec || 15,
    mediaId: prepared.id,
    remoteUrl,
    createdAt: now,
    expiresAt,
  };
  upsertStoryLocal(story);
  await Promise.all([
    uploadStoryJson(`${FEED_FOLDER}/${expiresAt}_${story.id}.json`, story),
    broadcastEvent('story_upsert', story as unknown as Record<string, unknown>),
  ]);
  return story;
}

export async function deleteOwnStory(storyId: string, myUid: string): Promise<void> {
  const existing = readActiveStories().find((s) => s.id === storyId);
  if (!existing || existing.authorUid !== myUid) return;
  removeStoryLocal(storyId);
  await Promise.all([
    uploadStoryJson(`${DELETED_FOLDER}/${storyId}.json`, {
      storyId,
      authorUid: myUid,
      deletedAt: Date.now(),
    }),
    broadcastEvent('story_delete', { storyId, authorUid: myUid }),
  ]);
}

export async function recordStoryView(story: StoryRecord, viewer: UserProfile): Promise<void> {
  if (!story || !viewer) return;
  cacheStoryViewerProfile(viewer);

  const seenKey = `${VIEWED_BY_ME_PREFIX}${viewer.uid}`;
  const seen = readUidSet(seenKey);
  if (!seen.has(story.id)) {
    seen.add(story.id);
    writeUidSet(seenKey, seen, 'folio-story-flags-sync');
  }
  if (story.authorUid === viewer.uid) return;

  const entry: StoryActivityEntry = {
    uid: viewer.uid,
    handle: viewer.handle,
    displayName: viewer.displayName,
    avatarColor: viewer.avatarColor,
    at: Date.now(),
  };

  // Persist locally on creator's local activity map (for same-device & immediate sync)
  upsertCreatorView(story.authorUid, story.id, entry);

  const pgWrite = !storyActivityTableMissing
    ? supabase
        .from('story_activity')
        .insert({
          story_id: story.id,
          author_uid: story.authorUid,
          viewer_uid: viewer.uid,
          viewer_handle: viewer.handle,
          viewer_display_name: viewer.displayName.slice(0, 60),
          viewer_avatar_color: viewer.avatarColor.slice(0, 24),
          viewed_at: new Date(entry.at).toISOString(),
        })
        .then(({ error }) => {
          if (error && isMissingSchemaError(error)) {
            storyActivityTableMissing = true;
          }
        })
    : Promise.resolve();

  await Promise.all([
    pgWrite,
    uploadStoryJson(`${ACTIVITY_FOLDER}/${story.id}/view_${viewer.uid}.json`, {
      ...entry,
      kind: 'view',
    }),
    broadcastEvent('story_view', {
      storyId: story.id,
      authorUid: story.authorUid,
      viewer: entry,
    }),
  ]);
}

export async function toggleStoryLike(story: StoryRecord, viewer: UserProfile): Promise<boolean> {
  if (!story || !viewer) return false;
  cacheStoryViewerProfile(viewer);

  const likeKey = `${LIKED_BY_ME_PREFIX}${viewer.uid}`;
  const likedSet = readUidSet(likeKey);
  const nextLiked = !likedSet.has(story.id);
  if (nextLiked) {
    likedSet.add(story.id);
  } else {
    likedSet.delete(story.id);
  }
  writeUidSet(likeKey, likedSet, 'folio-story-flags-sync');

  if (nextLiked) {
    const seenKey = `${VIEWED_BY_ME_PREFIX}${viewer.uid}`;
    const seen = readUidSet(seenKey);
    if (!seen.has(story.id)) {
      seen.add(story.id);
      writeUidSet(seenKey, seen, 'folio-story-flags-sync');
    }
  }

  if (story.authorUid === viewer.uid) {
    return nextLiked;
  }

  const now = Date.now();
  const nonce = Math.random().toString(36).slice(2, 6);
  const liker: StoryActivityEntry = {
    uid: viewer.uid,
    handle: viewer.handle,
    displayName: viewer.displayName,
    avatarColor: viewer.avatarColor,
    at: now,
  };

  // Persist locally on creator's local activity map (for same-device & immediate sync)
  upsertCreatorLike(story.authorUid, story.id, liker, nextLiked);

  const pgWrite = !storyActivityTableMissing
    ? supabase
        .from('story_activity')
        .upsert(
          {
            story_id: story.id,
            author_uid: story.authorUid,
            viewer_uid: viewer.uid,
            viewer_handle: viewer.handle,
            viewer_display_name: viewer.displayName.slice(0, 60),
            viewer_avatar_color: viewer.avatarColor.slice(0, 24),
            viewed_at: new Date(now).toISOString(),
            liked: nextLiked,
            liked_at: nextLiked ? new Date(now).toISOString() : null,
          },
          { onConflict: 'story_id,viewer_uid' }
        )
        .then(({ error }) => {
          if (error && isMissingSchemaError(error)) {
            storyActivityTableMissing = true;
          }
        })
    : Promise.resolve();

  await Promise.all([
    pgWrite,
    uploadStoryJson(`${ACTIVITY_FOLDER}/${story.id}/like_${now}_${nonce}_${viewer.uid}.json`, {
      ...liker,
      kind: 'like',
      liked: nextLiked,
    }),
    broadcastEvent('story_like', {
      storyId: story.id,
      authorUid: story.authorUid,
      liker,
      liked: nextLiked,
    }),
  ]);
  return nextLiked;
}
