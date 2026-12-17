import {
  FOLIO_SUPABASE_SCHEMA_SQL,
  isMissingSchemaError,
  supabase,
} from '../lib/supabase';
import type { SavedArticleItem } from '../types/wiki';
import type {
  ChatMessage,
  ChatThread,
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { formatMessagePreviewText } from './media';

export const HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;

export const AVATAR_COLORS = [
  '#111111',
  '#27272A',
  '#1E293B',
  '#312E81',
  '#064E3B',
  '#7C2D12',
  '#4C1D95',
  '#3F3F46',
];

export type Unsubscribe = () => void;

export { FOLIO_SUPABASE_SCHEMA_SQL, isMissingSchemaError };

export class MissingSchemaError extends Error {
  constructor() {
    super('FOLIO_MISSING_SCHEMA');
    this.name = 'MissingSchemaError';
  }
}

function throwIfMissingSchema(error: unknown): void {
  if (isMissingSchemaError(error)) {
    throw new MissingSchemaError();
  }
}

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidHandleFormat(raw: string): boolean {
  return HANDLE_REGEX.test(normalizeHandle(raw));
}

export function makeChatId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export function makeSavedArticleId(language: string, title: string): string {
  const input = `${language}:${title}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const langClean = language.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'en';
  const hashHex = `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
  return `${langClean}_${slug || 'art'}_${hashHex}`.slice(0, 120);
}

function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? Date.now() : t;
  }
  return Date.now();
}

function emitLocalSync(topic: string, detail?: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(topic, { detail }));
  }
}

function mapProfileRow(row: Record<string, unknown>, email = ''): UserProfile {
  return {
    uid: String(row.uid),
    handle: String(row.handle),
    displayName: String(row.display_name),
    email,
    bio: String(row.bio || ''),
    avatarColor: String(row.avatar_color || AVATAR_COLORS[0]),
    createdAt: toMillis(row.created_at),
    updatedAt: toMillis(row.updated_at),
  };
}

function mapHandleRow(row: Record<string, unknown>): HandleProfile {
  return {
    uid: String(row.uid),
    handle: String(row.handle),
    displayName: String(row.display_name),
    bio: String(row.bio || ''),
    avatarColor: String(row.avatar_color || AVATAR_COLORS[0]),
    createdAt: toMillis(row.created_at),
  };
}

function mapFriendRequestRow(row: Record<string, unknown>): FriendRequestItem {
  const status =
    row.status === 'accepted' || row.status === 'declined' ? row.status : 'pending';
  return {
    requestId: String(row.request_id),
    fromUid: String(row.from_uid),
    toUid: String(row.to_uid),
    fromHandle: String(row.from_handle),
    toHandle: String(row.to_handle),
    fromDisplayName: String(row.from_display_name),
    toDisplayName: String(row.to_display_name),
    fromAvatarColor: String(row.from_avatar_color || AVATAR_COLORS[0]),
    toAvatarColor: String(row.to_avatar_color || AVATAR_COLORS[1]),
    status,
    createdAt: toMillis(row.created_at),
    updatedAt: toMillis(row.updated_at),
  };
}

function mapFollowRow(row: Record<string, unknown>): FollowEdgeItem {
  return {
    followId: String(row.follow_id),
    followerUid: String(row.follower_uid),
    followingUid: String(row.following_uid),
    followerHandle: String(row.follower_handle),
    followingHandle: String(row.following_handle),
    followerDisplayName: String(row.follower_display_name),
    followingDisplayName: String(row.following_display_name),
    followerAvatarColor: String(row.follower_avatar_color || AVATAR_COLORS[0]),
    followingAvatarColor: String(row.following_avatar_color || AVATAR_COLORS[1]),
    createdAt: toMillis(row.created_at),
  };
}

