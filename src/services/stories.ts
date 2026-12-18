import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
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
export type StoryCanvasLayout = 'full' | 'framed' | 'polaroid';
export type StoryVisibility = 'everyone' | 'selected';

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

export const STORY_THEMES: StoryThemePreset[] = [
  {
    id: 'adaptive',
    label: 'Auto',
    gradientClass: 'bg-white dark:bg-[#0B0B0B]',
    textClass: 'text-neutral-950 dark:text-white',
    swatchHex: '#737373',
  },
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

let sharedChannel: RealtimeChannel | null = null;
let sharedSubscribed = false;
let subscriberCount = 0;

function emitStorySync(topic: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(topic));
  }
}

export function getStoryTheme(themeId?: string): StoryThemePreset {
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

async function uploadStoryJson(path: string, data: unknown): Promise<void> {
  try {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    await supabase.storage.from(BUCKET_NAME).upload(path, blob, {
      contentType: 'application/json',
      upsert: true,
    });
  } catch {
    // Graceful fallback if storage unavailable
  }
}

async function fetchJsonFromPublicBucket<T>(path: string): Promise<T | null> {
  try {
    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
    if (!data?.publicUrl) return null;
    const res = await fetch(data.publicUrl, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

let remoteSyncInFlight = false;

export async function syncStoriesFromCloud(myUid: string): Promise<void> {
  if (!myUid || remoteSyncInFlight) return;
  remoteSyncInFlight = true;
  try {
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

    if (feedRes.error || !feedRes.data) return;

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

    // Sync views & likes strictly for MY own active stories
    const myStories = readActiveStories().filter((s) => s.authorUid === myUid);
    for (const story of myStories.slice(0, 12)) {
      await syncCreatorActivityForStory(story.id, myUid);
    }
  } catch {
    // Offline fallback
  } finally {
    remoteSyncInFlight = false;
  }
}

export async function syncCreatorActivityForStory(
  storyId: string,
  creatorUid: string
): Promise<void> {
  if (!storyId || !creatorUid) return;
  try {
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .list(`${ACTIVITY_FOLDER}/${storyId}`, { limit: 150 });
    if (error || !data || data.length === 0) return;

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
    }

    existingMap[storyId] = {
      views: Array.from(viewsByUid.values()).sort((a, b) => a.at - b.at),
      likes: Array.from(latestLikeByUid.values())
        .filter((x) => x.liked)
        .map((x) => x.entry)
        .sort((a, b) => a.at - b.at),
    };
    writeCreatorActivityMap(creatorUid, existingMap);
  } catch {
    // Ignore storage activity read failures
  }
}

async function ensureStoryChannel(): Promise<RealtimeChannel> {
  if (sharedChannel && sharedSubscribed) return sharedChannel;
  if (sharedChannel) {
    return new Promise((resolve) => {
      let checks = 0;
      const timer = window.setInterval(() => {
        checks += 1;
        if ((sharedChannel && sharedSubscribed) || checks >= 25) {
          window.clearInterval(timer);
          if (sharedChannel) resolve(sharedChannel);
        }
      }, 100);
    });
  }

  return new Promise((resolve) => {
    const channel = supabase.channel(STORY_CHANNEL_NAME);
    sharedChannel = channel;
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        sharedSubscribed = true;
        resolve(channel);
      }
    });
    window.setTimeout(() => resolve(channel), 2500);
  });
}

async function broadcastEvent(event: string, payload: Record<string, unknown>) {
  try {
    const ch = await ensureStoryChannel();
    await ch.send({
      type: 'broadcast',
      event,
      payload,
    });
  } catch {
    // Offline/fallback handled via storage & localStorage
  }
}

