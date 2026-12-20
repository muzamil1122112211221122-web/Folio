import { supabase } from '../lib/supabase';
import { isSafeGiphyUrl } from './giphy';

export type ChatMediaKind = 'image' | 'video';
export type StoredMediaKind = ChatMediaKind | 'audio';
export type MediaViewLimit = 1 | 2 | null;
export type MediaViewsMap = Record<string, number>;

export interface StoredChatMedia {
  id: string;
  kind: StoredMediaKind;
  mimeType: string;
  name: string;
  dataUrl: string;
  durationSec?: number;
  peaks?: number[];
  createdAt: number;
}

export interface ParsedVoiceMessage {
  mediaId: string;
  durationSec: number;
  remoteUrl?: string;
  peaks?: number[];
}

export type CallLogMode = 'audio' | 'video';
export type CallLogStatusType = 'started' | 'ended' | 'missed' | 'declined' | 'busy' | 'failed';

export interface ParsedCallMessage {
  mode: CallLogMode;
  status: CallLogStatusType;
  startedAt: number;
  endedAt: number;
  durationSec: number;
}

export interface ParsedGifMessage {
  giphyId: string;
  url: string;
  aspectRatio: number;
  title?: string;
  cloudId?: string;
}

export interface PendingMediaAttachment {
  id: string;
  kind: ChatMediaKind;
  mimeType: string;
  name: string;
  dataUrl: string;
  file: File;
}

export interface ParsedChatMediaItem {
  kind: ChatMediaKind;
  mediaId: string;
  remoteUrl?: string;
}

export interface ParsedChatMediaBundle {
  items: ParsedChatMediaItem[];
  caption: string;
  viewLimit?: MediaViewLimit;
}

export interface ParsedChatMedia {
  kind: ChatMediaKind;
  mediaId: string;
  remoteUrl?: string;
  caption: string;
  viewLimit?: MediaViewLimit;
}

const DB_NAME = 'folio_chat_media_v1';
const STORE_NAME = 'media';
const MEMORY_CACHE = new Map<string, StoredChatMedia>();
const activeMediaChannels = new Map<string, ReturnType<typeof supabase.channel>>();

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        db.onclose = () => {
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });
  return cachedDbPromise;
}

export async function saveChatMediaLocal(item: StoredChatMedia): Promise<void> {
  MEMORY_CACHE.set(item.id, item);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('folio-media-sync', { detail: { mediaId: item.id } }));
  }
  const db = await openMediaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getChatMediaLocal(id: string): Promise<StoredChatMedia | null> {
  const cached = MEMORY_CACHE.get(id);
  if (cached) return cached;

  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        const res = (req.result as StoredChatMedia | undefined) ?? null;
        if (res) MEMORY_CACHE.set(id, res);
        resolve(res);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteChatMediaLocal(id: string): Promise<void> {
  if (!id) return;
  MEMORY_CACHE.delete(id);
  const db = await openMediaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function normalizeAudioMimeType(raw?: string | null): string {
  const base = (raw || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac') {
    return 'audio/mp4';
  }
  if (base === 'audio/ogg') return 'audio/ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/webm') return 'audio/webm';
  return 'audio/webm';
}

export function dataUrlToBlob(dataUrl: string, fallbackMime = 'audio/webm'): Blob | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const isBase64 = /;base64/i.test(header);
  const rawMime = header.split(';')[0].trim();
  const cleanMime = rawMime.startsWith('audio/')
    ? normalizeAudioMimeType(rawMime)
    : rawMime || fallbackMime;

  try {
    if (isBase64) {
      const binary = atob(body);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: cleanMime });
    }
    return new Blob([decodeURIComponent(body)], { type: cleanMime });
  } catch {
    return null;
  }
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function compressImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/gif' && file.size <= 1_200_000) {
      readFileAsDataUrl(file).then(resolve, reject);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1080;
        let w = img.naturalWidth || 800;
        let h = img.naturalHeight || 800;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          readFileAsDataUrl(file).then(resolve, reject);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const keepPng = file.type === 'image/png';
        const out = keepPng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.78);
        URL.revokeObjectURL(objectUrl);
        resolve(out);
      } catch {
        URL.revokeObjectURL(objectUrl);
        readFileAsDataUrl(file).then(resolve, reject);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      readFileAsDataUrl(file).then(resolve, reject);
    };
    img.src = objectUrl;
  });
}

