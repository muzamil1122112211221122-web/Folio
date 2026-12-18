import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

const PRESENCE_CHANNEL_NAME = 'folio_online_presence_v1';

let activeUid: string | null = null;
let activeChannel: RealtimeChannel | null = null;
let onlineSet = new Set<string>();
const listeners = new Set<(uids: Set<string>) => void>();

function notifyListeners() {
  const snapshot = new Set(onlineSet);
  listeners.forEach((cb) => cb(snapshot));
}

function syncPresenceState(channel: RealtimeChannel) {
  try {
    const state = channel.presenceState() as Record<string, Array<Record<string, unknown>>>;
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
  notifyListeners();

  const channel = supabase.channel(PRESENCE_CHANNEL_NAME, {
    config: {
      presence: { key: uid },
    },
  });
  activeChannel = channel;

  const trackSelf = () => {
    if (activeChannel !== channel) return;
    void channel.track({ uid, onlineAt: Date.now() }).catch(() => {});
  };

  channel
    .on('presence', { event: 'sync' }, () => syncPresenceState(channel))
    .on('presence', { event: 'join' }, () => syncPresenceState(channel))
    .on('presence', { event: 'leave' }, () => syncPresenceState(channel))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        trackSelf();
        syncPresenceState(channel);
      }
    });

  const onVisibleOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      trackSelf();
    }
  };
  const heartbeat =
    typeof window !== 'undefined' ? window.setInterval(trackSelf, 25_000) : null;

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
  }

  return () => {
    if (heartbeat !== null && typeof window !== 'undefined') {
      window.clearInterval(heartbeat);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onVisibleOrFocus);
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
