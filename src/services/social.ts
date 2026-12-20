import {
  FOLIO_SUPABASE_SCHEMA_SQL,
  isMissingSchemaError,
  supabase,
} from '../lib/supabase';
import type { HistoryArticleItem, SavedArticleItem } from '../types/wiki';
import type {
  ChatMessage,
  ChatThread,
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { deleteMessageMediaFromCloud, formatMessagePreviewText } from './media';

export const MAX_HANDLE_LENGTH = 24;
export const MAX_DISPLAY_NAME_LENGTH = 16;

export const HANDLE_REGEX = /^[a-z0-9_.]{3,24}$/;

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

export function sanitizeHandleInput(raw: string): string {
  return raw.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, MAX_HANDLE_LENGTH);
}

export function isValidHandleFormat(raw: string): boolean {
  return HANDLE_REGEX.test(normalizeHandle(raw));
}

export function validateHandleMessage(raw: string): string | null {
  const trimmed = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!trimmed) return 'Handle is required.';
  if (/\s/.test(trimmed)) return 'Spaces are not allowed in handles.';
  if (/[^a-z0-9_.]/.test(trimmed)) {
    return 'Only letters, numbers, underscores (_), and dots (.) are allowed.';
  }
  if (trimmed.length < 3 || trimmed.length > MAX_HANDLE_LENGTH) {
    return `Handle must be 3–${MAX_HANDLE_LENGTH} characters.`;
  }
  return null;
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

export interface ProfileMetaRecord {
  uid: string;
  handle?: string;
  displayName?: string;
  bio?: string;
  avatarColor?: string;
  avatarUrl?: string;
  pronouns?: string;
  gender?: string;
  updatedAt: number;
}

const PROFILE_META_STORAGE_PREFIX = 'folio_profile_meta_v1_';
const PROFILE_META_FOLDER = 'profile-meta';
const profileMetaMemoryCache = new Map<string, ProfileMetaRecord>();
const profileMetaPendingFetches = new Map<string, Promise<ProfileMetaRecord | null>>();