export async function prepareMediaAttachment(
  file: File,
  expectedKind: ChatMediaKind
): Promise<PendingMediaAttachment> {
  if (expectedKind === 'image' && !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }
  if (expectedKind === 'video' && !file.type.startsWith('video/')) {
    throw new Error('Please choose a valid video file.');
  }
  if (expectedKind === 'video' && file.size > 15 * 1024 * 1024) {
    throw new Error('Video must be under 15 MB for smooth playback.');
  }

  const id = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const dataUrl =
    expectedKind === 'image'
      ? await compressImageDataUrl(file)
      : await readFileAsDataUrl(file);

  return {
    id,
    kind: expectedKind,
    mimeType: file.type || (expectedKind === 'image' ? 'image/jpeg' : 'video/mp4'),
    name: file.name || (expectedKind === 'image' ? 'Photo' : 'Video'),
    dataUrl,
    file,
  };
}

export function subscribeChatMedia(chatId: string): () => void {
  const channel = supabase
    .channel(`media_${chatId}`)
    .on('broadcast', { event: 'media_payload' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as Partial<StoredChatMedia>;
      if (
        !p.id ||
        !p.dataUrl ||
        (p.kind !== 'image' && p.kind !== 'video' && p.kind !== 'audio')
      ) {
        return;
      }
      const fallbackMime =
        p.kind === 'image' ? 'image/jpeg' : p.kind === 'video' ? 'video/mp4' : 'audio/webm';
      const fallbackName =
        p.kind === 'image' ? 'Photo' : p.kind === 'video' ? 'Video' : 'Voice message';
      void saveChatMediaLocal({
        id: p.id,
        kind: p.kind,
        mimeType: p.mimeType || fallbackMime,
        name: p.name || fallbackName,
        dataUrl: p.dataUrl,
        durationSec:
          typeof p.durationSec === 'number' && Number.isFinite(p.durationSec)
            ? p.durationSec
            : undefined,
        peaks: Array.isArray(p.peaks)
          ? p.peaks.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 48)
          : undefined,
        createdAt: p.createdAt || Date.now(),
      });
    })
    .on('broadcast', { event: 'media_deleted' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const ids = (payload as { ids?: unknown }).ids;
      if (!Array.isArray(ids)) return;
      for (const rawId of ids) {
        if (typeof rawId === 'string' && rawId) {
          void deleteChatMediaLocal(rawId);
        }
      }
    })
    .subscribe();

  activeMediaChannels.set(chatId, channel);

  return () => {
    if (activeMediaChannels.get(chatId) === channel) {
      activeMediaChannels.delete(chatId);
    }
    void supabase.removeChannel(channel);
  };
}

export async function persistAndShareMedia(
  chatId: string,
  attachment: PendingMediaAttachment,
  options?: { storagePathPrefix?: string }
): Promise<{ mediaId: string; remoteUrl?: string }> {
  const record: StoredChatMedia = {
    id: attachment.id,
    kind: attachment.kind,
    mimeType: attachment.mimeType,
    name: attachment.name,
    dataUrl: attachment.dataUrl,
    createdAt: Date.now(),
  };

  await saveChatMediaLocal(record);

  let remoteUrl: string | undefined;
  try {
    const ext =
      attachment.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '').slice(0, 6) ||
      (attachment.kind === 'image' ? 'jpg' : 'mp4');
    const path = options?.storagePathPrefix
      ? `${options.storagePathPrefix}_${attachment.id}.${ext}`
      : `${chatId}/${attachment.id}.${ext}`;
    const { error } = await supabase.storage.from('chat-media').upload(path, attachment.file, {
      contentType: attachment.mimeType,
      upsert: true,
    });
    if (!error) {
      const { data } = supabase.storage.from('chat-media').getPublicUrl(path);
      if (data?.publicUrl && data.publicUrl.length <= 450) {
        remoteUrl = data.publicUrl;
      }
    }
  } catch {
    // Storage bucket is optional; IndexedDB + realtime broadcast still delivers media
  }

  const channel = activeMediaChannels.get(chatId);
  if (channel && attachment.dataUrl.length <= 750_000) {
    void channel.send({
      type: 'broadcast',
      event: 'media_payload',
      payload: record,
    });
  }

  return { mediaId: attachment.id, remoteUrl };
}

