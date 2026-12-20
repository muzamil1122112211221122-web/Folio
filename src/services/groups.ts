import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type {
  GroupMember,
  GroupMemberRole,
  GroupMessage,
  GroupRecord,
  GroupSendPermission,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { formatMessagePreviewText } from './media';

const BUCKET = 'chat-media';
const GROUPS_ROOT = 'stories-feed/groups';
const GROUP_INBOX_ROOT = 'stories-feed/group-inbox';
const GROUP_CHANNEL_NAME = 'folio_groups_v1';
const GROUP_BC_NAME = 'folio_groups_bc_v1';

const GROUPS_CACHE_PREFIX = 'folio_groups_cache_v1_';
const GROUP_MSGS_CACHE_PREFIX = 'folio_group_msgs_v1_';
const GROUP_READ_PREFIX = 'folio_group_read_v1_';

export const GROUP_AVATAR_COLORS = [
  '#111111',
  '#1E293B',
  '#064E3B',
  '#312E81',
  '#7C2D12',
  '#4C1D95',
  '#0F766E',
  '#3F3F46',
];

type GroupEventType =
  | 'create'
  | 'update_info'
  | 'set_permission'
  | 'add_members'
  | 'remove_member'
  | 'make_admin'
  | 'remove_admin'
  | 'leave';

export interface GroupEventRecord {
  id: string;
  groupId: string;
  type: GroupEventType;
  actorUid: string;
  actorName: string;
  actorHandle: string;
  createdAt: number;
  // Optional fields by event type
  name?: string;
  bio?: string;
  avatarUrl?: string;
  avatarColor?: string;
  sendPermission?: GroupSendPermission;
  members?: Array<{
    uid: string;
    handle: string;
    displayName: string;
    avatarColor: string;
    avatarUrl?: string;
  }>;
  targetUid?: string;
  targetName?: string;
}

interface GroupReactionEvent {
  id: string;
  groupId: string;
  messageId: string;
  uid: string;
  emoji: string; // empty string removes reaction
  createdAt: number;
}

interface GroupDeleteEvent {
  id: string;
  groupId: string;
  messageId: string;
  uid: string;
  scope: 'me' | 'everyone';
  createdAt: number;
}

function padTs(ts: number): string {
  return String(Math.max(0, Math.floor(ts))).padStart(14, '0');
}

function randId(): string {
  return Math.random().toString(36).slice(2, 8);
}

function emitGroupSync(groupId?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('folio-group-sync', { detail: { groupId } }));
}

let sharedChannel: RealtimeChannel | null = null;
let sharedSubPromise: Promise<RealtimeChannel> | null = null;
let sharedReady = false;
let refCount = 0;

let groupBc: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    groupBc = new BroadcastChannel(GROUP_BC_NAME);
  }
} catch {
  groupBc = null;
}

const memoryEventsByGroup = new Map<string, Map<string, GroupEventRecord>>();
const memoryMsgsByGroup = new Map<string, Map<string, GroupMessage>>();
const memoryReactionsByGroup = new Map<string, GroupReactionEvent[]>();
const memoryDeletesByGroup = new Map<string, GroupDeleteEvent[]>();
const knownGroupIdsByUid = new Map<string, Set<string>>();

function getEventMap(groupId: string): Map<string, GroupEventRecord> {
  let map = memoryEventsByGroup.get(groupId);
  if (!map) {
    map = new Map();
    memoryEventsByGroup.set(groupId, map);
  }
  return map;
}

function getMsgMap(groupId: string): Map<string, GroupMessage> {
  let map = memoryMsgsByGroup.get(groupId);
  if (!map) {
    map = new Map();
    memoryMsgsByGroup.set(groupId, map);
  }
  return map;
}

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export function getGroupLastReadAt(myUid: string, groupId: string): number {
  return Number(readLocalJson<number>(`${GROUP_READ_PREFIX}${myUid}_${groupId}`, 0)) || 0;
}

export function markGroupRead(myUid: string, groupId: string, readAt?: number): void {
  if (!myUid || !groupId) return;
  const next = Math.max(getGroupLastReadAt(myUid, groupId), readAt || Date.now());
  writeLocalJson(`${GROUP_READ_PREFIX}${myUid}_${groupId}`, next);
  emitGroupSync(groupId);
}

function recordKnownGroupId(uid: string, groupId: string): void {
  if (!uid || !groupId) return;
  let set = knownGroupIdsByUid.get(uid);
  if (!set) {
    set = new Set();
    knownGroupIdsByUid.set(uid, set);
  }
  set.add(groupId);
}

function cacheGroupsForUid(uid: string, groups: GroupRecord[]): void {
  writeLocalJson(`${GROUPS_CACHE_PREFIX}${uid}`, groups.slice(0, 60));
}

function readCachedGroupsForUid(uid: string): GroupRecord[] {
  const list = readLocalJson<GroupRecord[]>(`${GROUPS_CACHE_PREFIX}${uid}`, []);
  return Array.isArray(list) ? list : [];
}

function cacheMessagesForGroup(groupId: string, msgs: GroupMessage[]): void {
  writeLocalJson(`${GROUP_MSGS_CACHE_PREFIX}${groupId}`, msgs.slice(-120));
}

function readCachedMessagesForGroup(groupId: string): GroupMessage[] {
  const list = readLocalJson<GroupMessage[]>(`${GROUP_MSGS_CACHE_PREFIX}${groupId}`, []);
  return Array.isArray(list) ? list : [];
}

