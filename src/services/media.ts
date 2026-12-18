import { supabase } from '../lib/supabase';

export type ChatMediaKind = 'image' | 'video';
export type MediaViewLimit = 1 | 2 | null;
export type MediaViewsMap = Record<string, number>;

export interface StoredChatMedia {
  id: string;
  kind: ChatMediaKind;
  mimeType: string;
  name: string;
  dataUrl: string;
  createdAt: number;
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

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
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
        const out = canvas.toDataURL('image/jpeg', 0.78);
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
  if (expectedKind === 'video' && file.size > 25 * 1024 * 1024) {
    throw new Error('Video must be under 25 MB.');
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
      if (!p.id || !p.dataUrl || (p.kind !== 'image' && p.kind !== 'video')) return;
      void saveChatMediaLocal({
        id: p.id,
        kind: p.kind,
        mimeType: p.mimeType || (p.kind === 'image' ? 'image/jpeg' : 'video/mp4'),
        name: p.name || (p.kind === 'image' ? 'Photo' : 'Video'),
        dataUrl: p.dataUrl,
        createdAt: p.createdAt || Date.now(),
      });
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
  attachment: PendingMediaAttachment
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
    const path = `${chatId}/${attachment.id}.${ext}`;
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
  mediaKind?: 'image' | 'video' | 'article';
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
      if (rawKind === 'image' || rawKind === 'video' || rawKind === 'article') {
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
    items.push({
      kind: match[1] as ChatMediaKind,
      mediaId: match[2],
      remoteUrl: match[3] || undefined,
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

export function formatMessagePreviewText(text: string, articleTitle?: string): string {
  const { body } = stripReplyPrefix(text);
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