export function formatVoiceDuration(rawSec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(rawSec) ? rawSec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function encodePeaksToken(peaks?: number[]): string {
  if (!peaks || peaks.length === 0) return '';
  return peaks
    .slice(0, 28)
    .map((n) => Math.max(1, Math.min(9, Math.round(n * 8) + 1)).toString())
    .join('');
}

function decodePeaksToken(token?: string): number[] | undefined {
  if (!token || !/^[1-9]{4,48}$/.test(token)) return undefined;
  return token.split('').map((ch) => (Number(ch) - 1) / 8);
}

export async function persistAndShareVoice(
  chatId: string,
  voice: {
    id: string;
    mimeType: string;
    durationSec: number;
    dataUrl: string;
    blob: Blob;
    peaks?: number[];
  },
  options?: { storagePathPrefix?: string; metaPathOverride?: string }
): Promise<{ mediaId: string; remoteUrl?: string }> {
  const cleanMime = normalizeAudioMimeType(voice.mimeType || voice.blob.type);
  const uploadBlob =
    voice.blob.type === cleanMime ? voice.blob : new Blob([voice.blob], { type: cleanMime });

  const record: StoredChatMedia = {
    id: voice.id,
    kind: 'audio',
    mimeType: cleanMime,
    name: `voice_${voice.id}`,
    dataUrl: voice.dataUrl,
    durationSec: voice.durationSec,
    peaks: voice.peaks,
    createdAt: Date.now(),
  };

  await saveChatMediaLocal(record);

  let remoteUrl: string | undefined;
  const ext = cleanMime.includes('mp4')
    ? 'm4a'
    : cleanMime.includes('ogg')
      ? 'ogg'
      : cleanMime.includes('wav')
        ? 'wav'
        : cleanMime.includes('mpeg')
          ? 'mp3'
          : 'webm';
  const binaryPath = options?.storagePathPrefix
    ? `${options.storagePathPrefix}_${voice.id}.${ext}`
    : `${chatId}/${voice.id}.${ext}`;
  const metaPath = options?.metaPathOverride || `${chatId}/voice_meta/${voice.id}.json`;

  const uploadBinary = async () => {
    try {
      const { error } = await supabase.storage.from('chat-media').upload(binaryPath, uploadBlob, {
        contentType: cleanMime,
        upsert: true,
      });
      if (!error) {
        const { data } = supabase.storage.from('chat-media').getPublicUrl(binaryPath);
        if (data?.publicUrl && data.publicUrl.length <= 450) {
          remoteUrl = data.publicUrl;
        }
      }
    } catch {
      // Binary audio upload may be filtered by bucket MIME settings; JSON backup below still persists
    }
  };

  const uploadJsonBackup = async () => {
    try {
      const jsonBlob = new Blob([JSON.stringify(record)], { type: 'application/json' });
      await supabase.storage.from('chat-media').upload(metaPath, jsonBlob, {
        contentType: 'application/json',
        upsert: true,
      });
    } catch {
      // Non-fatal fallback error
    }
  };

  await Promise.allSettled([uploadBinary(), uploadJsonBackup()]);

  const channel = activeMediaChannels.get(chatId);
  if (channel && voice.dataUrl.length <= 750_000) {
    void channel.send({
      type: 'broadcast',
      event: 'media_payload',
      payload: record,
    });
  }

  return { mediaId: voice.id, remoteUrl };
}

export async function fetchVoiceFromCloud(
  chatId: string,
  mediaId: string
): Promise<StoredChatMedia | null> {
  if (!chatId || !mediaId) return null;
  try {
    const metaPath = chatId.startsWith('grp_')
      ? `stories-feed/groups/${chatId}/voice_meta/${mediaId}.json`
      : `${chatId}/voice_meta/${mediaId}.json`;
    const { data } = supabase.storage.from('chat-media').getPublicUrl(metaPath);
    const url = data?.publicUrl;
    if (!url) return null;
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = (await res.json()) as Partial<StoredChatMedia>;
    if (!parsed || typeof parsed.dataUrl !== 'string' || !parsed.dataUrl.startsWith('data:')) {
      return null;
    }
    const cleanMime = normalizeAudioMimeType(parsed.mimeType);
    const record: StoredChatMedia = {
      id: mediaId,
      kind: 'audio',
      mimeType: cleanMime,
      name: parsed.name || `voice_${mediaId}`,
      dataUrl: parsed.dataUrl,
      durationSec:
        typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
          ? parsed.durationSec
          : undefined,
      peaks: Array.isArray(parsed.peaks) ? parsed.peaks : undefined,
      createdAt: parsed.createdAt || Date.now(),
    };
    await saveChatMediaLocal(record);
    return record;
  } catch {
    return null;
  }
}

export async function persistAndShareGif(
  chatId: string,
  gif: {
    giphyId: string;
    url: string;
    aspectRatio: number;
    title?: string;
  }
): Promise<{ cloudId?: string }> {
  if (!chatId || !isSafeGiphyUrl(gif.url)) return {};
  const cloudId = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `${chatId}/gif/${cloudId}.json`;
  try {
    const blob = new Blob(
      [
        JSON.stringify({
          id: cloudId,
          giphyId: gif.giphyId,
          url: gif.url,
          aspectRatio: gif.aspectRatio,
          title: gif.title || 'GIF',
          createdAt: Date.now(),
        }),
      ],
      { type: 'application/json' }
    );
    const { error } = await supabase.storage.from('chat-media').upload(path, blob, {
      contentType: 'application/json',
      upsert: true,
    });
    if (!error) return { cloudId };
  } catch {
    // Non-fatal GIF cloud manifest error
  }
  return {};
}

function extractStoragePathFromPublicUrl(publicUrl?: string): string | null {
  if (!publicUrl) return null;
  try {
    const marker = '/storage/v1/object/public/chat-media/';
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return null;
    const raw = publicUrl.slice(idx + marker.length).split('?')[0].split('#')[0];
    return raw ? decodeURIComponent(raw) : null;
  } catch {
    return null;
  }
}

export async function deleteMessageMediaFromCloud(
  chatId: string,
  messageText: string
): Promise<void> {
  if (!chatId || !messageText) return;

  const pathsToRemove = new Set<string>();
  const localIdsToRemove: string[] = [];

  const voice = parseVoiceMessageText(messageText);
  if (voice) {
    localIdsToRemove.push(voice.mediaId);
    pathsToRemove.add(`${chatId}/voice_meta/${voice.mediaId}.json`);
    for (const ext of ['webm', 'm4a', 'mp4', 'ogg', 'wav', 'mp3']) {
      pathsToRemove.add(`${chatId}/${voice.mediaId}.${ext}`);
    }
    const urlPath = extractStoragePathFromPublicUrl(voice.remoteUrl);
    if (urlPath) pathsToRemove.add(urlPath);
  }

  const gif = parseGifMessageText(messageText);
  if (gif?.cloudId) {
    pathsToRemove.add(`${chatId}/gif/${gif.cloudId}.json`);
  }

  const bundle = parseMediaMessageList(messageText);
  if (bundle) {
    for (const item of bundle.items) {
      localIdsToRemove.push(item.mediaId);
      const urlPath = extractStoragePathFromPublicUrl(item.remoteUrl);
      if (urlPath) pathsToRemove.add(urlPath);
      const exts = item.kind === 'video' ? ['mp4', 'mov', 'webm'] : ['jpg', 'jpeg', 'png', 'webp', 'gif'];
      for (const ext of exts) {
        pathsToRemove.add(`${chatId}/${item.mediaId}.${ext}`);
      }
    }
  }

  await Promise.allSettled(localIdsToRemove.map((id) => deleteChatMediaLocal(id)));

  if (localIdsToRemove.length > 0) {
    const channel = activeMediaChannels.get(chatId);
    if (channel) {
      void channel.send({
        type: 'broadcast',
        event: 'media_deleted',
        payload: { ids: localIdsToRemove },
      });
    }
  }

  if (pathsToRemove.size > 0) {
    try {
      await supabase.storage.from('chat-media').remove(Array.from(pathsToRemove));
    } catch {
      // Non-fatal storage cleanup error
    }
  }
}

export function encodeVoiceMessageText(params: {
  mediaId: string;
  durationSec: number;
  remoteUrl?: string;
  peaks?: number[];
  replyPrefix?: string;
}): string {
  const dur = Math.max(1, Math.min(600, Math.round(params.durationSec || 1)));
  const peaksTok = encodePeaksToken(params.peaks);
  const replyLine = params.replyPrefix ? `${params.replyPrefix}\n` : '';
  const urlPart = params.remoteUrl ? params.remoteUrl : '';
  const line = `[[folio:audio:${params.mediaId}|${dur}|${peaksTok}|${urlPart}]]`;
  return `${replyLine}${line}`.slice(0, 2000);
}

const VOICE_LINE_RE =
  /^\[\[folio:audio:([^|\]]+)\|(\d{1,4})(?:\|([1-9]*))?(?:\|([^\]]*))?\]\]$/;