async function uploadImmutableJson(path: string, data: unknown): Promise<boolean> {
  try {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
      contentType: 'application/json',
      upsert: false,
      cacheControl: '0',
    });
    return !error;
  } catch {
    return false;
  }
}

async function fetchJsonFromPublicPath<T>(path: string): Promise<T | null> {
  try {
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    const url = data?.publicUrl;
    if (!url) return null;
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function ensureGroupChannel(): Promise<RealtimeChannel | null> {
  if (sharedChannel && sharedReady) return Promise.resolve(sharedChannel);
  if (sharedSubPromise) return sharedSubPromise;

  const ch = supabase.channel(GROUP_CHANNEL_NAME, {
    config: { broadcast: { self: false } },
  });

  ch.on('broadcast', { event: 'group_event' }, ({ payload }) => {
    const ev = payload as GroupEventRecord | undefined;
    if (!ev?.groupId || !ev?.id || !ev?.type) return;
    getEventMap(ev.groupId).set(ev.id, ev);
    if (Array.isArray(ev.members)) {
      ev.members.forEach((m) => recordKnownGroupId(m.uid, ev.groupId));
    }
    if (ev.targetUid) recordKnownGroupId(ev.targetUid, ev.groupId);
    emitGroupSync(ev.groupId);
  });

  ch.on('broadcast', { event: 'group_msg' }, ({ payload }) => {
    const msg = payload as GroupMessage | undefined;
    if (!msg?.groupId || !msg?.id) return;
    getMsgMap(msg.groupId).set(msg.id, msg);
    emitGroupSync(msg.groupId);
  });

  ch.on('broadcast', { event: 'group_reaction' }, ({ payload }) => {
    const r = payload as GroupReactionEvent | undefined;
    if (!r?.groupId || !r?.messageId || !r?.uid) return;
    const arr = memoryReactionsByGroup.get(r.groupId) || [];
    if (!arr.some((x) => x.id === r.id)) {
      arr.push(r);
      memoryReactionsByGroup.set(r.groupId, arr);
    }
    emitGroupSync(r.groupId);
  });

  ch.on('broadcast', { event: 'group_delete' }, ({ payload }) => {
    const d = payload as GroupDeleteEvent | undefined;
    if (!d?.groupId || !d?.messageId || !d?.uid) return;
    const arr = memoryDeletesByGroup.get(d.groupId) || [];
    if (!arr.some((x) => x.id === d.id)) {
      arr.push(d);
      memoryDeletesByGroup.set(d.groupId, arr);
    }
    emitGroupSync(d.groupId);
  });

  sharedChannel = ch;
  sharedSubPromise = new Promise<RealtimeChannel>((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        sharedReady = true;
        resolve(ch);
      }
    };
    ch.subscribe((status) => {
      if (
        status === 'SUBSCRIBED' ||
        status === 'CLOSED' ||
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT'
      ) {
        finish();
      }
    });
    window.setTimeout(finish, 2500);
  });

  return sharedSubPromise;
}

if (groupBc) {
  groupBc.onmessage = (event) => {
    const data = event.data as { type?: string; payload?: unknown } | null;
    if (!data?.type || !data.payload) return;
    if (data.type === 'group_event') {
      const ev = data.payload as GroupEventRecord;
      if (ev?.groupId && ev?.id) {
        getEventMap(ev.groupId).set(ev.id, ev);
        emitGroupSync(ev.groupId);
      }
    } else if (data.type === 'group_msg') {
      const msg = data.payload as GroupMessage;
      if (msg?.groupId && msg?.id) {
        getMsgMap(msg.groupId).set(msg.id, msg);
        emitGroupSync(msg.groupId);
      }
    } else if (data.type === 'group_reaction') {
      const r = data.payload as GroupReactionEvent;
      if (r?.groupId && r?.id) {
        const arr = memoryReactionsByGroup.get(r.groupId) || [];
        if (!arr.some((x) => x.id === r.id)) {
          arr.push(r);
          memoryReactionsByGroup.set(r.groupId, arr);
        }
        emitGroupSync(r.groupId);
      }
    } else if (data.type === 'group_delete') {
      const d = data.payload as GroupDeleteEvent;
      if (d?.groupId && d?.id) {
        const arr = memoryDeletesByGroup.get(d.groupId) || [];
        if (!arr.some((x) => x.id === d.id)) {
          arr.push(d);
          memoryDeletesByGroup.set(d.groupId, arr);
        }
        emitGroupSync(d.groupId);
      }
    }
  };
}

async function broadcastGroupPacket(
  event: 'group_event' | 'group_msg' | 'group_reaction' | 'group_delete',
  payload: unknown
): Promise<void> {
  try {
    groupBc?.postMessage({ type: event, payload });
  } catch {
    // Ignore BroadcastChannel errors
  }
  try {
    const ch = await ensureGroupChannel();
    if (ch) {
      await ch.send({ type: 'broadcast', event, payload });
    }
  } catch {
    // Non-fatal broadcast error
  }
}

export function isGroupOwner(group: GroupRecord, uid: string): boolean {
  return group.ownerUid === uid;
}

export function isGroupAdmin(group: GroupRecord, uid: string): boolean {
  return group.ownerUid === uid || group.adminUids.includes(uid);
}

export function canUserSendInGroup(group: GroupRecord, uid: string): boolean {
  if (!group.members.some((m) => m.uid === uid)) return false;
  if (group.sendPermission === 'admins') {
    return isGroupAdmin(group, uid);
  }
  return true;
}

