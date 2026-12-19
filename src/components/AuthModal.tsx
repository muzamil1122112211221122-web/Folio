import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  AtSign,
  Check,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  FOLIO_SUPABASE_SCHEMA_SQL,
  isMissingSchemaError,
  logOut,
  signInWithHandlePassword,
  signUpWithHandlePassword,
  SUPABASE_SQL_EDITOR_URL,
} from '../lib/supabase';
import {
  AVATAR_COLORS,
  createHandleAccount,
  getHandleProfile,
  HANDLE_REGEX,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_HANDLE_LENGTH,
  MissingSchemaError,
  normalizeHandle,
  sanitizeHandleInput,
  updateAccountProfile,
} from '../services/social';
import type { UserProfile } from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { UserAvatar } from './UserAvatar';
import { BrandLogo } from './BrandLogo';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { playPaperClick } from '../utils/sound';

interface AuthModalProps {
  isOpen: boolean;
  requiredGate?: boolean;
  authUser: User | null;
  profile: UserProfile | null;
  missingSchema?: boolean;
  savedCount: number;
  soundEnabled: boolean;
  initialMode?: 'login' | 'signup';
  onClose: () => void;
  onBack?: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onRetrySchema?: () => Promise<void>;
}

function mapSupabaseAuthError(err: unknown): { message: string; isSchemaMissing: boolean } {
  if (err instanceof MissingSchemaError || isMissingSchemaError(err)) {
    return {
      isSchemaMissing: true,
      message: 'Supabase tables need to be created once via SQL Editor.',
    };
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();

  if (lower.includes('already registered') || lower.includes('already exists') || lower.includes('already taken')) {
    return {
      isSchemaMissing: false,
      message: 'That @handle is already registered. Switch to Log in and enter your password.',
    };
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return {
      isSchemaMissing: false,
      message: 'Incorrect @handle or password. Please check and try again.',
    };
  }
  if (lower.includes('at least 6')) {
    return {
      isSchemaMissing: false,
      message: 'Password must be at least 6 characters.',
    };
  }
  if (lower.includes('rate limit')) {
    return {
      isSchemaMissing: false,
      message: 'Too many attempts. Please wait a moment and try again.',
    };
  }
  return {
    isSchemaMissing: false,
    message: msg || 'Authentication could not be completed.',
  };
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  requiredGate = false,
  authUser,
  profile,
  missingSchema = false,
  savedCount,
  soundEnabled,
  initialMode = 'login',
  onClose,
  onBack,
  onProfileUpdated,
  onRetrySchema,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [handleInput, setHandleInput] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);

  const [checkingHandle, setCheckingHandle] = useState(false);
  const [handleAvailable, setHandleAvailable] = useState<boolean | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSqlSetup, setNeedsSqlSetup] = useState(missingSchema);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const backHold = useLiquidHoldPhysics({
    baseScaleX: 1.06,
    baseScaleY: 1.06,
    maxStretchX: 0.28,
    maxStretchY: 0.22,
    holdDelayMs: 90,
    capturePointer: true,
    liftShadow: true,
  });

  useEffect(() => {
    setNeedsSqlSetup(missingSchema);
  }, [missingSchema]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    if (profile) {
      setDisplayName(profile.displayName);
      setBio(profile.bio || '');
      setAvatarColor(profile.avatarColor || AVATAR_COLORS[0]);
      setHandleInput(profile.handle);
    } else if (authUser) {
      const meta = (authUser.user_metadata || {}) as Record<string, string | undefined>;
      const suggested = normalizeHandle(
        meta.handle ||
          (authUser.email?.split('@')[0] || 'reader').replace(/[^a-zA-Z0-9_]/g, '_')
      ).slice(0, MAX_HANDLE_LENGTH);
      setMode('signup');
      setHandleInput((prev) => prev || suggested);
      setDisplayName((prev) =>
        (prev || meta.display_name || suggested || 'Reader').slice(0, MAX_DISPLAY_NAME_LENGTH)
      );
      if (meta.avatar_color) setAvatarColor(meta.avatar_color);
      if (meta.bio) setBio(meta.bio);
    } else {
      setMode(initialMode);
    }
  }, [isOpen, authUser, profile, initialMode]);

  // Live @handle availability check during signup and profile completion
  useEffect(() => {
    const shouldCheck =
      isOpen && !profile && !needsSqlSetup && (Boolean(authUser) || mode === 'signup');
    if (!shouldCheck) {
      setHandleAvailable(null);
      setCheckingHandle(false);
      return;
    }
    const clean = normalizeHandle(handleInput);
    if (!HANDLE_REGEX.test(clean)) {
      setHandleAvailable(null);
      setCheckingHandle(false);
      return;
    }

    let cancelled = false;
    setCheckingHandle(true);
    const timer = window.setTimeout(async () => {
      try {
        const existing = await getHandleProfile(clean);
        if (cancelled) return;
        setHandleAvailable(!existing);
      } catch (err) {
        if (!cancelled) {
          if (err instanceof MissingSchemaError || isMissingSchemaError(err)) {
            setNeedsSqlSetup(true);
          }
          setHandleAvailable(null);
        }
      } finally {
        if (!cancelled) setCheckingHandle(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, isOpen, authUser, profile, needsSqlSetup, mode]);

  if (!isOpen) return null;

  const cleanHandle = normalizeHandle(handleInput);
  const handleValid = HANDLE_REGEX.test(cleanHandle);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(FOLIO_SUPABASE_SCHEMA_SQL);
      setSqlCopied(true);
      window.setTimeout(() => setSqlCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!handleInput.trim()) {
      setError('Enter your @handle.');
      return;
    }
    if (password.length < 6) {
      setError('Enter your password (at least 6 characters).');
      return;
    }

    setBusy(true);
    try {
      const { error: authErr } = await signInWithHandlePassword(handleInput, password);
      if (authErr) throw authErr;
      setPassword('');
      if (!requiredGate) {
        window.setTimeout(() => onClose(), 300);
      }
    } catch (err) {
      const mapped = mapSupabaseAuthError(err);
      setError(mapped.message);
      if (mapped.isSchemaMissing) setNeedsSqlSetup(true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!handleValid) {
      setError(`Choose a valid @handle (3–${MAX_HANDLE_LENGTH} lowercase letters, numbers, underscores (_), or dots (.)).`);
      return;
    }

    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Display name is required.');
      return;
    }
    if (trimmedName.length > MAX_DISPLAY_NAME_LENGTH) {
      setError(`Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`);
      return;
    }

    if (!authUser && password.length < 6) {
      setError('Create a password with at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      let activeUser = authUser;
      if (!activeUser) {
        const { data, error: signUpErr } = await signUpWithHandlePassword(cleanHandle, password, {
          displayName: trimmedName,
          bio,
          avatarColor,
        });
        if (signUpErr) throw signUpErr;
        activeUser = data.user;
      }

      if (!activeUser) {
        throw new Error('Could not start session. Please try again.');
      }

      const created = await createHandleAccount({
        uid: activeUser.id,
        email: activeUser.email || '',
        handle: cleanHandle,
        displayName: trimmedName,
        bio,
        avatarColor,
      });

      setPassword('');
      setNeedsSqlSetup(false);
      onProfileUpdated(created);
      setSuccessMsg(`Welcome to Blinga Pages, @${created.handle}!`);
      if (!requiredGate) {
        window.setTimeout(() => onClose(), 550);
      }
    } catch (err) {
      const mapped = mapSupabaseAuthError(err);
      if (mapped.isSchemaMissing) {
        setNeedsSqlSetup(true);
        setError(null);
      } else {
        setError(mapped.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRetryAfterSql = async () => {
    setBusy(true);
    setError(null);
    try {
      if (onRetrySchema) {
        await onRetrySchema();
      }
      if (authUser && handleValid) {
        const created = await createHandleAccount({
          uid: authUser.id,
          email: authUser.email || '',
          handle: cleanHandle,
          displayName: displayName.trim() || cleanHandle,
          bio,
          avatarColor,
        });
        setNeedsSqlSetup(false);
        onProfileUpdated(created);
      }
    } catch (err) {
      const mapped = mapSupabaseAuthError(err);
      if (mapped.isSchemaMissing) {
        setError('Tables are still missing — paste & run the SQL in Supabase SQL Editor first.');
      } else {
        setError(mapped.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const updated = await updateAccountProfile({
        uid: profile.uid,
        handle: profile.handle,
        previousHandle: profile.handle,
        displayName,
        bio,
        avatarColor,
        avatarUrl: profile.avatarUrl,
        pronouns: profile.pronouns,
        gender: profile.gender,
        email: profile.email,
        createdAt: profile.createdAt,
      });
      onProfileUpdated(updated);
      setSuccessMsg('Profile updated!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile changes. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await logOut();
      setNeedsSqlSetup(false);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        requiredGate
          ? 'min-h-screen w-full bg-white dark:bg-[#0B0B0B] flex flex-col items-center justify-center p-4 sm:p-6 animate-folio-enter'
          : 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 dark:bg-black/60 backdrop-blur-md animate-folio-enter'
      }
      role="dialog"
      aria-modal="true"
      aria-label="Blinga Pages Account"
      onClick={requiredGate ? undefined : onClose}
    >
      {requiredGate && (
        <div className="relative z-10 mb-7 w-full max-w-md flex items-center justify-between gap-4">
          {onBack && !authUser ? (
            <button
              type="button"
              style={backHold.style}
              {...backHold.handlers}
              onClick={(e) => {
                if (backHold.shouldSuppressClick()) {
                  e.preventDefault();
                  return;
                }
                playPaperClick(soundEnabled);
                onBack();
              }}
              aria-label="Back to welcome page"
              className="folio-glass-button touch-none select-none inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
          ) : (
            <span className="w-16" aria-hidden="true" />
          )}

          <div className="flex items-center gap-2.5 text-black dark:text-white">
            <BrandLogo size={28} />
            <span className="text-xl font-semibold tracking-tight whitespace-nowrap">Blinga Pages</span>
          </div>

          <span className="w-16" aria-hidden="true" />
        </div>
      )}

      <div
        className={`folio-glass w-full max-w-md rounded-3xl p-6 sm:p-7 space-y-5 relative ${
          requiredGate ? '' : 'shadow-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {!requiredGate && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account window"
            className="folio-glass-pill absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white active:scale-95 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Signed-in & Profile Complete */}
        {profile ? (
          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="flex items-center gap-3.5 pr-8">
              <UserAvatar
                uid={profile.uid}
                name={profile.displayName}
                avatarColor={avatarColor}
                avatarUrl={profile.avatarUrl}
                className="w-12 h-12"
                textClassName="text-lg font-semibold"
              />
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight text-black dark:text-white truncate">
                  {profile.displayName}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  @{profile.handle} · {savedCount} saved
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Display name
                  </label>
                  <span className="text-[11px] tabular-nums text-neutral-400">
                    {displayName.length}/{MAX_DISPLAY_NAME_LENGTH}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, MAX_DISPLAY_NAME_LENGTH))}
                  className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                  Bio
                </label>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Curious reader on Blinga Pages."
                  className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2 text-sm text-black dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5">
                  Avatar accent
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {AVATAR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAvatarColor(color)}
                      aria-label={`Select color ${color}`}
                      className={`w-7 h-7 rounded-full transition-transform active:scale-95 ${
                        avatarColor === color
                          ? 'ring-2 ring-offset-2 ring-black dark:ring-white dark:ring-offset-neutral-900 scale-110'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            {successMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {successMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="folio-glass-pill inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white active:scale-95 transition-all"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log out</span>
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save profile</span>
              </button>
            </div>
          </form>
        ) : needsSqlSetup ? (
          /* One-Time Supabase Table Setup Card */
          <div className="space-y-4">
            <div className="folio-glass-pill w-11 h-11 rounded-full flex items-center justify-center text-black dark:text-white">
              <Database className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold tracking-tight text-black dark:text-white">
                Initialize Supabase tables once
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Your account is connected to Supabase. Copy the SQL schema below, run it once in your Supabase SQL Editor, and then tap Continue.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleCopySql}
                className="folio-glass-pill w-full py-2.5 px-4 rounded-full text-xs font-medium text-black dark:text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                {sqlCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{sqlCopied ? 'Copied SQL schema!' : '1. Copy SQL schema'}</span>
              </button>

              <a
                href={SUPABASE_SQL_EDITOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="folio-glass-pill w-full py-2.5 px-4 rounded-full text-xs font-medium text-black dark:text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <span>2. Open Supabase SQL Editor</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

            <div className="flex items-center justify-between gap-2 pt-1">
              {authUser ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-xs text-neutral-500 hover:text-black dark:hover:text-white"
                >
                  Sign out
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={handleRetryAfterSql}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>3. I ran the SQL · Continue</span>
              </button>
            </div>
          </div>
        ) : authUser ? (
          /* Signed in via Supabase Auth -> Complete @handle Profile */
          <form onSubmit={handleCreateAccount} className="space-y-4">
            <div className="space-y-1 pr-8">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Finish creating your account
              </p>
              <h2 className="text-xl font-semibold tracking-tight text-black dark:text-white">
                Claim your @handle
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Friends can search your @handle to chat and share Wikipedia articles with you.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Handle
                  </label>
                  <span className="text-[11px] tabular-nums text-neutral-400">
                    {handleInput.length}/{MAX_HANDLE_LENGTH}
                  </span>
                </div>
                <div className="relative">
                  <AtSign className="w-4 h-4 text-black dark:text-white absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={handleInput}
                    onChange={(e) => setHandleInput(sanitizeHandleInput(e.target.value))}
                    placeholder="your.handle_1"
                    maxLength={MAX_HANDLE_LENGTH}
                    className="folio-glass-subtle w-full rounded-full pl-9 pr-10 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                  />
                  {checkingHandle && (
                    <Loader2 className="w-4 h-4 animate-spin text-black/60 dark:text-white/60 absolute right-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                  )}
                </div>
                {handleInput && (
                  <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                    {!handleValid
                      ? `Use 3–${MAX_HANDLE_LENGTH} lowercase letters, numbers, underscores (_), or dots (.).`
                      : handleAvailable === true
                      ? `@${cleanHandle} is available!`
                      : handleAvailable === false
                      ? `@${cleanHandle} is already taken.`
                      : 'Checking availability…'}
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Display name
                  </label>
                  <span className="text-[11px] tabular-nums text-neutral-400">
                    {displayName.length}/{MAX_DISPLAY_NAME_LENGTH}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, MAX_DISPLAY_NAME_LENGTH))}
                  placeholder="How friends see you"
                  className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                  Short bio (optional)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Space, history, & strange rabbit holes"
                  className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAvatarColor(color)}
                    className={`w-6 h-6 rounded-full transition-transform active:scale-95 ${
                      avatarColor === color
                        ? 'ring-2 ring-offset-2 ring-black dark:ring-white dark:ring-offset-neutral-900 scale-110'
                        : 'opacity-80'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            {successMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {successMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleSignOut}
                className="text-xs text-neutral-500 hover:text-black dark:hover:text-white"
              >
                Use another account
              </button>
              <button
                type="submit"
                disabled={busy || !handleValid || handleAvailable === false}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-45"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create @{cleanHandle || 'handle'}</span>
              </button>
            </div>
          </form>
        ) : (
          /* Signed Out -> Pure In-App Supabase @handle + Password Login & Create Account */
          <div className="space-y-4">
            <div className="space-y-1 pr-8">
              <h2 className="text-xl font-semibold tracking-tight text-black dark:text-white">
                {mode === 'login' ? 'Log in to Blinga Pages' : 'Create a Blinga Pages account'}
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Sign up, follow friends, and chat in-app using your @handle!
              </p>
            </div>

            {/* Draggable Segmented Pill Switcher */}
            <DraggableSegmentedControl<'login' | 'signup'>
              ariaLabel="Account mode"
              equalWidth
              soundEnabled={soundEnabled}
              surfaceClassName="folio-glass-subtle"
              pillClassName="bg-black dark:bg-white shadow-sm"
              activeTextClassName="text-white dark:text-black font-semibold"
              inactiveTextClassName="text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white"
              buttonClassName="py-2 text-xs"
              value={mode}
              onChange={(nextMode) => {
                setMode(nextMode);
                setError(null);
              }}
              options={[
                { id: 'login', label: 'Log in' },
                { id: 'signup', label: 'Create account' },
              ]}
            />

            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                    @handle
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-black dark:text-white absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                    <input
                      type="text"
                      required
                      maxLength={MAX_HANDLE_LENGTH}
                      autoComplete="username"
                      value={handleInput}
                      onChange={(e) => setHandleInput(sanitizeHandleInput(e.target.value))}
                      placeholder="your.handle"
                      className="folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-black dark:text-white absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="folio-glass-subtle w-full rounded-full pl-9 pr-10 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 z-10 text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

                <button
                  type="submit"
                  disabled={busy || !handleInput.trim() || password.length < 6}
                  className="w-full py-3 px-4 rounded-full bg-black text-white dark:bg-white dark:text-black text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-45"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <UserCheck className="w-4 h-4" />
                  )}
                  <span>{handleValid ? `Log in as @${cleanHandle}` : 'Log in'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleCreateAccount} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Choose @handle
                    </label>
                    <span className="text-[11px] tabular-nums text-neutral-400">
                      {handleInput.length}/{MAX_HANDLE_LENGTH}
                    </span>
                  </div>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-black dark:text-white absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={handleInput}
                      onChange={(e) => setHandleInput(sanitizeHandleInput(e.target.value))}
                      placeholder="alex.reads_1"
                      maxLength={MAX_HANDLE_LENGTH}
                      className="folio-glass-subtle w-full rounded-full pl-9 pr-10 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                    />
                    {checkingHandle && (
                      <Loader2 className="w-4 h-4 animate-spin text-black/60 dark:text-white/60 absolute right-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                    {!handleInput ? (
                      `Unique · 3–${MAX_HANDLE_LENGTH} chars (a–z, 0–9, _ & .)`
                    ) : !handleValid ? (
                      `Use 3–${MAX_HANDLE_LENGTH} lowercase letters, numbers, _ & . only.`
                    ) : handleAvailable === true ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        @{cleanHandle} is available!
                      </span>
                    ) : handleAvailable === false ? (
                      <span className="text-red-600 dark:text-red-400">
                        @{cleanHandle} is already taken.
                      </span>
                    ) : (
                      `Unique · 3–${MAX_HANDLE_LENGTH} chars (a–z, 0–9, _ & .)`
                    )}
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Display name
                    </label>
                    <span className="text-[11px] tabular-nums text-neutral-400">
                      {displayName.length}/{MAX_DISPLAY_NAME_LENGTH}
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={MAX_DISPLAY_NAME_LENGTH}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value.slice(0, MAX_DISPLAY_NAME_LENGTH))}
                    placeholder="Alex"
                    className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-black dark:text-white absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="folio-glass-subtle w-full rounded-full pl-9 pr-10 py-2.5 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 z-10 text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  {AVATAR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAvatarColor(color)}
                      aria-label={`Select color ${color}`}
                      className={`w-5 h-5 rounded-full transition-transform active:scale-95 ${
                        avatarColor === color
                          ? 'ring-2 ring-offset-2 ring-black dark:ring-white dark:ring-offset-neutral-900 scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>

                {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

                <button
                  type="submit"
                  disabled={
                    busy ||
                    !handleValid ||
                    handleAvailable === false ||
                    !displayName.trim() ||
                    password.length < 6
                  }
                  className="w-full py-3 px-4 rounded-full bg-black text-white dark:bg-white dark:text-black text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-45"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>{handleValid ? `Create @${cleanHandle}` : 'Create account'}</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