export function parseVoiceMessageText(text: string): ParsedVoiceMessage | null {
  if (!text) return null;
  const { body } = stripReplyPrefix(text);
  const firstLine = body.trim().split('\n')[0]?.trim() || '';
  const match = firstLine.match(VOICE_LINE_RE);
  if (!match) return null;
  const durationSec = Math.max(1, Number.parseInt(match[2], 10) || 1);
  const peaks = decodePeaksToken(match[3]);
  const rawUrl = match[4]?.trim() || '';
  let safeRemoteUrl: string | undefined;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeRemoteUrl = parsed.toString();
      }
    } catch {
      safeRemoteUrl = undefined;
    }
  }
  return {
    mediaId: match[1],
    durationSec,
    peaks,
    remoteUrl: safeRemoteUrl,
  };
}

export function encodeGifMessageText(params: {
  giphyId: string;
  url: string;
  aspectRatio?: number;
  title?: string;
  cloudId?: string;
  replyPrefix?: string;
}): string {
  const cleanId = params.giphyId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'gif';
  const ratio = Number.isFinite(params.aspectRatio)
    ? Math.max(0.45, Math.min(2.6, Number(params.aspectRatio))).toFixed(2)
    : '1.33';
  const titlePart = encodeURIComponent((params.title || '').trim().slice(0, 60));
  const cloudPart = params.cloudId ? `|${params.cloudId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}` : '';
  const replyLine = params.replyPrefix ? `${params.replyPrefix}\n` : '';
  return `${replyLine}[[folio:gif:${cleanId}|${ratio}|${titlePart}|${params.url}${cloudPart}]]`.slice(0, 2000);
}