/**
 * Replays the append-only group event log with strict WhatsApp-style role enforcement.
 */
function replayGroupEvents(groupId: string, events: GroupEventRecord[]): {
  group: GroupRecord | null;
  systemMessages: GroupMessage[];
} {
  const sorted = [...events].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const createEv = sorted.find((e) => e.type === 'create');
  if (!createEv) {
    return { group: null, systemMessages: [] };
  }

  let name = (createEv.name || 'New Group').trim().slice(0, 48);
  let bio = (createEv.bio || '').trim().slice(0, 160);
  let avatarUrl = (createEv.avatarUrl || '').trim();
  const avatarColor = createEv.avatarColor || GROUP_AVATAR_COLORS[0];
  let ownerUid = createEv.actorUid;
  const adminSet = new Set<string>([ownerUid]);
  const memberMap = new Map<string, GroupMember>();
  let sendPermission: GroupSendPermission =
    createEv.sendPermission === 'admins' ? 'admins' : 'everyone';
  let updatedAt = createEv.createdAt;
  const systemMessages: GroupMessage[] = [];

  const pushSystem = (ev: GroupEventRecord, text: string) => {
    systemMessages.push({
      id: `sys_${ev.id}`,
      groupId,
      senderUid: ev.actorUid,
      senderHandle: ev.actorHandle,
      senderDisplayName: ev.actorName,
      senderAvatarColor: avatarColor,
      kind: 'system',
      text,
      articleTitle: '',
      articleLang: '',
      articleDescription: '',
      articleExtract: '',
      articleThumbnail: '',
      createdAt: ev.createdAt,
    });
  };

  for (const m of createEv.members || []) {
    if (!m.uid) continue;
    memberMap.set(m.uid, {
      uid: m.uid,
      handle: m.handle,
      displayName: m.displayName || m.handle,
      avatarColor: m.avatarColor || '#27272A',
      avatarUrl: m.avatarUrl || '',
      role: m.uid === ownerUid ? 'owner' : 'member',
      joinedAt: createEv.createdAt,
    });
  }
  if (!memberMap.has(ownerUid)) {
    memberMap.set(ownerUid, {
      uid: ownerUid,
      handle: createEv.actorHandle,
      displayName: createEv.actorName,
      avatarColor,
      role: 'owner',
      joinedAt: createEv.createdAt,
    });
  }
  pushSystem(createEv, `${createEv.actorName} created group "${name}"`);

  const syncRoles = () => {
    for (const [uid, member] of memberMap) {
      let role: GroupMemberRole = 'member';
      if (uid === ownerUid) {
        role = 'owner';
        adminSet.add(uid);
      } else if (adminSet.has(uid)) {
        role = 'admin';
      }
      member.role = role;
    }
  };

  for (const ev of sorted) {
    if (ev.id === createEv.id) continue;
    const isOwner = ev.actorUid === ownerUid;
    const isAdmin = isOwner || adminSet.has(ev.actorUid);

    if (ev.type === 'update_info') {
      if (!isAdmin) continue;
      const changes: string[] = [];
      if (typeof ev.name === 'string' && ev.name.trim() && ev.name.trim() !== name) {
        name = ev.name.trim().slice(0, 48);
        changes.push(`name to "${name}"`);
      }
      if (typeof ev.bio === 'string' && ev.bio.trim() !== bio) {
        bio = ev.bio.trim().slice(0, 160);
        changes.push('description');
      }
      if (typeof ev.avatarUrl === 'string' && ev.avatarUrl !== avatarUrl) {
        avatarUrl = ev.avatarUrl.trim();
        changes.push('photo');
      }
      if (changes.length > 0) {
        updatedAt = Math.max(updatedAt, ev.createdAt);
        pushSystem(ev, `${ev.actorName} updated group ${changes.join(' & ')}`);
      }
    } else if (ev.type === 'set_permission') {
      if (!isAdmin) continue;
      const nextPerm: GroupSendPermission = ev.sendPermission === 'admins' ? 'admins' : 'everyone';
      if (nextPerm !== sendPermission) {
        sendPermission = nextPerm;
        updatedAt = Math.max(updatedAt, ev.createdAt);
        pushSystem(
          ev,
          nextPerm === 'admins'
            ? `${ev.actorName} changed settings: only admins can send messages`
            : `${ev.actorName} changed settings: everyone can send messages`
        );
      }
    } else if (ev.type === 'add_members') {
      if (!isAdmin || !Array.isArray(ev.members)) continue;
      const addedNames: string[] = [];
      for (const m of ev.members) {
        if (!m.uid || memberMap.has(m.uid)) continue;
        memberMap.set(m.uid, {
          uid: m.uid,
          handle: m.handle,
          displayName: m.displayName || m.handle,
          avatarColor: m.avatarColor || '#27272A',
          avatarUrl: m.avatarUrl || '',
          role: 'member',
          joinedAt: ev.createdAt,
        });
        addedNames.push(m.displayName || m.handle);
      }
      if (addedNames.length > 0) {
        updatedAt = Math.max(updatedAt, ev.createdAt);
        pushSystem(ev, `${ev.actorName} added ${addedNames.join(', ')}`);
      }
    } else if (ev.type === 'remove_member') {
      const targetUid = ev.targetUid || '';
      if (!targetUid || !memberMap.has(targetUid) || targetUid === ownerUid) continue;
      const targetIsAdmin = adminSet.has(targetUid);
      // Only Owner can remove an Admin; Owner or Admin can remove a regular Member
      if (!isOwner && (!isAdmin || targetIsAdmin)) continue;
      const removed = memberMap.get(targetUid);
      memberMap.delete(targetUid);
      adminSet.delete(targetUid);
      updatedAt = Math.max(updatedAt, ev.createdAt);
      pushSystem(ev, `${ev.actorName} removed ${ev.targetName || removed?.displayName || 'a member'}`);
    } else if (ev.type === 'make_admin') {
      // Strictly OWNER-only action
      if (!isOwner) continue;
      const targetUid = ev.targetUid || '';
      if (!targetUid || !memberMap.has(targetUid) || targetUid === ownerUid) continue;
      if (!adminSet.has(targetUid)) {
        adminSet.add(targetUid);
        syncRoles();
        updatedAt = Math.max(updatedAt, ev.createdAt);
        const target = memberMap.get(targetUid);
        pushSystem(
          ev,
          `${ev.actorName} made ${ev.targetName || target?.displayName || 'member'} an admin`
        );
      }
    } else if (ev.type === 'remove_admin') {
      // Strictly OWNER-only action
      if (!isOwner) continue;
      const targetUid = ev.targetUid || '';
      if (!targetUid || targetUid === ownerUid || !adminSet.has(targetUid)) continue;
      adminSet.delete(targetUid);
      syncRoles();
      updatedAt = Math.max(updatedAt, ev.createdAt);
      const target = memberMap.get(targetUid);
      pushSystem(
        ev,
        `${ev.actorName} removed ${ev.targetName || target?.displayName || 'member'} as admin`
      );
    } else if (ev.type === 'leave') {
      if (!memberMap.has(ev.actorUid)) continue;
      memberMap.delete(ev.actorUid);
      adminSet.delete(ev.actorUid);
      updatedAt = Math.max(updatedAt, ev.createdAt);
      pushSystem(ev, `${ev.actorName} left`);
      // Transfer ownership if owner left
      if (ev.actorUid === ownerUid && memberMap.size > 0) {
        const nextAdmin = Array.from(memberMap.values()).find((m) => adminSet.has(m.uid));
        const nextOwner = nextAdmin || Array.from(memberMap.values())[0];
        ownerUid = nextOwner.uid;
        adminSet.add(ownerUid);
        pushSystem(ev, `${nextOwner.displayName} is now the group owner`);
      }
      syncRoles();
    }
  }

  syncRoles();
  const members = Array.from(memberMap.values()).sort((a, b) => {
    const rank = { owner: 0, admin: 1, member: 2 };
    if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
    return a.joinedAt - b.joinedAt;
  });

  const group: GroupRecord = {
    groupId,
    name,
    bio,
    avatarUrl,
    avatarColor,
    ownerUid,
    adminUids: Array.from(adminSet),
    members,
    sendPermission,
    lastMessageText: systemMessages[systemMessages.length - 1]?.text || 'Group created',
    lastMessageSenderName: '',
    lastMessageAt: updatedAt,
    lastSenderUid: createEv.actorUid,
    unreadCount: 0,
    createdAt: createEv.createdAt,
    updatedAt,
  };

  return { group, systemMessages };
}

