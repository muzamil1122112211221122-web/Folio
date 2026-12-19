import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

const PRESENCE_CHANNEL_NAME = 'folio_online_presence_v1';
const LAST_ACTIVE_FOLDER = 'last-active';
const LAST_ACTIVE_CACHE_PREFIX = 'folio_last_active_v1_';
const LAST_ACTIVE_UPLOAD_MIN_INTERVAL_MS = 60_000;

let activeUid: string | null = null;
let activeChannel: RealtimeChannel | null = null;
let onlineSet = new Set<string>();
const listeners = new Set<(uids: Set<string>) => void>();
const lastActiveListeners = new Set<(uid: string, ts: number) => void>();
const lastActiveMemory = new Map<string, number>();
const lastActivePendingFetches = new Map<string, Promise<number | null>>();
let lastUploadAt = 0;

function readCachedLastActive(uid: string): number | null {
  if (!uid) return null;
  const mem = lastActiveMemory.get(uid);
  if (typeof mem === 'number' && mem > 0) return mem;
  try {
    const raw = localStorage.getItem(`${LAST_ACTIVE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      lastActiveMemory.set(uid, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedLastActive(uid: string, timestamp: number): void {
  if (!uid || !Number.isFinite(timestamp) || timestamp <= 0) return;
  const prev = lastActiveMemory.get(uid) || 0;
  if (timestamp < prev) return;
  lastActiveMemory.set(uid, timestamp);
  try {
    localStorage.setItem(`${LAST_ACTIVE_CACHE_PREFIX}${uid}`, String(timestamp));
  } catch {
    // Ignore quota errors
  }
  lastActiveListeners.forEach((cb) => cb(uid, timestamp));
}

function broadcastLastActive(uid: string, timestamp: number): void {
  if (!activeChannel) return;
  try {
    void activeChannel.send({
      type: 'broadcast',
      event: 'last_active',
      payload: { uid, lastActiveAt: timestamp },
    });
  } catch {
    // Ignore transient broadcast errors
  }
}

async function persistLastActive(uid: string, force = false): Promise<void> {
  if (!uid) return;
  const now = Date.now();
  writeCachedLastActive(uid, now);
  if (force) {
    broadcastLastActive(uid, now);
  }
  if (!force && now - lastUploadAt < LAST_ACTIVE_UPLOAD_MIN_INTERVAL_MS) return;
  lastUploadAt = now;
  try {
    const blob = new Blob([JSON.stringify({ uid, lastActiveAt: now })], {
      type: 'application/json',
    });
    await supabase.storage
      .from('chat-media')
      .upload(`${LAST_ACTIVE_FOLDER}/${uid}.json`, blob, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0',
      });
  } catch {
    // Ignore transient network errors
  }
}

export async function fetchUserLastActive(uid: string, force = false): Promise<number | null> {
  if (!uid) return null;
  const cached = readCachedLastActive(uid);
  if (!force && cached && Date.now() - cached < 15_000) {
    return cached;
  }
  const existing = lastActivePendingFetches.get(uid);
  if (existing) return existing;

  const task = (async () => {
    try {
      const path = `${LAST_ACTIVE_FOLDER}/${uid}.json`;
      const { data: urlData } = supabase.storage.from('chat-media').getPublicUrl(path);
      if (urlData?.publicUrl) {
        const sep = urlData.publicUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${urlData.publicUrl}${sep}t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const parsed = (await res.json()) as { lastActiveAt?: unknown };
          const ts = Number(parsed?.lastActiveAt || 0);
          if (Number.isFinite(ts) && ts > 0) {
            writeCachedLastActive(uid, ts);
            return lastActiveMemory.get(uid) ?? ts;
          }
        }
      }
    } catch {
      // Fall through to cached value
    } finally {
      lastActivePendingFetches.delete(uid);
    }
    return cached;
  })();

  lastActivePendingFetches.set(uid, task);
  return task;
}

function notifyListeners() {
  const snapshot = new Set(onlineSet);
  listeners.forEach((cb) => cb(snapshot));
}

function syncPresenceState(channel: RealtimeChannel) {
  try {
    const state = channel.presenceState() as Record<string, Array<Record<string, unknown>>>;
    const prevOnline = onlineSet;
    const next = new Set<string>();
    for (const [key, metas] of Object.entries(state)) {
      if (Array.isArray(metas) && metas.length > 0) {
        const uid = String(metas[0]?.uid || key || '');
        if (uid) next.add(uid);
      } else if (key) {
        next.add(key);
      }
    }
    if (activeUid) {
      next.add(activeUid);
    }
    const now = Date.now();
    prevOnline.forEach((uid) => {
      if (!next.has(uid)) {
        writeCachedLastActive(uid, now);
      }
    });
    onlineSet = next;
    notifyListeners();
  } catch {
    // Ignore transient presence state errors
  }
}

export function startOnlinePresence(uid: string): () => void {
  if (!uid) return () => {};
  if (activeChannel) {
    void supabase.removeChannel(activeChannel);
    activeChannel = null;
  }

  activeUid = uid;
  onlineSet = new Set([uid]);
  lastUploadAt = 0;
  notifyListeners();
  void persistLastActive(uid, true);

  const channel = supabase.channel(PRESENCE_CHANNEL_NAME, {
    config: {
      presence: { key: uid },
    },
  });
  activeChannel = channel;

  const trackSelf = () => {
    if (activeChannel !== channel) return;
    void channel.track({ uid, onlineAt: Date.now() }).catch(() => {});
    void persistLastActive(uid, false);
  };

  channel
    .on('presence', { event: 'sync' }, () => syncPresenceState(channel))
    .on('presence', { event: 'join' }, () => syncPresenceState(channel))
    .on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
      const now = Date.now();
      if (key) writeCachedLastActive(String(key), now);
      if (Array.isArray(leftPresences)) {
        for (const p of leftPresences) {
          const leftUid = String((p as Record<string, unknown>)?.uid || '');
          if (leftUid) writeCachedLastActive(leftUid, now);
        }
      }
      syncPresenceState(channel);
    })
    .on('broadcast', { event: 'last_active' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as { uid?: unknown; lastActiveAt?: unknown };
      const remoteUid = String(p.uid || '');
      const ts = Number(p.lastActiveAt || 0);
      if (remoteUid && Number.isFinite(ts) && ts > 0) {
        writeCachedLastActive(remoteUid, ts);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        trackSelf();
        broadcastLastActive(uid, Date.now());
        syncPresenceState(channel);
      }
    });

  const onVisibleOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      trackSelf();
    } else if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void persistLastActive(uid, true);
    }
  };
  const onPageHide = () => {
    void persistLastActive(uid, true);
  };
  const heartbeat =
    typeof window !== 'undefined' ? window.setInterval(trackSelf, 25_000) : null;

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onVisibleOrFocus);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
  }

  return () => {
    void persistLastActive(uid, true);
    if (heartbeat !== null && typeof window !== 'undefined') {
      window.clearInterval(heartbeat);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onVisibleOrFocus);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
    }
    if (activeChannel === channel) {
      activeChannel = null;
    }
    if (activeUid === uid) {
      activeUid = null;
    }
    onlineSet = new Set();
    notifyListeners();
    void channel.untrack().catch(() => {});
    void supabase.removeChannel(channel);
  };
}

export function subscribeOnlineUsers(cb: (uids: Set<string>) => void): () => void {
  listeners.add(cb);
  cb(new Set(onlineSet));
  return () => {
    listeners.delete(cb);
  };
}

export function useOnlineUsers(): Set<string> {
  const [uids, setUids] = useState<Set<string>>(() => new Set(onlineSet));
  useEffect(() => {
    return subscribeOnlineUsers(setUids);
  }, []);
  return uids;
}

export function useUserLastActive(uid: string | null | undefined, isOnline: boolean): number | null {
  const [lastActiveAt, setLastActiveAt] = useState<number | null>(() =>
    uid ? readCachedLastActive(uid) : null
  );

  useEffect(() => {
    if (!uid) {
      setLastActiveAt(null);
      return;
    }
    let active = true;
    setLastActiveAt(readCachedLastActive(uid));

    const onLiveUpdate = (updatedUid: string, ts: number) => {
      if (!active || updatedUid !== uid) return;
      setLastActiveAt((prev) => (prev && prev > ts ? prev : ts));
    };
    lastActiveListeners.add(onLiveUpdate);

    if (isOnline) {
      writeCachedLastActive(uid, Date.now());
      return () => {
        active = false;
        lastActiveListeners.delete(onLiveUpdate);
      };
    }

    const load = () => {
      void fetchUserLastActive(uid, true).then((ts) => {
        if (active && ts && ts > 0) {
          setLastActiveAt((prev) => (prev && prev > ts ? prev : ts));
        }
      });
    };
    load();
    const interval = window.setInterval(load, 20_000);
    return () => {
      active = false;
      lastActiveListeners.delete(onLiveUpdate);
      window.clearInterval(interval);
    };
  }, [uid, isOnline]);

  return lastActiveAt;
}