const GIF_LINE_RE =
  /^\[\[folio:gif:([^|\]]+)\|(\d+(?:\.\d+)?)\|([^|\]]*)\|([^|\]]+)(?:\|([^\]]+))?\]\]$/;

export function parseGifMessageText(text: string): ParsedGifMessage | null {
  if (!text) return null;
  const { body } = stripReplyPrefix(text);
  const firstLine = body.trim().split('\n')[0]?.trim() || '';
  const match = firstLine.match(GIF_LINE_RE);
  if (!match) return null;
  const url = match[4].trim();
  if (!isSafeGiphyUrl(url)) return null;
  const parsedRatio = Number.parseFloat(match[2]);
  const aspectRatio = Number.isFinite(parsedRatio)
    ? Math.max(0.45, Math.min(2.6, parsedRatio))
    : 1.33;
  let title: string | undefined;
  try {
    const decoded = decodeURIComponent(match[3] || '').trim();
    if (decoded) title = decoded;
  } catch {
    title = undefined;
  }
  const cloudId = match[5]?.trim() || undefined;
  return {
    giphyId: match[1],
    aspectRatio,
    title,
    url,
    cloudId,
  };
}

export function encodeMultiMediaMessageText(params: {
  items: ParsedChatMediaItem[];
  caption?: string;
  viewLimit?: MediaViewLimit;
  replyPrefix?: string;
}): string {
  const cleanCaption = (params.caption || '').trim();
  const replyLine = params.replyPrefix ? `${params.replyPrefix}\n` : '';
  const limitPrefix =
    params.viewLimit === 1 || params.viewLimit === 2
      ? `[[folio-limit:${params.viewLimit}]]\n`
      : '';
  const combinedPrefix = `${replyLine}${limitPrefix}`;
  const withRemoteLines = params.items.map((item) =>
    item.remoteUrl
      ? `[[folio:${item.kind}:${item.mediaId}|${item.remoteUrl}]]`
      : `[[folio:${item.kind}:${item.mediaId}]]`
  );
  const idOnlyLines = params.items.map((item) => `[[folio:${item.kind}:${item.mediaId}]]`);

  const maxHeaderLen = cleanCaption
    ? Math.max(360, 1980 - combinedPrefix.length - Math.min(cleanCaption.length, 1000))
    : 1995 - combinedPrefix.length;
  let header = withRemoteLines.join('\n');
  if (header.length > maxHeaderLen) {
    header = idOnlyLines.join('\n');
  }
  if (header.length > 1995 - combinedPrefix.length) {
    const budget = 1995 - combinedPrefix.length;
    const fitting: string[] = [];
    let len = 0;
    for (const line of idOnlyLines) {
      const nextLen = len + (fitting.length > 0 ? 1 : 0) + line.length;
      if (nextLen > budget) break;
      fitting.push(line);
      len = nextLen;
    }
    header = fitting.join('\n');
  }
  const fullHeader = `${combinedPrefix}${header}`;
  if (!cleanCaption) return fullHeader.slice(0, 2000);
  return `${fullHeader}\n${cleanCaption}`.slice(0, 2000);
}