async function fetchGroupEventsFromCloud(groupId: string): Promise<GroupEventRecord[]> {
  const folder = `${GROUPS_ROOT}/${groupId}/events`;
  const map = getEventMap(groupId);
  try {
    const { data: files, error } = await supabase.storage.from(BUCKET).list(folder, {
      limit: 200,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (!error && Array.isArray(files) && files.length > 0) {
      const missing = files.filter((f) => {
        const base = f.name.replace(/\.json$/, '');
        return f.name.endsWith('.json') && !map.has(base);
      });
      await Promise.all(
        missing.map(async (f) => {
          const ev = await fetchJsonFromPublicPath<GroupEventRecord>(`${folder}/${f.name}`);
          if (ev?.id && ev?.groupId === groupId && ev?.type) {
            map.set(ev.id, ev);
          }
        })
      );
    }
  } catch {
    // Keep cached events on transient error
  }
  return Array.from(map.values());
}

async function fetchGroupMessagesFromCloud(groupId: string): Promise<GroupMessage[]> {
  const folder = `${GROUPS_ROOT}/${groupId}/msgs`;
  const map = getMsgMap(groupId);
  try {
    const { data: files, error } = await supabase.storage.from(BUCKET).list(folder, {
      limit: 200,
      sortBy: { column: 'name', order: 'desc' },
    });
    if (!error && Array.isArray(files) && files.length > 0) {
      const missing = files
        .slice(0, 120)
        .filter((f) => f.name.endsWith('.json') && !Array.from(map.values()).some((m) => `${padTs(m.createdAt)}_${m.id}.json` === f.name));
      await Promise.all(
        missing.map(async (f) => {
          const msg = await fetchJsonFromPublicPath<GroupMessage>(`${folder}/${f.name}`);
          if (msg?.id && msg?.groupId === groupId) {
            map.set(msg.id, msg);
          }
        })
      );
    }
  } catch {
    // Keep cached messages on transient error
  }
  return Array.from(map.values());
}

async function fetchGroupReactionsFromCloud(groupId: string): Promise<GroupReactionEvent[]> {
  const folder = `${GROUPS_ROOT}/${groupId}/reactions`;
  const existing = memoryReactionsByGroup.get(groupId) || [];
  const byId = new Map(existing.map((r) => [r.id, r]));
  try {
    const { data: files, error } = await supabase.storage.from(BUCKET).list(folder, {
      limit: 200,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (!error && Array.isArray(files)) {
      await Promise.all(
        files
          .filter((f) => f.name.endsWith('.json'))
          .map(async (f) => {
            const key = f.name.replace(/\.json$/, '');
            if (byId.has(key)) return;
            const r = await fetchJsonFromPublicPath<GroupReactionEvent>(`${folder}/${f.name}`);
            if (r?.id && r?.messageId && r?.uid) {
              byId.set(r.id, r);
            }
          })
      );
    }
  } catch {
    // Ignore transient errors
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  memoryReactionsByGroup.set(groupId, merged);
  return merged;
}

async function fetchGroupDeletesFromCloud(groupId: string): Promise<GroupDeleteEvent[]> {
  const folder = `${GROUPS_ROOT}/${groupId}/deletes`;
  const existing = memoryDeletesByGroup.get(groupId) || [];
  const byId = new Map(existing.map((d) => [d.id, d]));
  try {
    const { data: files, error } = await supabase.storage.from(BUCKET).list(folder, {
      limit: 200,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (!error && Array.isArray(files)) {
      await Promise.all(
        files
          .filter((f) => f.name.endsWith('.json'))
          .map(async (f) => {
            const key = f.name.replace(/\.json$/, '');
            if (byId.has(key)) return;
            const d = await fetchJsonFromPublicPath<GroupDeleteEvent>(`${folder}/${f.name}`);
            if (d?.id && d?.messageId && d?.uid) {
              byId.set(d.id, d);
            }
          })
      );
    }
  } catch {
    // Ignore transient errors
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  memoryDeletesByGroup.set(groupId, merged);
  return merged;
}

async function notifyMemberGroupInbox(memberUids: string[], groupId: string): Promise<void> {
  const unique = Array.from(new Set(memberUids.filter(Boolean)));
  await Promise.allSettled(
    unique.map(async (uid) => {
      recordKnownGroupId(uid, groupId);
      const path = `${GROUP_INBOX_ROOT}/${uid}/${groupId}_${padTs(Date.now())}_${randId()}.json`;
      await uploadImmutableJson(path, { groupId, addedAt: Date.now() });
    })
  );
}

async function discoverGroupIdsForUser(myUid: string): Promise<string[]> {
  const set = new Set<string>(knownGroupIdsByUid.get(myUid) || []);
  for (const cached of readCachedGroupsForUid(myUid)) {
    set.add(cached.groupId);
  }
  try {
    const { data: files, error } = await supabase.storage
      .from(BUCKET)
      .list(`${GROUP_INBOX_ROOT}/${myUid}`, {
        limit: 200,
        sortBy: { column: 'name', order: 'desc' },
      });
    if (!error && Array.isArray(files)) {
      for (const f of files) {
        if (!f.name.endsWith('.json')) continue;
        // Filename format: <groupId>_<paddedTs>_<rand>.json
        const match = f.name.match(/^(grp_[a-z0-9_]+?)_\d{14}_/);
        if (match?.[1]) {
          set.add(match[1]);
          recordKnownGroupId(myUid, match[1]);
        }
      }
    }
  } catch {
    // Fallback to cached IDs
  }
  return Array.from(set);
}

function buildGroupSummaryWithMessages(
  groupId: string,
  myUid: string,
  events: GroupEventRecord[],
  rawMsgs: GroupMessage[]
): GroupRecord | null {
  const { group, systemMessages } = replayGroupEvents(groupId, events);
  if (!group) return null;
  if (!group.members.some((m) => m.uid === myUid)) return null;

  // Enforce messaging permissions when computing displayed last message
  const validMsgs = rawMsgs.filter((m) => {
    if (m.kind === 'system') return true;
    return true;
  });

  const combined = [...systemMessages, ...validMsgs].sort((a, b) => a.createdAt - b.createdAt);
  const last = combined[combined.length - 1];
  const lastReadAt = getGroupLastReadAt(myUid, groupId);
  const unreadCount = validMsgs.filter(
    (m) => m.senderUid !== myUid && m.createdAt > lastReadAt
  ).length;

  return {
    ...group,
    lastMessageText: last
      ? last.kind === 'system'
        ? last.text
        : formatMessagePreviewText(last.text, last.articleTitle || undefined)
      : group.lastMessageText,
    lastMessageSenderName: last && last.kind !== 'system' ? last.senderDisplayName : '',
    lastMessageAt: last ? last.createdAt : group.lastMessageAt,
    lastSenderUid: last ? last.senderUid : group.lastSenderUid,
    unreadCount,
  };
}

export function subscribeMyGroups(
  myUid: string,
  onData: (groups: GroupRecord[]) => void
): () => void {
  let active = true;
  refCount += 1;
  void ensureGroupChannel();

  // Emit cached groups instantly
  const cached = readCachedGroupsForUid(myUid);
  if (cached.length > 0) {
    onData(cached);
  }

  const refresh = async () => {
    if (!active || !myUid) return;
    const ids = await discoverGroupIdsForUser(myUid);
    if (!active) return;

    const results = await Promise.all(
      ids.map(async (groupId) => {
        const [events, msgs] = await Promise.all([
          fetchGroupEventsFromCloud(groupId),
          fetchGroupMessagesFromCloud(groupId),
        ]);
        return buildGroupSummaryWithMessages(groupId, myUid, events, msgs);
      })
    );

    if (!active) return;
    const groups = results
      .filter((g): g is GroupRecord => g !== null)
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);

    cacheGroupsForUid(myUid, groups);
    onData(groups);
  };

  void refresh();
  const interval = window.setInterval(() => void refresh(), 8000);
  const onSync = () => void refresh();
  window.addEventListener('folio-group-sync', onSync);

  return () => {
    active = false;
    window.clearInterval(interval);
    window.removeEventListener('folio-group-sync', onSync);
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && sharedChannel) {
      void supabase.removeChannel(sharedChannel);
      sharedChannel = null;
      sharedSubPromise = null;
      sharedReady = false;
    }
  };
}

export function subscribeGroupDetail(
  groupId: string,
  myUid: string,
  onData: (payload: {
    group: GroupRecord | null;
    messages: GroupMessage[];
    reactions: Record<string, Record<string, string>>;
    deletedIds: Set<string>;
  }) => void
): () => void {
  let active = true;
  refCount += 1;
  void ensureGroupChannel();

  // Seed cached messages immediately
  const cachedMsgs = readCachedMessagesForGroup(groupId);
  if (cachedMsgs.length > 0) {
    for (const m of cachedMsgs) {
      if (m.kind !== 'system') getMsgMap(groupId).set(m.id, m);
    }
  }

  const refresh = async () => {
    if (!active || !groupId) return;
    const [events, rawMsgs, reactionEvents, deleteEvents] = await Promise.all([
      fetchGroupEventsFromCloud(groupId),
      fetchGroupMessagesFromCloud(groupId),
      fetchGroupReactionsFromCloud(groupId),
      fetchGroupDeletesFromCloud(groupId),
    ]);
    if (!active) return;

    const { group, systemMessages } = replayGroupEvents(groupId, events);
    const messages = [...systemMessages, ...rawMsgs].sort((a, b) => a.createdAt - b.createdAt);
    cacheMessagesForGroup(groupId, messages);

    const reactions: Record<string, Record<string, string>> = {};
    for (const r of reactionEvents) {
      if (!reactions[r.messageId]) reactions[r.messageId] = {};
      if (r.emoji) {
        reactions[r.messageId][r.uid] = r.emoji;
      } else {
        delete reactions[r.messageId][r.uid];
      }
    }

    const deletedIds = new Set<string>();
    for (const d of deleteEvents) {
      if (d.scope === 'everyone' || d.uid === myUid) {
        deletedIds.add(d.messageId);
      }
    }

    onData({ group, messages, reactions, deletedIds });
  };

  void refresh();
  const interval = window.setInterval(() => void refresh(), 5000);
  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ groupId?: string }>).detail;
    if (!detail?.groupId || detail.groupId === groupId) {
      void refresh();
    }
  };
  window.addEventListener('folio-group-sync', onSync);

  return () => {
    active = false;
    window.clearInterval(interval);
    window.removeEventListener('folio-group-sync', onSync);
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && sharedChannel) {
      void supabase.removeChannel(sharedChannel);
      sharedChannel = null;
      sharedSubPromise = null;
      sharedReady = false;
    }
  };
}

export async function uploadGroupAvatar(
  myUid: string,
  groupId: string,
  file: File
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 384;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        const natW = img.naturalWidth || size;
        const natH = img.naturalHeight || size;
        const side = Math.min(natW, natH);
        const sx = (natW - side) / 2;
        const sy = (natH - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        URL.revokeObjectURL(objectUrl);
        canvas.toBlob(
          (out) => (out ? resolve(out) : reject(new Error('Could not process image.'))),
          'image/jpeg',
          0.84
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Image processing failed.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not load selected image.'));
    };
    img.src = objectUrl;
  });

  const path = `avatars/${myUid}/group_${groupId}_${Date.now()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: true,
    cacheControl: '3600',
  });
  if (error) {
    throw new Error('Could not upload group photo.');
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return `${data.publicUrl}?t=${Date.now()}`;
}

async function emitGroupEvent(event: GroupEventRecord): Promise<void> {
  getEventMap(event.groupId).set(event.id, event);
  emitGroupSync(event.groupId);
  const path = `${GROUPS_ROOT}/${event.groupId}/events/${padTs(event.createdAt)}_${event.id}.json`;
  await Promise.allSettled([
    uploadImmutableJson(path, event),
    broadcastGroupPacket('group_event', event),
  ]);
}

export async function createGroup(params: {
  me: UserProfile;
  name: string;
  bio: string;
  avatarFile?: File | null;
  avatarColor?: string;
  sendPermission: GroupSendPermission;
  members: HandleProfile[];
}): Promise<GroupRecord> {
  const cleanName = params.name.trim().slice(0, 48);
  if (!cleanName) throw new Error('Group name is required.');
  const cleanBio = params.bio.trim().slice(0, 160);
  const now = Date.now();
  const groupId = `grp_${now.toString(36)}_${randId()}`;
  const avatarColor =
    params.avatarColor ||
    GROUP_AVATAR_COLORS[Math.floor(Math.random() * GROUP_AVATAR_COLORS.length)];

  let avatarUrl = '';
  if (params.avatarFile) {
    avatarUrl = await uploadGroupAvatar(params.me.uid, groupId, params.avatarFile);
  }

  const allMembers = [
    {
      uid: params.me.uid,
      handle: params.me.handle,
      displayName: params.me.displayName,
      avatarColor: params.me.avatarColor,
      avatarUrl: params.me.avatarUrl || '',
    },
    ...params.members
      .filter((m) => m.uid !== params.me.uid)
      .map((m) => ({
        uid: m.uid,
        handle: m.handle,
        displayName: m.displayName,
        avatarColor: m.avatarColor,
        avatarUrl: m.avatarUrl || '',
      })),
  ];

  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId,
    type: 'create',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: now,
    name: cleanName,
    bio: cleanBio,
    avatarUrl,
    avatarColor,
    sendPermission: params.sendPermission,
    members: allMembers,
  };

  await emitGroupEvent(ev);
  await notifyMemberGroupInbox(
    allMembers.map((m) => m.uid),
    groupId
  );

  const { group } = replayGroupEvents(groupId, [ev]);
  if (!group) throw new Error('Could not create group.');
  markGroupRead(params.me.uid, groupId, now);
  return group;
}

export async function updateGroupInfo(params: {
  me: UserProfile;
  group: GroupRecord;
  name?: string;
  bio?: string;
  avatarFile?: File | null;
}): Promise<void> {
  if (!isGroupAdmin(params.group, params.me.uid)) {
    throw new Error('Only group admins can edit group info.');
  }
  let avatarUrl = params.group.avatarUrl;
  if (params.avatarFile) {
    avatarUrl = await uploadGroupAvatar(params.me.uid, params.group.groupId, params.avatarFile);
  }
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'update_info',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    name: typeof params.name === 'string' ? params.name.trim().slice(0, 48) : params.group.name,
    bio: typeof params.bio === 'string' ? params.bio.trim().slice(0, 160) : params.group.bio,
    avatarUrl,
  };
  await emitGroupEvent(ev);
}

export async function setGroupSendPermission(params: {
  me: UserProfile;
  group: GroupRecord;
  sendPermission: GroupSendPermission;
}): Promise<void> {
  if (!isGroupAdmin(params.group, params.me.uid)) {
    throw new Error('Only admins or the group owner can change message settings.');
  }
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'set_permission',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    sendPermission: params.sendPermission,
  };
  await emitGroupEvent(ev);
}

export async function addGroupMembers(params: {
  me: UserProfile;
  group: GroupRecord;
  newMembers: HandleProfile[];
}): Promise<void> {
  if (!isGroupAdmin(params.group, params.me.uid)) {
    throw new Error('Only admins or the group owner can add members.');
  }
  const existing = new Set(params.group.members.map((m) => m.uid));
  const filtered = params.newMembers.filter((m) => m.uid && !existing.has(m.uid));
  if (filtered.length === 0) return;

  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'add_members',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    members: filtered.map((m) => ({
      uid: m.uid,
      handle: m.handle,
      displayName: m.displayName,
      avatarColor: m.avatarColor,
      avatarUrl: m.avatarUrl || '',
    })),
  };
  await emitGroupEvent(ev);
  await notifyMemberGroupInbox(
    filtered.map((m) => m.uid),
    params.group.groupId
  );
}

export async function removeGroupMember(params: {
  me: UserProfile;
  group: GroupRecord;
  target: GroupMember;
}): Promise<void> {
  const isOwner = isGroupOwner(params.group, params.me.uid);
  const isAdmin = isGroupAdmin(params.group, params.me.uid);
  if (params.target.uid === params.group.ownerUid) {
    throw new Error('The group owner cannot be removed.');
  }
  if (!isOwner && (!isAdmin || params.target.role === 'admin')) {
    throw new Error('Only the owner can remove admins.');
  }
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'remove_member',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    targetUid: params.target.uid,
    targetName: params.target.displayName,
  };
  await emitGroupEvent(ev);
}

export async function makeGroupAdmin(params: {
  me: UserProfile;
  group: GroupRecord;
  target: GroupMember;
}): Promise<void> {
  if (!isGroupOwner(params.group, params.me.uid)) {
    throw new Error('Only the group owner can make someone an admin.');
  }
  if (params.target.uid === params.group.ownerUid) return;
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'make_admin',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    targetUid: params.target.uid,
    targetName: params.target.displayName,
  };
  await emitGroupEvent(ev);
}

export async function removeGroupAdmin(params: {
  me: UserProfile;
  group: GroupRecord;
  target: GroupMember;
}): Promise<void> {
  if (!isGroupOwner(params.group, params.me.uid)) {
    throw new Error('Only the group owner can remove an admin.');
  }
  if (params.target.uid === params.group.ownerUid) return;
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'remove_admin',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
    targetUid: params.target.uid,
    targetName: params.target.displayName,
  };
  await emitGroupEvent(ev);
}

export async function leaveGroup(params: {
  me: UserProfile;
  group: GroupRecord;
}): Promise<void> {
  const ev: GroupEventRecord = {
    id: `${params.me.uid}_${randId()}`,
    groupId: params.group.groupId,
    type: 'leave',
    actorUid: params.me.uid,
    actorName: params.me.displayName,
    actorHandle: params.me.handle,
    createdAt: Date.now(),
  };
  await emitGroupEvent(ev);
}

export async function sendGroupMessage(params: {
  me: UserProfile;
  group: GroupRecord;
  text: string;
  article?: SharedArticlePayload;
}): Promise<GroupMessage> {
  if (!canUserSendInGroup(params.group, params.me.uid)) {
    throw new Error('Only admins can send messages in this group.');
  }
  const cleanText = params.text.trim().slice(0, 2000);
  const kind: 'text' | 'article' = params.article ? 'article' : 'text';
  if (kind === 'text' && !cleanText) {
    throw new Error('Message cannot be empty.');
  }
  const now = Date.now();
  const msg: GroupMessage = {
    id: `gm_${now.toString(36)}_${randId()}`,
    groupId: params.group.groupId,
    senderUid: params.me.uid,
    senderHandle: params.me.handle,
    senderDisplayName: params.me.displayName,
    senderAvatarColor: params.me.avatarColor,
    senderAvatarUrl: params.me.avatarUrl || '',
    kind,
    text: cleanText,
    articleTitle: params.article?.title || '',
    articleLang: params.article?.language || '',
    articleDescription: params.article?.description || '',
    articleExtract: params.article?.extract || '',
    articleThumbnail: params.article?.thumbnail || '',
    createdAt: now,
  };

  getMsgMap(params.group.groupId).set(msg.id, msg);
  markGroupRead(params.me.uid, params.group.groupId, now);
  emitGroupSync(params.group.groupId);

  const path = `${GROUPS_ROOT}/${params.group.groupId}/msgs/${padTs(now)}_${msg.id}.json`;
  await Promise.allSettled([
    uploadImmutableJson(path, msg),
    broadcastGroupPacket('group_msg', msg),
  ]);
  return msg;
}

export async function toggleGroupMessageReaction(params: {
  groupId: string;
  messageId: string;
  uid: string;
  emoji: string;
  currentMyEmoji?: string;
}): Promise<void> {
  const nextEmoji = params.currentMyEmoji === params.emoji ? '' : params.emoji;
  const now = Date.now();
  const r: GroupReactionEvent = {
    id: `${padTs(now)}_${params.uid}_${randId()}`,
    groupId: params.groupId,
    messageId: params.messageId,
    uid: params.uid,
    emoji: nextEmoji,
    createdAt: now,
  };
  const arr = memoryReactionsByGroup.get(params.groupId) || [];
  arr.push(r);
  memoryReactionsByGroup.set(params.groupId, arr);
  emitGroupSync(params.groupId);

  const path = `${GROUPS_ROOT}/${params.groupId}/reactions/${r.id}.json`;
  await Promise.allSettled([
    uploadImmutableJson(path, r),
    broadcastGroupPacket('group_reaction', r),
  ]);
}

export async function deleteGroupMessage(params: {
  groupId: string;
  messageId: string;
  uid: string;
  scope: 'me' | 'everyone';
}): Promise<void> {
  const now = Date.now();
  const d: GroupDeleteEvent = {
    id: `${padTs(now)}_${params.uid}_${randId()}`,
    groupId: params.groupId,
    messageId: params.messageId,
    uid: params.uid,
    scope: params.scope,
    createdAt: now,
  };
  const arr = memoryDeletesByGroup.get(params.groupId) || [];
  arr.push(d);
  memoryDeletesByGroup.set(params.groupId, arr);
  emitGroupSync(params.groupId);

  const path = `${GROUPS_ROOT}/${params.groupId}/deletes/${d.id}.json`;
  await Promise.allSettled([
    uploadImmutableJson(path, d),
    broadcastGroupPacket('group_delete', d),
  ]);
}

const GROUP_CLEARED_PREFIX = 'folio_group_cleared_v1_';

export function getGroupClearedAt(myUid: string, groupId: string): number {
  if (!myUid || !groupId) return 0;
  try {
    const raw = localStorage.getItem(`${GROUP_CLEARED_PREFIX}${myUid}_${groupId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function syncGroupClearedAt(myUid: string, groupId: string): Promise<number> {
  const localTs = getGroupClearedAt(myUid, groupId);
  if (!myUid || !groupId) return localTs;
  try {
    const path = `${GROUPS_ROOT}/${groupId}/cleared/${myUid}.json`;
    const { data, error } = await supabase.storage.from('chat-media').download(path);
    if (error || !data) return localTs;
    const json = JSON.parse(await data.text()) as { clearedAt?: number };
    const remoteTs = Number(json?.clearedAt || 0);
    if (Number.isFinite(remoteTs) && remoteTs > localTs) {
      try {
        localStorage.setItem(`${GROUP_CLEARED_PREFIX}${myUid}_${groupId}`, String(remoteTs));
      } catch {
        // Ignore storage quota errors
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('folio-group-cleared-sync', { detail: { groupId, clearedAt: remoteTs } })
        );
      }
      emitGroupSync(groupId);
      return remoteTs;
    }
  } catch {
    // Keep local cleared timestamp
  }
  return localTs;
}

export async function clearGroupChatForMe(params: {
  groupId: string;
  myUid: string;
}): Promise<number> {
  const { groupId, myUid } = params;
  const now = Date.now();
  try {
    localStorage.setItem(`${GROUP_CLEARED_PREFIX}${myUid}_${groupId}`, String(now));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('folio-group-cleared-sync', { detail: { groupId, clearedAt: now } })
    );
  }
  emitGroupSync(groupId);

  try {
    const path = `${GROUPS_ROOT}/${groupId}/cleared/${myUid}.json`;
    const blob = new Blob([JSON.stringify({ clearedAt: now, uid: myUid })], {
      type: 'application/json',
    });
    await supabase.storage.from('chat-media').upload(path, blob, {
      contentType: 'application/json',
      upsert: true,
    });
  } catch {
    // Local cache already cleared
  }
  return now;
}