export function subscribeStories(
  myUid: string,
  onStories: (stories: StoryRecord[]) => void,
  onCreatorActivity?: (map: Record<string, StoryActivity>) => void,
  onViewerFlags?: (flags: { seen: Set<string>; liked: Set<string> }) => void
): () => void {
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

  window.addEventListener('folio-stories-sync', onSyncStories);
  window.addEventListener('folio-story-activity-sync', onSyncActivity);
  window.addEventListener('folio-story-flags-sync', onSyncFlags);
  window.addEventListener('storage', onStorage);

  const expiryTimer = window.setInterval(onSyncStories, 15_000);
  const cloudSyncTimer = window.setInterval(() => void syncStoriesFromCloud(myUid), 15_000);

  subscriberCount += 1;
  let localChan: RealtimeChannel | null = null;

  if (!sharedChannel) {
    localChan = supabase
      .channel(STORY_CHANNEL_NAME)
      .on('broadcast', { event: 'story_upsert' }, ({ payload }) => {
        if (payload && typeof payload === 'object') {
          upsertStoryLocal(payload as StoryRecord);
        }
      })
      .on('broadcast', { event: 'story_media' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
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
      })
      .on('broadcast', { event: 'story_delete' }, ({ payload }) => {
        const storyId = (payload as { storyId?: string })?.storyId;
        if (storyId) removeStoryLocal(storyId);
      })
      .on('broadcast', { event: 'story_view' }, ({ payload }) => {
        const p = payload as {
          storyId?: string;
          authorUid?: string;
          viewer?: StoryActivityEntry;
        };
        if (p?.storyId && p?.authorUid === myUid && p.viewer) {
          upsertCreatorView(myUid, p.storyId, p.viewer);
        }
      })
      .on('broadcast', { event: 'story_like' }, ({ payload }) => {
        const p = payload as {
          storyId?: string;
          authorUid?: string;
          liker?: StoryActivityEntry;
          liked?: boolean;
        };
        if (p?.storyId && p?.authorUid === myUid && p.liker) {
          upsertCreatorLike(myUid, p.storyId, p.liker, Boolean(p.liked));
        }
      })
      .on('broadcast', { event: 'story_sync_request' }, ({ payload }) => {
        const requester = (payload as { uid?: string })?.uid;
        if (requester === myUid) return;
        const mine = readActiveStories().filter((s) => s.authorUid === myUid);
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
      });

    sharedChannel = localChan;
    localChan.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        sharedSubscribed = true;
        void localChan?.send({
          type: 'broadcast',
          event: 'story_sync_request',
          payload: { uid: myUid },
        });
      }
    });
  } else if (sharedSubscribed) {
    void sharedChannel.send({
      type: 'broadcast',
      event: 'story_sync_request',
      payload: { uid: myUid },
    });
  }

  return () => {
    window.clearInterval(expiryTimer);
    window.clearInterval(cloudSyncTimer);
    window.removeEventListener('folio-stories-sync', onSyncStories);
    window.removeEventListener('folio-story-activity-sync', onSyncActivity);
    window.removeEventListener('folio-story-flags-sync', onSyncFlags);
    window.removeEventListener('storage', onStorage);
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0 && sharedChannel) {
      const ch = sharedChannel;
      sharedChannel = null;
      sharedSubscribed = false;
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
  await Promise.all([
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
  const likeKey = `${LIKED_BY_ME_PREFIX}${viewer.uid}`;
  const likedSet = readUidSet(likeKey);
  const nextLiked = !likedSet.has(story.id);
  if (nextLiked) {
    likedSet.add(story.id);
  } else {
    likedSet.delete(story.id);
  }
  writeUidSet(likeKey, likedSet, 'folio-story-flags-sync');

  if (story.authorUid === viewer.uid) {
    return nextLiked;
  }

  const now = Date.now();
  const liker: StoryActivityEntry = {
    uid: viewer.uid,
    handle: viewer.handle,
    displayName: viewer.displayName,
    avatarColor: viewer.avatarColor,
    at: now,
  };
  await Promise.all([
    uploadStoryJson(`${ACTIVITY_FOLDER}/${story.id}/like_${now}_${viewer.uid}.json`, {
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