export function encodeMediaMessageText(params: {
  kind: ChatMediaKind;
  mediaId: string;
  remoteUrl?: string;
  caption?: string;
  viewLimit?: MediaViewLimit;
}): string {
  return encodeMultiMediaMessageText({
    items: [{ kind: params.kind, mediaId: params.mediaId, remoteUrl: params.remoteUrl }],
    caption: params.caption,
    viewLimit: params.viewLimit,
  });
}

export interface ParsedReplyMeta {
  replyToId: string;
  senderName: string;
  snippet: string;
  mediaKind?: 'image' | 'video' | 'audio' | 'gif' | 'article';
  mediaRef?: string;
  viewLimit?: MediaViewLimit;
}

const REPLY_LINE_RE = /^\[\[folio-reply:([^|\]]*)\|([^|\]]*)\|([^|\]]*)(?:\|([^\]]*))?\]\]$/;
const LEGACY_REPLY_RE = /^↩ ([^\n]+)\n\n([\s\S]+)$/;

export function stripLeadingMediaEmoji(snippet: string): string {
  return snippet.replace(/^(?:📷|🎬|🖼️)\s*/u, '').trim();
}

export function encodeReplyPrefix(meta: ParsedReplyMeta): string {
  const idPart = encodeURIComponent(meta.replyToId.slice(0, 80));
  const namePart = encodeURIComponent(meta.senderName.slice(0, 48));
  const snippetPart = encodeURIComponent(stripLeadingMediaEmoji(meta.snippet).slice(0, 80));
  if (meta.mediaKind) {
    const refPart = encodeURIComponent((meta.mediaRef || '').slice(0, 180));
    const limPart = meta.viewLimit === 1 || meta.viewLimit === 2 ? String(meta.viewLimit) : '';
    const extraPart = encodeURIComponent(`${meta.mediaKind}~${refPart}~${limPart}`);
    return `[[folio-reply:${idPart}|${namePart}|${snippetPart}|${extraPart}]]`;
  }
  return `[[folio-reply:${idPart}|${namePart}|${snippetPart}]]`;
}

export function stripReplyPrefix(text: string): {
  reply: ParsedReplyMeta | null;
  body: string;
} {
  if (!text) return { reply: null, body: '' };
  const firstNl = text.indexOf('\n');
  const firstLine = (firstNl === -1 ? text : text.slice(0, firstNl)).trim();
  const match = firstLine.match(REPLY_LINE_RE);
  if (match) {
    const safeDecode = (val: string) => {
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    };
    let mediaKind: ParsedReplyMeta['mediaKind'];
    let mediaRef: string | undefined;
    let viewLimit: MediaViewLimit | undefined;
    if (match[4]) {
      const decodedExtra = safeDecode(match[4]);
      const [rawKind, rawRef, rawLim] = decodedExtra.split('~');
      if (
        rawKind === 'image' ||
        rawKind === 'video' ||
        rawKind === 'audio' ||
        rawKind === 'gif' ||
        rawKind === 'article'
      ) {
        mediaKind = rawKind;
      }
      if (rawRef) {
        mediaRef = safeDecode(rawRef);
      }
      if (rawLim === '1' || rawLim === '2') {
        viewLimit = Number(rawLim) as 1 | 2;
      }
    }
    return {
      reply: {
        replyToId: safeDecode(match[1]),
        senderName: safeDecode(match[2]),
        snippet: stripLeadingMediaEmoji(safeDecode(match[3])),
        mediaKind,
        mediaRef,
        viewLimit,
      },
      body: firstNl === -1 ? '' : text.slice(firstNl + 1),
    };
  }

  const legacy = text.match(LEGACY_REPLY_RE);
  if (legacy) {
    return {
      reply: {
        replyToId: '',
        senderName: '',
        snippet: stripLeadingMediaEmoji(legacy[1].trim()),
      },
      body: legacy[2],
    };
  }

  return { reply: null, body: text };
}

const LIMIT_LINE_RE = /^\[\[folio-limit:(1|2)\]\]$/;
const MEDIA_LINE_RE = /^\[\[folio:(image|video):([^|\]]+)(?:\|([^\]]+))?\]\]$/;

