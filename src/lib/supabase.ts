import { createClient } from '@supabase/supabase-js';
import schemaSql from '../../supabase/schema.sql?raw';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://oytmimfmqyzwnehtsvwj.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_xCvXlt4XfR0X8guTeTP-ew_6rIguMLv';

export const SUPABASE_PROJECT_REF = 'oytmimfmqyzwnehtsvwj';
export const SUPABASE_SQL_EDITOR_URL = `https://supabase.com/dashboard/project/${SUPABASE_PROJECT_REF}/sql/new`;
export const FOLIO_SUPABASE_SCHEMA_SQL = schemaSql;

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

export function handleToAuthEmail(rawHandle: string): string {
  const clean = rawHandle.trim().replace(/^@+/, '').toLowerCase();
  return `${clean}@folio.app`;
}

export function identifierToAuthEmail(rawIdentifier: string): string {
  const trimmed = rawIdentifier.trim().toLowerCase();
  if (trimmed.includes('@') && !trimmed.startsWith('@')) {
    const [, domain] = trimmed.split('@');
    if (domain && domain.includes('.')) {
      return trimmed;
    }
  }
  return handleToAuthEmail(trimmed);
}

export async function resolveLoginEmailForHandle(rawHandle: string): Promise<string | null> {
  const clean = rawHandle.trim().replace(/^@+/, '').toLowerCase();
  if (!clean) return null;
  const path = `handle-login/${clean}.json`;
  try {
    const { data: urlData } = supabase.storage.from('chat-media').getPublicUrl(path);
    if (urlData?.publicUrl) {
      const sep = urlData.publicUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${urlData.publicUrl}${sep}t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const parsed = (await res.json()) as { target?: string };
        if (parsed?.target && typeof parsed.target === 'string' && parsed.target.includes('@')) {
          return parsed.target.trim().toLowerCase();
        }
      }
    }
  } catch {
    // Fallback to direct handle email
  }
  return null;
}

export async function signUpWithHandlePassword(
  handle: string,
  password: string,
  metadata?: {
    displayName?: string;
    bio?: string;
    avatarColor?: string;
    avatarUrl?: string;
    pronouns?: string;
    gender?: string;
  }
) {
  const clean = handle.trim().replace(/^@+/, '').toLowerCase().slice(0, 24);
  const cleanDisplayName = (metadata?.displayName || clean).trim().slice(0, 16) || clean.slice(0, 16);
  return supabase.auth.signUp({
    email: handleToAuthEmail(clean),
    password,
    options: {
      data: {
        handle: clean,
        login_email: handleToAuthEmail(clean),
        display_name: cleanDisplayName,
        bio: metadata?.bio || '',
        avatar_color: metadata?.avatarColor || '#111111',
        avatar_url: metadata?.avatarUrl || '',
        pronouns: metadata?.pronouns || '',
        gender: metadata?.gender || '',
      },
    },
  });
}

export async function signInWithHandlePassword(identifier: string, password: string) {
  const primaryEmail = identifierToAuthEmail(identifier);
  const firstTry = await supabase.auth.signInWithPassword({
    email: primaryEmail,
    password,
  });

  if (!firstTry.error) return firstTry;

  const trimmed = identifier.trim().toLowerCase();
  const looksLikeHandle = !trimmed.includes('@') || trimmed.startsWith('@');
  if (looksLikeHandle) {
    const aliasEmail = await resolveLoginEmailForHandle(trimmed);
    if (aliasEmail && aliasEmail !== primaryEmail) {
      const retry = await supabase.auth.signInWithPassword({
        email: aliasEmail,
        password,
      });
      if (!retry.error) return retry;
    }
  }

  return firstTry;
}

export async function logOut() {
  await supabase.auth.signOut();
}

export function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}
