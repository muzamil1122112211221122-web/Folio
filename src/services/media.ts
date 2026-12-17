import { supabase } from '../lib/supabase';

export type ChatMediaKind = 'image' | 'video';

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
}

export interface ParsedChatMedia {
  kind: ChatMediaKind;
  mediaId: string;
  remoteUrl?: string;
  caption: string;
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
}): string {
  const cleanCaption = (params.caption || '').trim();
  const withRemoteLines = params.items.map((item) =>
    item.remoteUrl
      ? `[[folio:${item.kind}:${item.mediaId}|${item.remoteUrl}]]`
      : `[[folio:${item.kind}:${item.mediaId}]]`
  );
  const idOnlyLines = params.items.map((item) => `[[folio:${item.kind}:${item.mediaId}]]`);

  const maxHeaderLen = cleanCaption
    ? Math.max(400, 1980 - Math.min(cleanCaption.length, 1000))
    : 1995;
  let header = withRemoteLines.join('\n');
  if (header.length > maxHeaderLen) {
    header = idOnlyLines.join('\n');
  }
  if (header.length > 1995) {
    const fitting: string[] = [];
    let len = 0;
    for (const line of idOnlyLines) {
      const nextLen = len + (fitting.length > 0 ? 1 : 0) + line.length;
      if (nextLen > 1995) break;
      fitting.push(line);
      len = nextLen;
    }
    header = fitting.join('\n');
  }
  if (!cleanCaption) return header.slice(0, 2000);
  return `${header}\n${cleanCaption}`.slice(0, 2000);
}

export function encodeMediaMessageText(params: {
  kind: ChatMediaKind;
  mediaId: string;
  remoteUrl?: string;
  caption?: string;
}): string {
  return encodeMultiMediaMessageText({
    items: [{ kind: params.kind, mediaId: params.mediaId, remoteUrl: params.remoteUrl }],
    caption: params.caption,
  });
}

const MEDIA_LINE_RE = /^\[\[folio:(image|video):([^|\]]+)(?:\|([^\]]+))?\]\]$/;

export function parseMediaMessageList(text: string): ParsedChatMediaBundle | null {
  if (!text) return null;
  const lines = text.split('\n');
  const items: ParsedChatMediaItem[] = [];
  let idx = 0;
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
  return { items, caption };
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
  };
}

export function formatMessagePreviewText(text: string, articleTitle?: string): string {
  const bundle = parseMediaMessageList(text);
  if (bundle) {
    const count = bundle.items.length;
    let label: string;
    if (count === 1) {
      label = bundle.items[0].kind === 'image' ? '📷 Photo' : '🎬 Video';
    } else {
      const allImages = bundle.items.every((i) => i.kind === 'image');
      const allVideos = bundle.items.every((i) => i.kind === 'video');
      if (allImages) {
        label = `📷 ${count} Photos`;
      } else if (allVideos) {
        label = `🎬 ${count} Videos`;
      } else {
        label = `🖼️ ${count} Media`;
      }
    }
    return bundle.caption ? `${label} — ${bundle.caption}` : label;
  }
  if (articleTitle) {
    return text ? `${articleTitle} — ${text}` : `Shared article: ${articleTitle}`;
  }
  return text;
}