export function parseMediaMessageList(text: string): ParsedChatMediaBundle | null {
  if (!text) return null;
  const { body } = stripReplyPrefix(text);
  if (!body) return null;
  const lines = body.split('\n');
  let idx = 0;
  let viewLimit: MediaViewLimit = null;

  const limitMatch = lines[0]?.trim().match(LIMIT_LINE_RE);
  if (limitMatch) {
    viewLimit = Number(limitMatch[1]) as 1 | 2;
    idx = 1;
  }

  const items: ParsedChatMediaItem[] = [];
  while (idx < lines.length) {
    const match = lines[idx].trim().match(MEDIA_LINE_RE);
    if (!match) break;
    const rawRemote = match[3] || '';
    let safeRemote: string | undefined;
    if (rawRemote) {
      try {
        const parsed = new URL(rawRemote);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          safeRemote = parsed.toString();
        }
      } catch {
        safeRemote = undefined;
      }
    }
    items.push({
      kind: match[1] as ChatMediaKind,
      mediaId: match[2],
      remoteUrl: safeRemote,
    });
    idx += 1;
  }
  if (items.length === 0) return null;
  const caption = lines.slice(idx).join('\n').trim();
  return { items, caption, viewLimit };
}

export function parseMediaMessageText(text: string): ParsedChatMedia | null {
  const bundle = parseMediaMessageList(text);
  if (!bundle) return null;
  const first = bundle.items[0];
  return {
    kind: first.kind,
    mediaId: first.mediaId,
    remoteUrl: first.remoteUrl,
    caption: bundle.caption,
    viewLimit: bundle.viewLimit ?? null,
  };
}

export function formatCallDurationShort(rawSec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(rawSec) ? rawSec : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function encodeCallMessageText(params: {
  mode: CallLogMode;
  status: CallLogStatusType;
  startedAt: number;
  endedAt?: number;
  durationSec?: number;
}): string {
  const mode = params.mode === 'video' ? 'video' : 'audio';
  const status = params.status;
  const startedAt = Math.max(0, Math.round(params.startedAt || Date.now()));
  const endedAt = Math.max(0, Math.round(params.endedAt || 0));
  const durationSec = Math.max(0, Math.round(params.durationSec || 0));
  return `[[folio:call:${mode}|${status}|${startedAt}|${endedAt}|${durationSec}]]`;
}

const CALL_LINE_RE =
  /^\[\[folio:call:(audio|video)\|(started|ended|missed|declined|busy|failed)\|(\d+)\|(\d+)\|(\d+)\]\]$/;

export function parseCallMessageText(text: string): ParsedCallMessage | null {
  if (!text) return null;
  const { body } = stripReplyPrefix(text);
  const firstLine = body.trim().split('\n')[0]?.trim() || '';
  const match = firstLine.match(CALL_LINE_RE);
  if (!match) return null;
  return {
    mode: match[1] as CallLogMode,
    status: match[2] as CallLogStatusType,
    startedAt: Number.parseInt(match[3], 10) || 0,
    endedAt: Number.parseInt(match[4], 10) || 0,
    durationSec: Number.parseInt(match[5], 10) || 0,
  };
}

export function formatMessagePreviewText(text: string, articleTitle?: string): string {
  const { body } = stripReplyPrefix(text);
  const callLog = parseCallMessageText(body);
  if (callLog) {
    const label = callLog.mode === 'video' ? 'Video call' : 'Audio call';
    if (callLog.status === 'started') return `${label} started`;
    if (callLog.status === 'ended') {
      return callLog.durationSec > 0
        ? `${label} · ${formatCallDurationShort(callLog.durationSec)}`
        : `${label} ended`;
    }
    if (callLog.status === 'missed') return `Missed ${label.toLowerCase()}`;
    if (callLog.status === 'declined') return `Declined ${label.toLowerCase()}`;
    if (callLog.status === 'busy') return `${label} · Busy`;
    return `${label} failed`;
  }
  const voice = parseVoiceMessageText(body);
  if (voice) {
    return `Voice message (${formatVoiceDuration(voice.durationSec)})`;
  }
  const gif = parseGifMessageText(body);
  if (gif) {
    return gif.title && gif.title !== 'GIF' ? `GIF — ${gif.title}` : 'GIF';
  }
  const bundle = parseMediaMessageList(body);
  if (bundle) {
    const count = bundle.items.length;
    const allImages = bundle.items.every((i) => i.kind === 'image');
    const allVideos = bundle.items.every((i) => i.kind === 'video');
    let label: string;
    if (bundle.viewLimit === 1 || bundle.viewLimit === 2) {
      const prefix = bundle.viewLimit === 1 ? 'View-once' : '2×';
      if (count === 1) {
        label = bundle.items[0].kind === 'image' ? `${prefix} Photo` : `${prefix} Video`;
      } else if (allImages) {
        label = `${prefix} ${count} Photos`;
      } else if (allVideos) {
        label = `${prefix} ${count} Videos`;
      } else {
        label = `${prefix} ${count} Media`;
      }
    } else if (count === 1) {
      label = bundle.items[0].kind === 'image' ? 'Photo' : 'Video';
    } else if (allImages) {
      label = `${count} Photos`;
    } else if (allVideos) {
      label = `${count} Videos`;
    } else {
      label = `${count} Media`;
    }
    return bundle.caption ? `${label} — ${bundle.caption}` : label;
  }
  if (articleTitle) {
    return body ? `${articleTitle} — ${body}` : `Article: ${articleTitle}`;
  }
  return body;
}

function inferFileExtension(src: string, kind: ChatMediaKind): string {
  if (src.startsWith('data:')) {
    const mimeMatch = src.slice(5, 48).match(/^([a-z0-9/+.-]+);/i);
    const mime = mimeMatch?.[1]?.toLowerCase() || '';
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('quicktime') || mime.includes('mov')) return 'mov';
    if (mime.includes('mp4')) return 'mp4';
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  }
  const cleanUrl = src.split('?')[0].split('#')[0];
  const extMatch = cleanUrl.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch) return extMatch[1].toLowerCase();
  return kind === 'image' ? 'jpg' : 'mp4';
}