function readStoredProfileMeta(uid: string): ProfileMetaRecord | null {
  if (!uid) return null;
  const mem = profileMetaMemoryCache.get(uid);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${PROFILE_META_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProfileMetaRecord;
    if (parsed && typeof parsed === 'object') {
      profileMetaMemoryCache.set(uid, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeStoredProfileMeta(meta: ProfileMetaRecord): void {
  if (!meta.uid) return;
  profileMetaMemoryCache.set(meta.uid, meta);
  try {
    localStorage.setItem(`${PROFILE_META_STORAGE_PREFIX}${meta.uid}`, JSON.stringify(meta));
  } catch {
    // Ignore quota errors
  }
  emitLocalSync('folio-profile-meta-sync', { uid: meta.uid });
}

export function getCachedProfileMeta(uid: string): ProfileMetaRecord | null {
  return readStoredProfileMeta(uid);
}

async function persistRemoteProfileMeta(meta: ProfileMetaRecord): Promise<void> {
  writeStoredProfileMeta(meta);
  try {
    const blob = new Blob([JSON.stringify(meta)], { type: 'application/json' });
    await supabase.storage
      .from('chat-media')
      .upload(`${PROFILE_META_FOLDER}/${meta.uid}.json`, blob, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0',
      });
  } catch {
    // Fallback gracefully
  }
}

export async function fetchProfileMeta(uid: string, force = false): Promise<ProfileMetaRecord | null> {
  if (!uid) return null;
  const cached = readStoredProfileMeta(uid);
  if (!force && cached && Date.now() - (cached.updatedAt || 0) < 45_000) {
    return cached;
  }
  const existingReq = profileMetaPendingFetches.get(uid);
  if (existingReq) return existingReq;

  const task = (async () => {
    try {
      const path = `${PROFILE_META_FOLDER}/${uid}.json`;
      const { data: urlData } = supabase.storage.from('chat-media').getPublicUrl(path);
      if (urlData?.publicUrl) {
        const sep = urlData.publicUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${urlData.publicUrl}${sep}t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const parsed = (await res.json()) as ProfileMetaRecord;
          if (parsed && typeof parsed === 'object') {
            const normalized: ProfileMetaRecord = {
              ...parsed,
              uid,
              updatedAt: Number(parsed.updatedAt || Date.now()),
            };
            writeStoredProfileMeta(normalized);
            return normalized;
          }
        }
      }
    } catch {
      // Fall through to cached
    } finally {
      profileMetaPendingFetches.delete(uid);
    }
    return cached;
  })();

  profileMetaPendingFetches.set(uid, task);
  return task;
}

export function prefetchProfileMeta(uids: string[]): void {
  const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 30);
  for (const uid of unique) {
    void fetchProfileMeta(uid);
  }
}

export async function uploadProfileAvatar(uid: string, file: File): Promise<string> {
  const looksLikeImage =
    file.type.startsWith('image/') ||
    (!file.type && /\.(png|jpe?g|webp|gif)$/i.test(file.name || ''));
  if (!looksLikeImage) {
    throw new Error('Please choose an image file.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be under 10 MB.');
  }

  const bitmapUrl = URL.createObjectURL(file);
  let uploadBlob: Blob = file;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = bitmapUrl;
    });

    const maxSize = 512;
    const scale = Math.min(1, maxSize / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (jpeg && jpeg.size > 0) {
        uploadBlob = jpeg;
      }
    }
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }

  const ext = uploadBlob.type.includes('png') ? 'png' : 'jpg';
  const nonce = Math.random().toString(36).slice(2, 7);
  const filePath = `avatars/${uid}/${Date.now()}_${nonce}.${ext}`;
  const { error } = await supabase.storage.from('chat-media').upload(filePath, uploadBlob, {
    contentType: uploadBlob.type || 'image/jpeg',
    upsert: true,
    cacheControl: '3600',
  });
  if (error) {
    throw new Error(error.message || 'Could not upload profile photo.');
  }
  const { data } = supabase.storage.from('chat-media').getPublicUrl(filePath);
  if (!data?.publicUrl) {
    throw new Error('Could not generate profile photo URL.');
  }
  return data.publicUrl;
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: string; message?: string };
  const msg = String(e.message || '').toLowerCase();
  return (
    e.code === 'PGRST204' ||
    e.code === '42703' ||
    msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

function mapProfileRow(
  row: Record<string, unknown>,
  email = '',
  meta?: ProfileMetaRecord | null
): UserProfile {
  const uid = String(row.uid);
  const stored = meta ?? readStoredProfileMeta(uid);
  const avatarUrl =
    typeof row.avatar_url === 'string'
      ? row.avatar_url
      : stored?.avatarUrl ?? '';
  const pronouns =
    typeof row.pronouns === 'string'
      ? row.pronouns
      : stored?.pronouns ?? '';
  const gender =
    typeof row.gender === 'string'
      ? row.gender
      : stored?.gender ?? '';

  return {
    uid,
    handle: String(row.handle),
    displayName: String(row.display_name),
    email,
    bio: String(row.bio || ''),
    avatarColor: String(row.avatar_color || AVATAR_COLORS[0]),
    avatarUrl,
    pronouns,
    gender,
    createdAt: toMillis(row.created_at),
    updatedAt: toMillis(row.updated_at),
  };
}

function mapHandleRow(row: Record<string, unknown>, meta?: ProfileMetaRecord | null): HandleProfile {
  const uid = String(row.uid);
  const stored = meta ?? readStoredProfileMeta(uid);
  const avatarUrl =
    typeof row.avatar_url === 'string'
      ? row.avatar_url
      : stored?.avatarUrl ?? '';
  const pronouns =
    typeof row.pronouns === 'string'
      ? row.pronouns
      : stored?.pronouns ?? '';
  const gender =
    typeof row.gender === 'string'
      ? row.gender
      : stored?.gender ?? '';

  return {
    uid,
    handle: String(row.handle),
    displayName: String(row.display_name),
    bio: String(row.bio || ''),
    avatarColor: String(row.avatar_color || AVATAR_COLORS[0]),
    avatarUrl,
    pronouns,
    gender,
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
  const row = data as Record<string, unknown>;
  const hasExtendedCols =
    typeof row.avatar_url === 'string' ||
    typeof row.pronouns === 'string' ||
    typeof row.gender === 'string';
  const meta = hasExtendedCols ? readStoredProfileMeta(uid) : await fetchProfileMeta(uid, true);
  const mapped = mapProfileRow(row, email, meta);
  if (hasExtendedCols || mapped.avatarUrl || mapped.pronouns || mapped.gender) {
    writeStoredProfileMeta({
      uid: mapped.uid,
      handle: mapped.handle,
      displayName: mapped.displayName,
      bio: mapped.bio,
      avatarColor: mapped.avatarColor,
      avatarUrl: mapped.avatarUrl,
      pronouns: mapped.pronouns,
      gender: mapped.gender,
      updatedAt: mapped.updatedAt || Date.now(),
    });
  }
  return mapped;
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
  const row = data as Record<string, unknown>;
  const uid = String(row.uid);
  const meta = await fetchProfileMeta(uid).catch(() => readStoredProfileMeta(uid));
  return mapHandleRow(row, meta);
}

export async function searchHandlesByPrefix(rawQuery: string): Promise<HandleProfile[]> {
  const clean = normalizeHandle(rawQuery);
  const escaped = clean.replace(/[\\%_]/g, '\\$&');
  const req = clean
    ? supabase
        .from('profiles')
        .select('*')
        .ilike('handle', `${escaped}%`)
        .limit(20)
    : supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(20);

  const { data, error } = await req;
  if (error) {
    throwIfMissingSchema(error);
    throw new Error(error.message);
  }
  const rows = (data || []) as Record<string, unknown>[];
  prefetchProfileMeta(rows.map((r) => String(r.uid || '')));
  return rows.map((row) => mapHandleRow(row));
}

async function saveHandleLoginAlias(handle: string, targetEmail: string): Promise<void> {
  if (!handle || !targetEmail) return;
  try {
    const blob = new Blob([JSON.stringify({ target: targetEmail })], {
      type: 'application/json',
    });
    await supabase.storage.from('chat-media').upload(`handle-login/${handle}.json`, blob, {
      contentType: 'application/json',
      upsert: true,
      cacheControl: '0',
    });
  } catch {
    // Graceful fallback if storage unavailable
  }
}

export async function createHandleAccount(params: {
  uid: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  avatarUrl?: string;
  pronouns?: string;
  gender?: string;
}): Promise<UserProfile> {
  const handle = normalizeHandle(params.handle);
  if (!HANDLE_REGEX.test(handle)) {
    throw new Error(
      'Username must be 3–24 characters using only lowercase letters, numbers, underscores (_), or dots (.).'
    );
  }
  const trimmedDisplayName = params.displayName.trim();
  if (!trimmedDisplayName) {
    throw new Error('Display name is required.');
  }
  if (trimmedDisplayName.length > MAX_DISPLAY_NAME_LENGTH) {
    throw new Error(`Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`);
  }
  const displayName = trimmedDisplayName;
  const bio = params.bio.trim().slice(0, 160);
  const avatarColor = params.avatarColor.slice(0, 24) || AVATAR_COLORS[0];
  const avatarUrl = (params.avatarUrl || '').trim().slice(0, 600);
  const pronouns = (params.pronouns || '').trim().slice(0, 40);
  const gender = (params.gender || '').trim().slice(0, 40);

  const existing = await getHandleProfile(handle);
  if (existing && existing.uid !== params.uid) {
    throw new Error(`@${handle} is already taken. Try another username.`);
  }

  const nowIso = new Date().toISOString();
  const fullPayload = {
    uid: params.uid,
    handle,
    display_name: displayName,
    bio,
    avatar_color: avatarColor,
    avatar_url: avatarUrl,
    pronouns,
    gender,
    updated_at: nowIso,
  };

  let { data, error } = await supabase
    .from('profiles')
    .upsert(fullPayload, { onConflict: 'uid' })
    .select('*')
    .single();

  if (error && isMissingColumnError(error)) {
    const coreRes = await supabase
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
    data = coreRes.data;
    error = coreRes.error;
  }

  if (error) {
    throwIfMissingSchema(error);
    if (error.code === '23505') {
      throw new Error(`@${handle} is already taken. Try another username.`);
    }
    if (error.code === '23514') {
      throw new Error(
        'Database constraint update needed before dots (.) can be used in usernames — run the SQL migration or use underscores (_).'
      );
    }
    throw new Error(error.message);
  }

  const metaRecord: ProfileMetaRecord = {
    uid: params.uid,
    handle,
    displayName,
    bio,
    avatarColor,
    avatarUrl,
    pronouns,
    gender,
    updatedAt: Date.now(),
  };
  await persistRemoteProfileMeta(metaRecord);
  if (params.email) {
    await saveHandleLoginAlias(handle, params.email);
  }

  return mapProfileRow(data as Record<string, unknown>, params.email, metaRecord);
}

export async function updateAccountProfile(params: {
  uid: string;
  handle: string;
  previousHandle?: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  avatarUrl?: string;
  pronouns?: string;
  gender?: string;
  email?: string;
  createdAt?: number;
}): Promise<UserProfile> {
  const handleErr = validateHandleMessage(params.handle);
  if (handleErr) {
    throw new Error(handleErr);
  }
  const cleanHandle = normalizeHandle(params.handle);
  const displayName = params.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  if (!displayName) throw new Error('Display name is required.');
  const bio = params.bio.trim().slice(0, 160);
  const avatarColor = params.avatarColor.slice(0, 24) || AVATAR_COLORS[0];
  const avatarUrl = (params.avatarUrl ?? '').trim().slice(0, 600);
  const pronouns = (params.pronouns ?? '').trim().slice(0, 40);
  const gender = (params.gender ?? '').trim().slice(0, 40);

  const handleChanged =
    params.previousHandle !== undefined &&
    normalizeHandle(params.previousHandle) !== cleanHandle;

  if (handleChanged || !params.previousHandle) {
    const existing = await getHandleProfile(cleanHandle);
    if (existing && existing.uid !== params.uid) {
      throw new Error(`@${cleanHandle} is already taken. Try another username.`);
    }
  }

  const nowIso = new Date().toISOString();
  let { data, error } = await supabase
    .from('profiles')
    .update({
      handle: cleanHandle,
      display_name: displayName,
      bio,
      avatar_color: avatarColor,
      avatar_url: avatarUrl,
      pronouns,
      gender,
      updated_at: nowIso,
    })
    .eq('uid', params.uid)
    .select('*')
    .single();

  if (error && isMissingColumnError(error)) {
    const coreRes = await supabase
      .from('profiles')
      .update({
        handle: cleanHandle,
        display_name: displayName,
        bio,
        avatar_color: avatarColor,
        updated_at: nowIso,
      })
      .eq('uid', params.uid)
      .select('*')
      .single();
    data = coreRes.data;
    error = coreRes.error;
  }

  if (error) {
    throwIfMissingSchema(error);
    if (error.code === '23505') {
      throw new Error(`@${cleanHandle} is already taken. Try another username.`);
    }
    if (error.code === '23514') {
      throw new Error(
        'Database update needed before dots (.) can be saved in @usernames — run the SQL update or use underscores (_).'
      );
    }
    throw new Error(error.message);
  }

  const metaRecord: ProfileMetaRecord = {
    uid: params.uid,
    handle: cleanHandle,
    displayName,
    bio,
    avatarColor,
    avatarUrl,
    pronouns,
    gender,
    updatedAt: Date.now(),
  };
  await persistRemoteProfileMeta(metaRecord);

  // Ensure auth user_metadata stays in sync and handle-login alias points to real login email
  try {
    const { data: userRes } = await supabase.auth.getUser();
    const authUser = userRes?.user;
    const authMeta = (authUser?.user_metadata || {}) as Record<string, string | undefined>;
    const loginEmail = authMeta.login_email || authUser?.email || params.email || '';
    if (loginEmail) {
      await saveHandleLoginAlias(cleanHandle, loginEmail);
    }
    if (authUser) {
      await supabase.auth.updateUser({
        data: {
          handle: cleanHandle,
          display_name: displayName,
          bio,
          avatar_color: avatarColor,
          avatar_url: avatarUrl,
          pronouns,
          gender,
          ...(loginEmail ? { login_email: loginEmail } : {}),
        },
      });
    }
  } catch {
    // Non-fatal auth metadata sync
  }

  // Clean up stale handle-login alias if handle changed
  if (handleChanged && params.previousHandle) {
    const oldHandle = normalizeHandle(params.previousHandle);
    if (oldHandle && oldHandle !== cleanHandle) {
      try {
        await supabase.storage.from('chat-media').remove([`handle-login/${oldHandle}.json`]);
      } catch {
        // Non-fatal stale alias cleanup
      }
    }
  }

  // Propagate handle / name / color updates to existing chats, follows, and friend requests
  try {
    await Promise.allSettled([
      supabase
        .from('chats')
        .update({
          handle_a: cleanHandle,
          display_name_a: displayName,
          avatar_color_a: avatarColor,
        })
        .eq('uid_a', params.uid),
      supabase
        .from('chats')
        .update({
          handle_b: cleanHandle,
          display_name_b: displayName,
          avatar_color_b: avatarColor,
        })
        .eq('uid_b', params.uid),
      supabase
        .from('follows')
        .update({
          follower_handle: cleanHandle,
          follower_display_name: displayName,
          follower_avatar_color: avatarColor,
        })
        .eq('follower_uid', params.uid),
      supabase
        .from('follows')
        .update({
          following_handle: cleanHandle,
          following_display_name: displayName,
          following_avatar_color: avatarColor,
        })
        .eq('following_uid', params.uid),
      supabase
        .from('friend_requests')
        .update({
          from_handle: cleanHandle,
          from_display_name: displayName,
          from_avatar_color: avatarColor,
        })
        .eq('from_uid', params.uid),
      supabase
        .from('friend_requests')
        .update({
          to_handle: cleanHandle,
          to_display_name: displayName,
          to_avatar_color: avatarColor,
        })
        .eq('to_uid', params.uid),
    ]);

    emitLocalSync('folio-chat-sync');
    emitLocalSync('folio-social-sync');
  } catch {
    // Non-fatal metadata propagation
  }

  return data
    ? mapProfileRow(data as Record<string, unknown>, params.email || '', metaRecord)
    : {
        uid: params.uid,
        handle: cleanHandle,
        displayName,
        email: params.email || '',
        bio,
        avatarColor,
        avatarUrl,
        pronouns,
        gender,
        createdAt: params.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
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

  const { error: followErr } = await supabase.from('follows').upsert(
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
    { onConflict: 'follow_id' }
  );

  if (followErr) {
    // Roll back friend_requests status so request does not stay stuck accepted without a follow edge
    await supabase
      .from('friend_requests')
      .update({ status: 'pending', updated_at: new Date().toISOString() })
      .eq('request_id', req.requestId);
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
    const remoteByMsg: ChatReactionsMap = {};
    for (const row of data || []) {
      const mId = String((row as Record<string, unknown>).message_id || '');
      const uId = String((row as Record<string, unknown>).uid || '');
      const em = String((row as Record<string, unknown>).emoji || '');
      if (!mId || !uId || !em) continue;
      if (!remoteByMsg[mId]) remoteByMsg[mId] = {};
      remoteByMsg[mId][uId] = em;
    }
    currentMap = remoteByMsg;
    writeLocalReactions(chatId, remoteByMsg);
    onData(remoteByMsg);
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
const CHAT_DELETES_FOLDER = 'chat-deletes';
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
  const next = [...existing, id].slice(-500);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function mergeIdsIntoList(key: string, ids: string[]): void {
  if (ids.length === 0) return;
  const existing = readIdList(key);
  const merged = Array.from(new Set([...existing, ...ids])).slice(-500);
  if (merged.length === existing.length) return;
  try {
    localStorage.setItem(key, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

function decodeTombstoneFileName(name: string): string {
  const stripped = name.replace(/\.json$/i, '');
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
}

async function listRemoteDeletionFolder(folderPath: string): Promise<string[]> {
  try {
    const { data, error } = await supabase.storage.from('chat-media').list(folderPath, {
      limit: 500,
    });
    if (error || !data) return [];
    return data
      .filter((f) => Boolean(f.name) && f.name.endsWith('.json'))
      .map((f) => decodeTombstoneFileName(f.name))
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function uploadDeletionTombstone(folderPath: string, messageId: string): Promise<void> {
  try {
    const safeName = `${encodeURIComponent(messageId)}.json`;
    const blob = new Blob([JSON.stringify({ id: messageId, deletedAt: Date.now() })], {
      type: 'application/json',
    });
    await supabase.storage.from('chat-media').upload(`${folderPath}/${safeName}`, blob, {
      contentType: 'application/json',
      upsert: true,
    });
  } catch {
    // Fallback gracefully
  }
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

  const loadRemoteDeletions = async () => {
    try {
      const [remoteEveryone, remoteMe, dbRes] = await Promise.all([
        listRemoteDeletionFolder(`${CHAT_DELETES_FOLDER}/${chatId}/everyone`),
        listRemoteDeletionFolder(`${CHAT_DELETES_FOLDER}/${chatId}/me_${myUid}`),
        supabase
          .from('message_deletions')
          .select('message_id, uid, scope')
          .eq('chat_id', chatId)
          .limit(500),
      ]);

      if (!active) return;

      mergeIdsIntoList(everyoneKey, remoteEveryone);
      mergeIdsIntoList(meKey, remoteMe);

      if (!dbRes.error && Array.isArray(dbRes.data)) {
        const dbEveryone: string[] = [];
        const dbMe: string[] = [];
        for (const row of dbRes.data) {
          const r = row as Record<string, unknown>;
          const mId = String(r.message_id || '');
          const scope = String(r.scope || '');
          const rowUid = String(r.uid || '');
          if (!mId) continue;
          if (scope === 'everyone') {
            dbEveryone.push(mId);
          } else if (scope === 'me' && rowUid === myUid) {
            dbMe.push(mId);
          }
        }
        mergeIdsIntoList(everyoneKey, dbEveryone);
        mergeIdsIntoList(meKey, dbMe);
      }

      emitMerged();
    } catch {
      // Keep local cache
    }
  };

  void loadRemoteDeletions();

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
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'message_deletions', filter: `chat_id=eq.${chatId}` },
      () => void loadRemoteDeletions()
    )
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

export async function deleteMessageForMe(params: {
  chatId: string;
  messageId: string;
  myUid: string;
}): Promise<void> {
  const { chatId, messageId, myUid } = params;
  addIdToList(`${DELETED_ME_PREFIX}${myUid}_${chatId}`, messageId);
  emitLocalSync('folio-deleted-sync', { chatId });

  await Promise.allSettled([
    uploadDeletionTombstone(`${CHAT_DELETES_FOLDER}/${chatId}/me_${myUid}`, messageId),
    supabase.from('message_deletions').upsert(
      {
        chat_id: chatId,
        message_id: messageId,
        uid: myUid,
        scope: 'me',
      },
      { onConflict: 'chat_id,message_id,uid,scope' }
    ),
  ]);
}

const CHAT_CLEARED_PREFIX = 'folio_chat_cleared_v1_';

export function getChatClearedAt(myUid: string, chatId: string): number {
  if (!myUid || !chatId) return 0;
  try {
    const raw = localStorage.getItem(`${CHAT_CLEARED_PREFIX}${myUid}_${chatId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function syncChatClearedAt(myUid: string, chatId: string): Promise<number> {
  const localTs = getChatClearedAt(myUid, chatId);
  if (!myUid || !chatId) return localTs;
  try {
    const path = `${CHAT_DELETES_FOLDER}/${chatId}/cleared_${myUid}.json`;
    const { data, error } = await supabase.storage.from('chat-media').download(path);
    if (error || !data) return localTs;
    const json = JSON.parse(await data.text()) as { clearedAt?: number };
    const remoteTs = Number(json?.clearedAt || 0);
    if (Number.isFinite(remoteTs) && remoteTs > localTs) {
      try {
        localStorage.setItem(`${CHAT_CLEARED_PREFIX}${myUid}_${chatId}`, String(remoteTs));
      } catch {
        // Ignore storage quota errors
      }
      emitLocalSync('folio-chat-cleared-sync', { chatId, clearedAt: remoteTs });
      return remoteTs;
    }
  } catch {
    // Keep local cleared timestamp
  }
  return localTs;
}

export async function clearChatForMe(params: {
  chatId: string;
  myUid: string;
}): Promise<number> {
  const { chatId, myUid } = params;
  const now = Date.now();
  try {
    localStorage.setItem(`${CHAT_CLEARED_PREFIX}${myUid}_${chatId}`, String(now));
  } catch {
    // Ignore storage quota errors
  }
  emitLocalSync('folio-chat-cleared-sync', { chatId, clearedAt: now });

  try {
    const path = `${CHAT_DELETES_FOLDER}/${chatId}/cleared_${myUid}.json`;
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

export async function deleteMessageForEveryone(params: {
  chatId: string;
  messageId: string;
  myUid: string;
  messageText?: string;
}): Promise<void> {
  const { chatId, messageId, myUid } = params;
  let resolvedText = params.messageText || '';
  const everyoneKey = `${DELETED_EVERYONE_PREFIX}${chatId}`;
  addIdToList(everyoneKey, messageId);
  emitLocalSync('folio-deleted-sync', { chatId });

  const channel = activeDeleteChannels.get(chatId);
  if (channel) {
    void channel.send({
      type: 'broadcast',
      event: 'delete_everyone',
      payload: { messageId },
    });
  }

  await Promise.allSettled([
    uploadDeletionTombstone(`${CHAT_DELETES_FOLDER}/${chatId}/everyone`, messageId),
    supabase.from('message_deletions').upsert(
      {
        chat_id: chatId,
        message_id: messageId,
        uid: myUid,
        scope: 'everyone',
      },
      { onConflict: 'chat_id,message_id,uid,scope' }
    ),
  ]);

  try {
    if (!resolvedText) {
      const { data: existingRow } = await supabase
        .from('messages')
        .select('text')
        .eq('id', messageId)
        .eq('sender_uid', myUid)
        .maybeSingle();
      if (existingRow?.text) {
        resolvedText = String(existingRow.text);
      }
    }

    if (resolvedText) {
      await deleteMessageMediaFromCloud(chatId, resolvedText);
    }

    await supabase
      .from('messages')
      .delete()
      .eq('id', messageId)
      .eq('sender_uid', myUid);

    const hiddenSet = new Set(readIdList(everyoneKey));
    const { data: recent } = await supabase
      .from('messages')
      .select('id, kind, text, article_title, created_at')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(12);

    const top = (recent || []).find((m) => !hiddenSet.has(String(m.id || '')));
    const preview = top
      ? formatMessagePreviewText(
          String(top.text || ''),
          top.kind === 'article' ? String(top.article_title || '') : undefined
        )
      : 'Message unsent';

    const updatePayload: Record<string, unknown> = {
      last_message_text: preview.slice(0, 500),
      last_message_kind: top?.kind === 'article' ? 'article' : 'text',
    };
    if (top?.created_at) {
      updatePayload.last_message_at = top.created_at;
    }

    await supabase
      .from('chats')
      .update(updatePayload)
      .eq('chat_id', chatId);

    emitLocalSync('folio-chat-sync', { chatId });
  } catch {
    // Graceful fallback while tombstone keeps message hidden across devices/logins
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

// --- Chat Read Receipts ("Seen X ago") ---

export interface ChatReadReceipt {
  uid: string;
  lastReadMessageId?: string;
  lastReadAt: number;
}

export type ChatReadReceiptsMap = Record<string, ChatReadReceipt>;

const CHAT_READ_STORAGE_PREFIX = 'folio_chat_read_v1_';
const CHAT_READ_FOLDER = 'chat-read';
const activeReadChannels = new Map<string, ReturnType<typeof supabase.channel>>();
const readChannelReady = new Set<string>();
const pendingReadBroadcast = new Map<string, ChatReadReceipt>();

function readLocalReadReceipts(chatId: string): ChatReadReceiptsMap {
  try {
    const raw = localStorage.getItem(`${CHAT_READ_STORAGE_PREFIX}${chatId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ChatReadReceiptsMap) : {};
  } catch {
    return {};
  }
}

function writeLocalReadReceipts(chatId: string, map: ChatReadReceiptsMap): void {
  try {
    localStorage.setItem(`${CHAT_READ_STORAGE_PREFIX}${chatId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function mergeReceipt(
  current: ChatReadReceiptsMap,
  incoming: ChatReadReceipt
): { map: ChatReadReceiptsMap; changed: boolean } {
  if (!incoming.uid || !Number.isFinite(incoming.lastReadAt) || incoming.lastReadAt <= 0) {
    return { map: current, changed: false };
  }
  const prev = current[incoming.uid];
  if (
    prev &&
    prev.lastReadAt > incoming.lastReadAt
  ) {
    return { map: current, changed: false };
  }
  if (
    prev &&
    prev.lastReadAt === incoming.lastReadAt &&
    prev.lastReadMessageId === incoming.lastReadMessageId
  ) {
    return { map: current, changed: false };
  }
  return {
    map: {
      ...current,
      [incoming.uid]: incoming,
    },
    changed: true,
  };
}

export function subscribeChatReadReceipts(
  chatId: string,
  peerUid: string,
  onData: (receipts: ChatReadReceiptsMap) => void
): Unsubscribe {
  let active = true;
  let currentMap: ChatReadReceiptsMap = readLocalReadReceipts(chatId);
  onData(currentMap);

  const loadPeerRemote = async () => {
    if (!peerUid) return;
    try {
      const path = `${CHAT_READ_FOLDER}/${chatId}/${peerUid}.json`;
      const { data: urlData } = supabase.storage.from('chat-media').getPublicUrl(path);
      if (!urlData?.publicUrl) return;
      const sep = urlData.publicUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${urlData.publicUrl}${sep}t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!active || !res.ok) return;
      const parsed = (await res.json()) as Partial<ChatReadReceipt>;
      const incoming: ChatReadReceipt = {
        uid: String(parsed?.uid || peerUid),
        lastReadMessageId: parsed?.lastReadMessageId ? String(parsed.lastReadMessageId) : undefined,
        lastReadAt: Number(parsed?.lastReadAt || 0),
      };
      const merged = mergeReceipt(readLocalReadReceipts(chatId), incoming);
      if (merged.changed) {
        currentMap = merged.map;
        writeLocalReadReceipts(chatId, currentMap);
        onData(currentMap);
      }
    } catch {
      // Ignore missing read receipt file
    }
  };

  void loadPeerRemote();
  const poll = window.setInterval(() => void loadPeerRemote(), 30_000);

  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ chatId?: string }>).detail;
    if (!detail?.chatId || detail.chatId === chatId) {
      currentMap = readLocalReadReceipts(chatId);
      onData(currentMap);
    }
  };
  window.addEventListener('folio-read-receipt-sync', onSync);

  const channel = supabase
    .channel(`read_receipts_${chatId}`)
    .on('broadcast', { event: 'read' }, ({ payload }) => {
      if (!active || !payload || typeof payload !== 'object') return;
      const p = payload as Partial<ChatReadReceipt>;
      if (!p.uid) return;
      const incoming: ChatReadReceipt = {
        uid: String(p.uid),
        lastReadMessageId: p.lastReadMessageId ? String(p.lastReadMessageId) : undefined,
        lastReadAt: Number(p.lastReadAt || Date.now()),
      };
      const merged = mergeReceipt(readLocalReadReceipts(chatId), incoming);
      if (merged.changed) {
        currentMap = merged.map;
        writeLocalReadReceipts(chatId, currentMap);
        onData(currentMap);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        readChannelReady.add(chatId);
        void loadPeerRemote();
        const queued = pendingReadBroadcast.get(chatId);
        if (queued) {
          pendingReadBroadcast.delete(chatId);
          void channel.send({
            type: 'broadcast',
            event: 'read',
            payload: queued,
          });
        }
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        readChannelReady.delete(chatId);
      }
    });

  activeReadChannels.set(chatId, channel);

  return () => {
    active = false;
    window.clearInterval(poll);
    window.removeEventListener('folio-read-receipt-sync', onSync);
    readChannelReady.delete(chatId);
    pendingReadBroadcast.delete(chatId);
    if (activeReadChannels.get(chatId) === channel) {
      activeReadChannels.delete(chatId);
    }
    void supabase.removeChannel(channel);
  };
}

export async function markChatReadReceipt(params: {
  chatId: string;
  myUid: string;
  lastReadMessageId?: string;
}): Promise<void> {
  const { chatId, myUid, lastReadMessageId } = params;
  if (!chatId || !myUid) return;
  const receipt: ChatReadReceipt = {
    uid: myUid,
    lastReadMessageId,
    lastReadAt: Date.now(),
  };

  const merged = mergeReceipt(readLocalReadReceipts(chatId), receipt);
  if (merged.changed) {
    writeLocalReadReceipts(chatId, merged.map);
    emitLocalSync('folio-read-receipt-sync', { chatId });
  }

  const channel = activeReadChannels.get(chatId);
  if (channel && readChannelReady.has(chatId)) {
    void channel.send({
      type: 'broadcast',
      event: 'read',
      payload: receipt,
    });
  } else {
    pendingReadBroadcast.set(chatId, receipt);
  }

  try {
    const blob = new Blob([JSON.stringify(receipt)], { type: 'application/json' });
    await supabase.storage
      .from('chat-media')
      .upload(`${CHAT_READ_FOLDER}/${chatId}/${myUid}.json`, blob, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0',
      });
  } catch {
    // Graceful fallback if storage upload fails transiently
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
  }

  // Insert message before updating an existing chat thread summary so a failed insert
  // never leaves last_message_text / unread_count out of sync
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

  if (existingChat) {
    const nextUnreadCount = isSelfChat
      ? 0
      : existingChat.unread_by_uid === peer.uid
      ? Math.min(Number(existingChat.unread_count || 0) + 1, 10000)
      : 1;

    await supabase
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
  }

  emitLocalSync('folio-chat-sync', { chatId });
  return chatId;
}

// --- Public Reader Shelf Snapshot (Read / Saved Articles & Stats for Viewing Other Profiles) ---

export interface PublicReaderShelf {
  uid: string;
  read: HistoryArticleItem[];
  saved: SavedArticleItem[];
  followersCount: number;
  followingCount: number;
  updatedAt: number;
}

const READER_SHELF_CACHE_PREFIX = 'folio_reader_shelf_v1_';
const READER_PROFILES_FOLDER = 'reader-profiles';
let lastPublishedShelfSig = '';

export async function publishPublicReaderShelf(params: {
  uid: string;
  read: HistoryArticleItem[];
  saved: SavedArticleItem[];
  followersCount: number;
  followingCount: number;
}): Promise<void> {
  if (!params.uid) return;
  const trimmedRead = params.read.slice(0, 36).map((item) => ({
    title: item.title.slice(0, 200),
    language: (item.language || 'en').slice(0, 12),
    description: item.description ? item.description.slice(0, 240) : undefined,
    thumbnail: item.thumbnail ? item.thumbnail.slice(0, 500) : undefined,
    visitedAt: item.visitedAt || Date.now(),
  }));
  const trimmedSaved = params.saved.slice(0, 36).map((item) => ({
    title: item.title.slice(0, 200),
    language: (item.language || 'en').slice(0, 12),
    description: item.description ? item.description.slice(0, 240) : undefined,
    thumbnail: item.thumbnail ? item.thumbnail.slice(0, 500) : undefined,
    savedAt: item.savedAt || Date.now(),
  }));

  const payload: PublicReaderShelf = {
    uid: params.uid,
    read: trimmedRead,
    saved: trimmedSaved,
    followersCount: Math.max(0, params.followersCount),
    followingCount: Math.max(0, params.followingCount),
    updatedAt: Date.now(),
  };

  try {
    localStorage.setItem(`${READER_SHELF_CACHE_PREFIX}${params.uid}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }

  const sig = `${params.uid}|${trimmedRead.length}:${trimmedRead[0]?.title || ''}|${trimmedSaved.length}:${trimmedSaved[0]?.title || ''}|${payload.followersCount}:${payload.followingCount}`;
  if (sig === lastPublishedShelfSig) return;
  lastPublishedShelfSig = sig;

  try {
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    await supabase.storage
      .from('chat-media')
      .upload(`${READER_PROFILES_FOLDER}/${params.uid}/latest.json`, blob, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0',
      });
  } catch {
    // Graceful fallback if storage bucket unavailable
  }
}

export function readCachedPublicReaderShelf(uid: string): PublicReaderShelf | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${READER_SHELF_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicReaderShelf>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      uid,
      read: Array.isArray(parsed.read) ? parsed.read : [],
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      followersCount: Number(parsed.followersCount || 0),
      followingCount: Number(parsed.followingCount || 0),
      updatedAt: Number(parsed.updatedAt || 0),
    };
  } catch {
    return null;
  }
}

export async function fetchPublicReaderShelf(
  targetUid: string,
  myUid?: string
): Promise<PublicReaderShelf> {
  const cached = readCachedPublicReaderShelf(targetUid);
  let remoteShelf: PublicReaderShelf | null = null;

  try {
    const latestPath = `${READER_PROFILES_FOLDER}/${targetUid}/latest.json`;
    const { data: latestUrlData } = supabase.storage.from('chat-media').getPublicUrl(latestPath);
    if (latestUrlData?.publicUrl) {
      const sep = latestUrlData.publicUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${latestUrlData.publicUrl}${sep}t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        remoteShelf = (await res.json()) as PublicReaderShelf;
      }
    }

    if (!remoteShelf) {
      const { data: files, error } = await supabase.storage
        .from('chat-media')
        .list(`${READER_PROFILES_FOLDER}/${targetUid}`, {
          limit: 1,
          sortBy: { column: 'created_at', order: 'desc' },
        });

      const latestFile = !error && files && files.length > 0 ? files[0] : null;
      if (latestFile?.name) {
        const path = `${READER_PROFILES_FOLDER}/${targetUid}/${latestFile.name}`;
        const { data: urlData } = supabase.storage.from('chat-media').getPublicUrl(path);
        if (urlData?.publicUrl) {
          const sep = urlData.publicUrl.includes('?') ? '&' : '?';
          const res = await fetch(`${urlData.publicUrl}${sep}t=${Date.now()}`, {
            cache: 'no-store',
          });
          if (res.ok) {
            remoteShelf = (await res.json()) as PublicReaderShelf;
          }
        }
        if (!remoteShelf) {
          const { data: blob, error: dlErr } = await supabase.storage
            .from('chat-media')
            .download(path);
          if (!dlErr && blob) {
            remoteShelf = JSON.parse(await blob.text()) as PublicReaderShelf;
          }
        }
      }
    }
  } catch {
    // Fallback to cached & shared chat articles
  }

  const base: PublicReaderShelf = remoteShelf ||
    cached || {
      uid: targetUid,
      read: [],
      saved: [],
      followersCount: 0,
      followingCount: 0,
      updatedAt: 0,
    };

  // Merge any Wikipedia articles this user shared in 1:1 chat with viewer
  const mergedRead = [...(Array.isArray(base.read) ? base.read : [])];
  if (myUid && myUid !== targetUid) {
    try {
      const chatId = makeChatId(myUid, targetUid);
      const { data: sharedMsgs } = await supabase
        .from('messages')
        .select('article_title, article_lang, article_description, article_thumbnail, created_at')
        .eq('chat_id', chatId)
        .eq('sender_uid', targetUid)
        .eq('kind', 'article')
        .order('created_at', { ascending: false })
        .limit(24);

      for (const row of sharedMsgs || []) {
        const title = String(row.article_title || '').trim();
        const language = String(row.article_lang || 'en').trim() || 'en';
        if (!title) continue;
        if (!mergedRead.some((r) => r.title === title && r.language === language)) {
          mergedRead.push({
            title,
            language,
            description: row.article_description ? String(row.article_description) : undefined,
            thumbnail: row.article_thumbnail ? String(row.article_thumbnail) : undefined,
            visitedAt: toMillis(row.created_at),
          });
        }
      }
    } catch {
      // Ignore chat fetch errors
    }
  }

  const result: PublicReaderShelf = {
    uid: targetUid,
    read: mergedRead,
    saved: Array.isArray(base.saved) ? base.saved : [],
    followersCount: Math.max(0, Number(base.followersCount || 0)),
    followingCount: Math.max(0, Number(base.followingCount || 0)),
    updatedAt: Number(base.updatedAt || Date.now()),
  };

  try {
    localStorage.setItem(`${READER_SHELF_CACHE_PREFIX}${targetUid}`, JSON.stringify(result));
  } catch {
    // Ignore quota errors
  }

  return result;
}
