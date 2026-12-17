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

export async function signUpWithHandlePassword(
  handle: string,
  password: string,
  metadata?: { displayName?: string; bio?: string; avatarColor?: string }
) {
  return supabase.auth.signUp({
    email: handleToAuthEmail(handle),
    password,
    options: {
      data: {
        handle: handle.trim().replace(/^@+/, '').toLowerCase(),
        display_name: metadata?.displayName || handle,
        bio: metadata?.bio || '',
        avatar_color: metadata?.avatarColor || '#111111',
      },
    },
  });
}

export async function signInWithHandlePassword(identifier: string, password: string) {
  return supabase.auth.signInWithPassword({
    email: identifierToAuthEmail(identifier),
    password,
  });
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