export async function saveMediaToDevice(
  src: string,
  kind: ChatMediaKind,
  suggestedName?: string
): Promise<boolean> {
  if (!src || typeof document === 'undefined') return false;

  const ext = inferFileExtension(src, kind);
  const safeBase = (suggestedName || `folio-${kind}-${Date.now()}`)
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const filename = `${safeBase || `folio-${kind}`}.${ext}`;

  const triggerDownload = (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      a.remove();
    }, 150);
  };

  if (src.startsWith('data:') || src.startsWith('blob:')) {
    triggerDownload(src);
    return true;
  }

  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error('Fetch failed');
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    triggerDownload(objUrl);
    window.setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    return true;
  } catch {
    triggerDownload(src);
    return true;
  }
}

const MEDIA_VIEWS_PREFIX = 'folio_media_views_v1_';

function mediaViewsStorageKey(chatId: string, uid: string): string {
  return `${MEDIA_VIEWS_PREFIX}${uid}_${chatId}`;
}

export function readMediaViewsMap(chatId: string, uid: string): MediaViewsMap {
  if (typeof window === 'undefined' || !chatId || !uid) return {};
  try {
    const raw = window.localStorage.getItem(mediaViewsStorageKey(chatId, uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: MediaViewsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = Math.floor(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function incrementMediaViewCount(
  chatId: string,
  uid: string,
  messageId: string
): number {
  if (!chatId || !uid || !messageId) return 0;
  const current = readMediaViewsMap(chatId, uid);
  const nextCount = (current[messageId] || 0) + 1;
  current[messageId] = nextCount;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(mediaViewsStorageKey(chatId, uid), JSON.stringify(current));
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(
      new CustomEvent('folio-media-view-sync', { detail: { chatId, uid } })
    );
  }
  return nextCount;
}

export function subscribeMediaViewCounts(
  chatId: string,
  uid: string,
  onData: (map: MediaViewsMap) => void
): () => void {
  onData(readMediaViewsMap(chatId, uid));
  if (typeof window === 'undefined') return () => {};

  const targetKey = mediaViewsStorageKey(chatId, uid);
  const onSync = (e: Event) => {
    const detail = (e as CustomEvent<{ chatId?: string; uid?: string }>).detail;
    if (!detail || (detail.chatId === chatId && detail.uid === uid)) {
      onData(readMediaViewsMap(chatId, uid));
    }
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === targetKey) {
      onData(readMediaViewsMap(chatId, uid));
    }
  };

  window.addEventListener('folio-media-view-sync', onSync);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('folio-media-view-sync', onSync);
    window.removeEventListener('storage', onStorage);
  };
}