function mapChatThreadRow(row: Record<string, unknown>): ChatThread {
  const uidA = String(row.uid_a);
  const uidB = String(row.uid_b);
  return {
    chatId: String(row.chat_id),
    participantUids: [uidA, uidB],
    uidA,
    uidB,
    handleA: String(row.handle_a),
    handleB: String(row.handle_b),
    displayNameA: String(row.display_name_a),
    displayNameB: String(row.display_name_b),
    avatarColorA: String(row.avatar_color_a || AVATAR_COLORS[0]),
    avatarColorB: String(row.avatar_color_b || AVATAR_COLORS[1]),
    lastMessageText: String(row.last_message_text || ''),
    lastMessageKind: row.last_message_kind === 'article' ? 'article' : 'text',
    lastSenderUid: String(row.last_sender_uid || ''),
    lastMessageAt: toMillis(row.last_message_at),
    unreadByUid: String(row.unread_by_uid || ''),
    unreadCount: Number(row.unread_count || 0),
    createdAt: toMillis(row.created_at),
  };
}

function mapMessageRow(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    senderUid: String(row.sender_uid),
    senderHandle: String(row.sender_handle),
    kind: row.kind === 'article' ? 'article' : 'text',
    text: String(row.text || ''),
    articleTitle: String(row.article_title || ''),
    articleLang: String(row.article_lang || 'en'),
    articleDescription: String(row.article_description || ''),
    articleExtract: String(row.article_extract || ''),
    articleThumbnail: String(row.article_thumbnail || ''),
    createdAt: toMillis(row.created_at),
  };
}

export async function getUserProfile(uid: string, email = ''): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('uid', uid)
    .maybeSingle();

  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapProfileRow(data as Record<string, unknown>, email);
}

export async function getHandleProfile(rawHandle: string): Promise<HandleProfile | null> {
  const handle = normalizeHandle(rawHandle);
  if (!HANDLE_REGEX.test(handle)) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('handle', handle)
    .maybeSingle();

  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  if (!data) return null;
  return mapHandleRow(data as Record<string, unknown>);
}

export async function searchHandlesByPrefix(rawQuery: string): Promise<HandleProfile[]> {
  const clean = normalizeHandle(rawQuery);
  const req = clean
    ? supabase
        .from('profiles')
        .select('*')
        .ilike('handle', `${clean}%`)
        .limit(20)
    : supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(20);

  const { data, error } = await req;
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  return (data || []).map((row) => mapHandleRow(row as Record<string, unknown>));
}

export async function createHandleAccount(params: {
  uid: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarColor: string;
}): Promise<UserProfile> {
  const handle = normalizeHandle(params.handle);
  if (!HANDLE_REGEX.test(handle)) {
    throw new Error(
      'Handle must be 3–24 characters using only lowercase letters, numbers, or underscores.'
    );
  }
  const displayName = params.displayName.trim().slice(0, 60);
  if (!displayName) {
    throw new Error('Display name is required.');
  }
  const bio = params.bio.trim().slice(0, 160);
  const avatarColor = params.avatarColor.slice(0, 24) || AVATAR_COLORS[0];

  const existing = await getHandleProfile(handle);
  if (existing && existing.uid !== params.uid) {
    throw new Error(`@${handle} is already taken. Try another handle.`);
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('profiles')
    .upsert(
      {
        uid: params.uid,
        handle,
        display_name: displayName,
        bio,
        avatar_color: avatarColor,
        updated_at: nowIso,
      },
      { onConflict: 'uid' }
    )
    .select('*')
    .single();

  if (error) {
    throwIfMissingSchema(error);
    if (error.code === '23505') {
      throw new Error(`@${handle} is already taken. Try another handle.`);
    }
    throw new Error(error.message);
  }

  return mapProfileRow(data as Record<string, unknown>, params.email);
}

export async function updateAccountProfile(params: {
  uid: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarColor: string;
}): Promise<void> {
  const displayName = params.displayName.trim().slice(0, 60);
  if (!displayName) throw new Error('Display name is required.');
  const bio = params.bio.trim().slice(0, 160);
  const avatarColor = params.avatarColor.slice(0, 24) || AVATAR_COLORS[0];

  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName,
      bio,
      avatar_color: avatarColor,
      updated_at: new Date().toISOString(),
    })
    .eq('uid', params.uid);

  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
}

// --- Saved Articles ---

export function subscribeSavedArticles(
  uid: string,
  onData: (items: SavedArticleItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('saved_articles')
      .select('*')
      .eq('uid', uid)
      .order('saved_at', { ascending: false })
      .limit(100);

    if (!active) return;
    if (error) {
      if (onError) onError(new Error(error.message));
      return;
    }
    onData(
      (data || []).map((row) => ({
        title: String(row.title || ''),
        language: String(row.language || 'en'),
        description: row.description ? String(row.description) : undefined,
        extract: row.extract ? String(row.extract) : undefined,
        thumbnail: row.thumbnail ? String(row.thumbnail) : undefined,
        savedAt: toMillis(row.saved_at),
      }))
    );
  };

  void load();

  const onSync = () => void load();
  window.addEventListener('folio-saved-sync', onSync);

  const channel = supabase
    .channel(`saved_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'saved_articles', filter: `uid=eq.${uid}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-saved-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export async function saveArticleRemote(uid: string, item: SavedArticleItem): Promise<void> {
  const articleId = makeSavedArticleId(item.language, item.title);
  const { error } = await supabase.from('saved_articles').upsert(
    {
      uid,
      article_id: articleId,
      title: item.title.slice(0, 300),
      language: (item.language || 'en').slice(0, 12),
      description: (item.description || '').slice(0, 400),
      extract: (item.extract || '').slice(0, 600),
      thumbnail: (item.thumbnail || '').slice(0, 500),
      saved_at: new Date().toISOString(),
    },
    { onConflict: 'uid,article_id' }
  );
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-saved-sync');
}

export async function removeSavedArticleRemote(
  uid: string,
  language: string,
  title: string
): Promise<void> {
  const articleId = makeSavedArticleId(language, title);
  const { error } = await supabase
    .from('saved_articles')
    .delete()
    .eq('uid', uid)
    .eq('article_id', articleId);
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-saved-sync');
}

// --- Friend Requests, Followers & Following ---

export function subscribeIncomingFriendRequests(
  uid: string,
  onData: (items: FriendRequestItem[]) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('friend_requests')
      .select('*')
      .eq('to_uid', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(50);
    if (!active || error) return;
    onData((data || []).map((row) => mapFriendRequestRow(row as Record<string, unknown>)));
  };

  void load();
  const onSync = () => void load();
  window.addEventListener('folio-social-sync', onSync);

  const channel = supabase
    .channel(`fr_in_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'friend_requests', filter: `to_uid=eq.${uid}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-social-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export function subscribeOutgoingFriendRequests(
  uid: string,
  onData: (items: FriendRequestItem[]) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('friend_requests')
      .select('*')
      .eq('from_uid', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(50);
    if (!active || error) return;
    onData((data || []).map((row) => mapFriendRequestRow(row as Record<string, unknown>)));
  };

  void load();
  const onSync = () => void load();
  window.addEventListener('folio-social-sync', onSync);

  const channel = supabase
    .channel(`fr_out_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'friend_requests', filter: `from_uid=eq.${uid}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-social-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export function subscribeFollowers(
  uid: string,
  onData: (items: FollowEdgeItem[]) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('follows')
      .select('*')
      .eq('following_uid', uid)
      .order('created_at', { ascending: false })
      .limit(100);
    if (!active || error) return;
    onData((data || []).map((row) => mapFollowRow(row as Record<string, unknown>)));
  };

  void load();
  const onSync = () => void load();
  window.addEventListener('folio-social-sync', onSync);

  const channel = supabase
    .channel(`followers_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'follows', filter: `following_uid=eq.${uid}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-social-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export function subscribeFollowing(
  uid: string,
  onData: (items: FollowEdgeItem[]) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('follows')
      .select('*')
      .eq('follower_uid', uid)
      .order('created_at', { ascending: false })
      .limit(100);
    if (!active || error) return;
    onData((data || []).map((row) => mapFollowRow(row as Record<string, unknown>)));
  };

  void load();
  const onSync = () => void load();
  window.addEventListener('folio-social-sync', onSync);

  const channel = supabase
    .channel(`following_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'follows', filter: `follower_uid=eq.${uid}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-social-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export async function sendFriendRequest(me: UserProfile, target: HandleProfile): Promise<void> {
  if (me.uid === target.uid) return;
  const requestId = `${me.uid}_${target.uid}`;
  const nowIso = new Date().toISOString();

  const { error } = await supabase.from('friend_requests').upsert(
    {
      request_id: requestId,
      from_uid: me.uid,
      to_uid: target.uid,
      from_handle: me.handle,
      to_handle: target.handle,
      from_display_name: me.displayName.slice(0, 60),
      to_display_name: target.displayName.slice(0, 60),
      from_avatar_color: me.avatarColor.slice(0, 24),
      to_avatar_color: target.avatarColor.slice(0, 24),
      status: 'pending',
      updated_at: nowIso,
    },
    { onConflict: 'request_id' }
  );

  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function cancelFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const requestId = `${fromUid}_${toUid}`;
  const { error } = await supabase
    .from('friend_requests')
    .delete()
    .eq('request_id', requestId);
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function declineFriendRequest(req: FriendRequestItem, me: UserProfile): Promise<void> {
  const { error } = await supabase
    .from('friend_requests')
    .update({
      status: 'declined',
      updated_at: new Date().toISOString(),
      to_display_name: me.displayName.slice(0, 60),
      to_avatar_color: me.avatarColor.slice(0, 24),
    })
    .eq('request_id', req.requestId);
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function acceptFriendRequest(req: FriendRequestItem, me: UserProfile): Promise<void> {
  const { error: reqErr } = await supabase
    .from('friend_requests')
    .update({
      status: 'accepted',
      updated_at: new Date().toISOString(),
      to_display_name: me.displayName.slice(0, 60),
      to_avatar_color: me.avatarColor.slice(0, 24),
    })
    .eq('request_id', req.requestId);

  if (reqErr) {
    throwIfMissingSchema(reqErr);
    throw new Error(reqErr.message);
  }

  const incomingFollowId = `${req.fromUid}_${me.uid}`;
  const reciprocalFollowId = `${me.uid}_${req.fromUid}`;

  const { error: followErr } = await supabase.from('follows').upsert(
    [
      {
        follow_id: incomingFollowId,
        follower_uid: req.fromUid,
        following_uid: me.uid,
        follower_handle: req.fromHandle,
        following_handle: me.handle,
        follower_display_name: req.fromDisplayName.slice(0, 60),
        following_display_name: me.displayName.slice(0, 60),
        follower_avatar_color: req.fromAvatarColor.slice(0, 24),
        following_avatar_color: me.avatarColor.slice(0, 24),
      },
      {
        follow_id: reciprocalFollowId,
        follower_uid: me.uid,
        following_uid: req.fromUid,
        follower_handle: me.handle,
        following_handle: req.fromHandle,
        follower_display_name: me.displayName.slice(0, 60),
        following_display_name: req.fromDisplayName.slice(0, 60),
        follower_avatar_color: me.avatarColor.slice(0, 24),
        following_avatar_color: req.fromAvatarColor.slice(0, 24),
      },
    ],
    { onConflict: 'follow_id' }
  );

  if (followErr) {
    throwIfMissingSchema(followErr);
    throw new Error(followErr.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function followUserDirect(me: UserProfile, target: HandleProfile): Promise<void> {
  if (me.uid === target.uid) return;
  const followId = `${me.uid}_${target.uid}`;
  const { error } = await supabase.from('follows').upsert(
    {
      follow_id: followId,
      follower_uid: me.uid,
      following_uid: target.uid,
      follower_handle: me.handle,
      following_handle: target.handle,
      follower_display_name: me.displayName.slice(0, 60),
      following_display_name: target.displayName.slice(0, 60),
      follower_avatar_color: me.avatarColor.slice(0, 24),
      following_avatar_color: target.avatarColor.slice(0, 24),
    },
    { onConflict: 'follow_id' }
  );
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function unfollowUser(myUid: string, targetUid: string): Promise<void> {
  const followId = `${myUid}_${targetUid}`;
  const { error } = await supabase.from('follows').delete().eq('follow_id', followId);
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

export async function removeFollower(myUid: string, followerUid: string): Promise<void> {
  const followId = `${followerUid}_${myUid}`;
  const { error } = await supabase.from('follows').delete().eq('follow_id', followId);
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  emitLocalSync('folio-social-sync');
}

// --- Chats & Shared Articles ---

export function subscribeChatThreads(
  uid: string,
  onData: (threads: ChatThread[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('chats')
      .select('*')
      .or(`uid_a.eq.${uid},uid_b.eq.${uid}`)
      .order('last_message_at', { ascending: false })
      .limit(40);

    if (!active) return;
    if (error) {
      if (onError) onError(new Error(error.message));
      return;
    }
    onData((data || []).map((row) => mapChatThreadRow(row as Record<string, unknown>)));
  };

  void load();
  const onSync = () => void load();
  window.addEventListener('folio-chat-sync', onSync);

  const channel = supabase
    .channel(`chats_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'chats' },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-chat-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

export function subscribeChatMessages(
  chatId: string,
  onData: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let active = true;

  const load = async () => {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(80);

    if (!active) return;
    if (error) {
      if (onError) onError(new Error(error.message));
      return;
    }
    onData(
      (data || [])
        .map((row) => mapMessageRow(row as Record<string, unknown>))
        .reverse()
    );
  };

  void load();
  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ chatId?: string }>).detail;
    if (!detail?.chatId || detail.chatId === chatId) {
      void load();
    }
  };
  window.addEventListener('folio-chat-sync', onSync);

  const channel = supabase
    .channel(`messages_${chatId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages', filter: `chat_id=eq.${chatId}` },
      () => void load()
    )
    .subscribe();

  return () => {
    active = false;
    window.removeEventListener('folio-chat-sync', onSync);
    void supabase.removeChannel(channel);
  };
}

// --- Message Reactions (Hold-to-React) ---

export type ChatReactionsMap = Record<string, Record<string, string>>;

const REACTIONS_STORAGE_PREFIX = 'folio_msg_reactions_v1_';
const activeReactionChannels = new Map<string, ReturnType<typeof supabase.channel>>();

function readLocalReactions(chatId: string): ChatReactionsMap {
  try {
    const raw = localStorage.getItem(`${REACTIONS_STORAGE_PREFIX}${chatId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ChatReactionsMap) : {};
  } catch {
    return {};
  }
}

function writeLocalReactions(chatId: string, map: ChatReactionsMap): void {
  try {
    localStorage.setItem(`${REACTIONS_STORAGE_PREFIX}${chatId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function applyReactionChange(
  prev: ChatReactionsMap,
  messageId: string,
  uid: string,
  emoji: string | null
): ChatReactionsMap {
  const next: ChatReactionsMap = { ...prev };
  const perMsg = { ...(next[messageId] || {}) };
  if (!emoji) {
    delete perMsg[uid];
  } else {
    perMsg[uid] = emoji;
  }
  if (Object.keys(perMsg).length === 0) {
    delete next[messageId];
  } else {
    next[messageId] = perMsg;
  }
  return next;
}

export function subscribeChatReactions(
  chatId: string,
  onData: (reactions: ChatReactionsMap) => void
): Unsubscribe {
  let active = true;
  let currentMap: ChatReactionsMap = readLocalReactions(chatId);
  onData(currentMap);

  const loadRemote = async () => {
    const { data, error } = await supabase
      .from('message_reactions')
      .select('message_id, uid, emoji')
      .eq('chat_id', chatId);

    if (!active || error) return;
    const merged: ChatReactionsMap = { ...readLocalReactions(chatId) };
    const remoteByMsg: ChatReactionsMap = {};
    for (const row of data || []) {
      const mId = String((row as Record<string, unknown>).message_id || '');
      const uId = String((row as Record<string, unknown>).uid || '');
      const em = String((row as Record<string, unknown>).emoji || '');
      if (!mId || !uId || !em) continue;
      if (!remoteByMsg[mId]) remoteByMsg[mId] = {};
      remoteByMsg[mId][uId] = em;
    }
    for (const [mId, users] of Object.entries(remoteByMsg)) {
      merged[mId] = { ...(merged[mId] || {}), ...users };
    }
    currentMap = merged;
    writeLocalReactions(chatId, merged);
    onData(merged);
  };

  void loadRemote();

  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ chatId?: string }>).detail;
    if (!detail?.chatId || detail.chatId === chatId) {
      currentMap = readLocalReactions(chatId);
      onData(currentMap);
    }
  };
  window.addEventListener('folio-reaction-sync', onSync);

  const channel = supabase
    .channel(`reactions_${chatId}`)
    .on('broadcast', { event: 'reaction' }, ({ payload }) => {
      if (!active || !payload || typeof payload !== 'object') return;
      const p = payload as { messageId?: string; uid?: string; emoji?: string | null };
      if (!p.messageId || !p.uid) return;
      currentMap = applyReactionChange(readLocalReactions(chatId), p.messageId, p.uid, p.emoji ?? null);
      writeLocalReactions(chatId, currentMap);
      onData(currentMap);
    })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'message_reactions', filter: `chat_id=eq.${chatId}` },
      () => void loadRemote()
    )
    .subscribe();

  activeReactionChannels.set(chatId, channel);

  return () => {
    active = false;
    window.removeEventListener('folio-reaction-sync', onSync);
    if (activeReactionChannels.get(chatId) === channel) {
      activeReactionChannels.delete(chatId);
    }
    void supabase.removeChannel(channel);
  };
}

export async function toggleMessageReaction(params: {
  chatId: string;
  messageId: string;
  uid: string;
  emoji: string;
}): Promise<void> {
  const { chatId, messageId, uid, emoji } = params;
  const currentMap = readLocalReactions(chatId);
  const existingEmoji = currentMap[messageId]?.[uid];
  const nextEmoji: string | null = existingEmoji === emoji ? null : emoji;

  const updated = applyReactionChange(currentMap, messageId, uid, nextEmoji);
  writeLocalReactions(chatId, updated);
  emitLocalSync('folio-reaction-sync', { chatId });

  const channel = activeReactionChannels.get(chatId);
  if (channel) {
    void channel.send({
      type: 'broadcast',
      event: 'reaction',
      payload: { messageId, uid, emoji: nextEmoji },
    });
  }

  try {
    if (nextEmoji) {
      await supabase.from('message_reactions').upsert(
        {
          chat_id: chatId,
          message_id: messageId,
          uid,
          emoji: nextEmoji,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'chat_id,message_id,uid' }
      );
    } else {
      await supabase
        .from('message_reactions')
        .delete()
        .eq('chat_id', chatId)
        .eq('message_id', messageId)
        .eq('uid', uid);
    }
  } catch {
    // Graceful fallback if message_reactions table is not yet provisioned
  }
}

// --- Message Deletion (Delete for Everyone & Delete for Me) ---

const DELETED_EVERYONE_PREFIX = 'folio_deleted_everyone_v1_';
const DELETED_ME_PREFIX = 'folio_deleted_me_v1_';
const activeDeleteChannels = new Map<string, ReturnType<typeof supabase.channel>>();

function readIdList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function addIdToList(key: string, id: string): string[] {
  const existing = readIdList(key);
  if (existing.includes(id)) return existing;
  const next = [...existing, id].slice(-200);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function subscribeDeletedMessageIds(
  chatId: string,
  myUid: string,
  onData: (deletedIds: Set<string>) => void
): Unsubscribe {
  let active = true;
  const everyoneKey = `${DELETED_EVERYONE_PREFIX}${chatId}`;
  const meKey = `${DELETED_ME_PREFIX}${myUid}_${chatId}`;

  const emitMerged = () => {
    if (!active) return;
    const merged = new Set<string>([...readIdList(everyoneKey), ...readIdList(meKey)]);
    onData(merged);
  };

  emitMerged();

  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ chatId?: string }>).detail;
    if (!detail?.chatId || detail.chatId === chatId) {
      emitMerged();
    }
  };
  window.addEventListener('folio-deleted-sync', onSync);

  const channel = supabase
    .channel(`deleted_${chatId}`)
    .on('broadcast', { event: 'delete_everyone' }, ({ payload }) => {
      if (!active || !payload || typeof payload !== 'object') return;
      const mId = (payload as { messageId?: string }).messageId;
      if (!mId) return;
      addIdToList(everyoneKey, mId);
      emitMerged();
    })
    .subscribe();

  activeDeleteChannels.set(chatId, channel);

  return () => {
    active = false;
    window.removeEventListener('folio-deleted-sync', onSync);
    if (activeDeleteChannels.get(chatId) === channel) {
      activeDeleteChannels.delete(chatId);
    }
    void supabase.removeChannel(channel);
  };
}

export function deleteMessageForMe(params: {
  chatId: string;
  messageId: string;
  myUid: string;
}): void {
  const { chatId, messageId, myUid } = params;
  addIdToList(`${DELETED_ME_PREFIX}${myUid}_${chatId}`, messageId);
  emitLocalSync('folio-deleted-sync', { chatId });
}

export async function deleteMessageForEveryone(params: {
  chatId: string;
  messageId: string;
  myUid: string;
}): Promise<void> {
  const { chatId, messageId, myUid } = params;
  addIdToList(`${DELETED_EVERYONE_PREFIX}${chatId}`, messageId);
  emitLocalSync('folio-deleted-sync', { chatId });

  const channel = activeDeleteChannels.get(chatId);
  if (channel) {
    void channel.send({
      type: 'broadcast',
      event: 'delete_everyone',
      payload: { messageId },
    });
  }

  try {
    const { error } = await supabase
      .from('messages')
      .delete()
      .eq('id', messageId)
      .eq('sender_uid', myUid);

    if (!error) {
      const { data: latest } = await supabase
        .from('messages')
        .select('kind, text, article_title, created_at')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: false })
        .limit(1);

      const top = latest && latest[0];
      const preview = top
        ? formatMessagePreviewText(
            String(top.text || ''),
            top.kind === 'article' ? String(top.article_title || '') : undefined
          )
        : 'Message unsent';

      await supabase
        .from('chats')
        .update({
          last_message_text: preview.slice(0, 500),
          last_message_kind: top?.kind === 'article' ? 'article' : 'text',
        })
        .eq('chat_id', chatId);

      emitLocalSync('folio-chat-sync', { chatId });
    }
  } catch {
    // Graceful fallback if delete RLS policy is not yet enabled remotely
  }
}

export async function markChatAsRead(thread: ChatThread, myUid: string): Promise<void> {
  if (thread.unreadByUid !== myUid) return;
  const { error } = await supabase
    .from('chats')
    .update({ unread_by_uid: '', unread_count: 0 })
    .eq('chat_id', thread.chatId);

  if (!error) {
    emitLocalSync('folio-chat-sync', { chatId: thread.chatId });
  }
}

export async function sendChatMessage(params: {
  me: UserProfile;
  peer: HandleProfile;
  text: string;
  article?: SharedArticlePayload;
}): Promise<string> {
  const { me, peer, article } = params;

  const cleanText = params.text.trim().slice(0, 2000);
  const kind: 'text' | 'article' = article ? 'article' : 'text';
  if (kind === 'text' && !cleanText) {
    throw new Error('Message cannot be empty.');
  }

  const isSelfChat = me.uid === peer.uid;
  const isMeA = me.uid <= peer.uid;
  const uidA = isMeA ? me.uid : peer.uid;
  const uidB = isMeA ? peer.uid : me.uid;
  const chatId = makeChatId(uidA, uidB);

  const previewText = formatMessagePreviewText(cleanText, article?.title);

  const nowIso = new Date().toISOString();

  const { data: existingChat, error: fetchErr } = await supabase
    .from('chats')
    .select('unread_by_uid, unread_count, display_name_a, display_name_b, avatar_color_a, avatar_color_b')
    .eq('chat_id', chatId)
    .maybeSingle();

  if (fetchErr) {
    throwIfMissingSchema(fetchErr);
    throw new Error(fetchErr.message);
  }

  if (!existingChat) {
    const { error: createChatErr } = await supabase.from('chats').insert({
      chat_id: chatId,
      uid_a: uidA,
      uid_b: uidB,
      handle_a: isMeA ? me.handle : peer.handle,
      handle_b: isMeA ? peer.handle : me.handle,
      display_name_a: isMeA ? me.displayName : peer.displayName,
      display_name_b: isMeA ? peer.displayName : me.displayName,
      avatar_color_a: isMeA ? me.avatarColor : peer.avatarColor,
      avatar_color_b: isMeA ? peer.avatarColor : me.avatarColor,
      last_message_text: previewText.slice(0, 500),
      last_message_kind: kind,
      last_sender_uid: me.uid,
      last_message_at: nowIso,
      unread_by_uid: isSelfChat ? '' : peer.uid,
      unread_count: isSelfChat ? 0 : 1,
    });
    if (createChatErr) {
      throwIfMissingSchema(createChatErr);
      throw new Error(createChatErr.message);
    }
  } else {
    const nextUnreadCount = isSelfChat
      ? 0
      : existingChat.unread_by_uid === peer.uid
      ? Math.min(Number(existingChat.unread_count || 0) + 1, 10000)
      : 1;

    const { error: updateChatErr } = await supabase
      .from('chats')
      .update({
        last_message_text: previewText.slice(0, 500),
        last_message_kind: kind,
        last_sender_uid: me.uid,
        last_message_at: nowIso,
        unread_by_uid: isSelfChat ? '' : peer.uid,
        unread_count: nextUnreadCount,
        display_name_a: isMeA
          ? me.displayName
          : String(existingChat.display_name_a || peer.displayName),
        display_name_b: isMeA
          ? String(existingChat.display_name_b || peer.displayName)
          : me.displayName,
        avatar_color_a: isMeA
          ? me.avatarColor
          : String(existingChat.avatar_color_a || peer.avatarColor),
        avatar_color_b: isMeA
          ? String(existingChat.avatar_color_b || peer.avatarColor)
          : me.avatarColor,
      })
      .eq('chat_id', chatId);

    if (updateChatErr) {
      throwIfMissingSchema(updateChatErr);
      throw new Error(updateChatErr.message);
    }
  }

  const { error: msgErr } = await supabase.from('messages').insert({
    chat_id: chatId,
    sender_uid: me.uid,
    sender_handle: me.handle,
    kind,
    text: cleanText,
    article_title: article ? article.title.slice(0, 300) : '',
    article_lang: article ? (article.language || 'en').slice(0, 12) : '',
    article_description: article ? (article.description || '').slice(0, 400) : '',
    article_extract: article ? (article.extract || '').slice(0, 600) : '',
    article_thumbnail: article ? (article.thumbnail || '').slice(0, 500) : '',
  });

  if (msgErr) {
    throwIfMissingSchema(msgErr);
    throw new Error(msgErr.message);
  }

  emitLocalSync('folio-chat-sync', { chatId });
  return chatId;
}
