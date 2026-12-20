import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Loader2, Lock, Search, Users, X } from 'lucide-react';
import { createGroup } from '../services/groups';
import { getHandleProfile, normalizeHandle, searchHandlesByPrefix } from '../services/social';
import type { GroupRecord, GroupSendPermission, HandleProfile, UserProfile } from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { UserAvatar } from './UserAvatar';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';

const SEND_PERMISSION_OPTIONS = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'admins', label: 'Only admins' },
] as const;

interface MemberCandidatePillProps {
  peer: HandleProfile;
  isSelected: boolean;
  onToggle: () => void;
}

function MemberCandidatePill({ peer, isSelected, onToggle }: MemberCandidatePillProps) {
  const hold = useLiquidHoldPhysics({
    baseScaleX: 1.06,
    baseScaleY: 1.06,
    maxStretchX: 0.28,
    maxStretchY: 0.28,
    holdDelayMs: 140,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 8,
    captureOnHold: true,
    liftShadow: false,
  });

  return (
    <button
      type="button"
      {...hold.handlers}
      style={hold.style}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (hold.shouldSuppressClick()) return;
        onToggle();
      }}
      className={`${
        isSelected ? 'folio-glass-yellow' : 'folio-glass-subtle'
      } folio-no-select select-none touch-none relative w-full p-1.5 pr-3 rounded-full flex items-center gap-2.5 text-left transition-colors ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <UserAvatar
        uid={peer.uid}
        name={peer.displayName}
        avatarColor={peer.avatarColor}
        avatarUrl={peer.avatarUrl}
        className="w-8 h-8 shrink-0 pointer-events-none"
        textClassName="text-xs font-semibold"
      />
      <div className="min-w-0 flex-1 pointer-events-none">
        <p className="text-xs font-semibold text-black dark:text-white truncate leading-tight">
          {peer.displayName}
        </p>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
          @{peer.handle}
        </p>
      </div>
      <span
        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all pointer-events-none ${
          isSelected
            ? 'bg-black text-white dark:bg-white dark:text-black'
            : 'border border-black/20 dark:border-white/25'
        }`}
      >
        {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
      </span>
    </button>
  );
}

interface CreateGroupModalProps {
  isOpen: boolean;
  profile: UserProfile;
  suggestedPeers: HandleProfile[];
  onClose: () => void;
  onCreated: (group: GroupRecord) => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  isOpen,
  profile,
  suggestedPeers,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [sendPermission, setSendPermission] = useState<GroupSendPermission>('everyone');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string>('');
  const [memberSearch, setMemberSearch] = useState('');
  const [directoryResults, setDirectoryResults] = useState<HandleProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Map<string, HandleProfile>>(() => new Map());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const closeHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.5,
    maxStretchY: 0.5,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });
  const avatarHold = useLiquidHoldPhysics({
    baseScaleX: 1.14,
    baseScaleY: 1.14,
    maxStretchX: 0.42,
    maxStretchY: 0.42,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });
  const cancelHold = useLiquidHoldPhysics({
    baseScaleX: 1.16,
    baseScaleY: 1.16,
    maxStretchX: 0.4,
    maxStretchY: 0.4,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });
  const createHold = useLiquidHoldPhysics({
    baseScaleX: 1.16,
    baseScaleY: 1.16,
    maxStretchX: 0.44,
    maxStretchY: 0.44,
    holdDelayMs: 160,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    capturePointer: true,
  });

  useEffect(() => {
    if (!isOpen) return;
    // Ensure keyboard never stays open or pops up automatically when opening the modal
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setName('');
    setBio('');
    setSendPermission('everyone');
    setAvatarFile(null);
    setAvatarPreview('');
    setMemberSearch('');
    setSelectedMap(new Map());
    setError(null);
    setCreating(false);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const clean = normalizeHandle(memberSearch);
        let results = await searchHandlesByPrefix(clean);
        if (clean.length >= 3 && !results.some((r) => r.handle === clean)) {
          const exact = await getHandleProfile(clean);
          if (exact) results = [exact, ...results];
        }
        if (!cancelled) {
          setDirectoryResults(results.filter((u) => u.uid !== profile.uid));
        }
      } catch {
        if (!cancelled) setDirectoryResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, memberSearch, profile.uid]);

  const candidateList = useMemo(() => {
    const q = memberSearch.trim().toLowerCase().replace(/^@+/, '');
    const map = new Map<string, HandleProfile>();
    for (const p of suggestedPeers) {
      if (p.uid !== profile.uid && !map.has(p.uid)) map.set(p.uid, p);
    }
    for (const u of directoryResults) {
      if (u.uid !== profile.uid && !map.has(u.uid)) map.set(u.uid, u);
    }
    const list = Array.from(map.values());
    if (!q) return list;
    return list.filter(
      (p) => p.handle.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q)
    );
  }, [suggestedPeers, directoryResults, memberSearch, profile.uid]);

  if (!isOpen) return null;

  const toggleMember = (peer: HandleProfile) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(peer.uid)) {
        next.delete(peer.uid);
      } else {
        next.set(peer.uid, peer);
      }
      return next;
    });
  };

  const handleAvatarPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please pick a valid image for the group photo.');
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter a group name.');
      return;
    }
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const group = await createGroup({
        me: profile,
        name: cleanName,
        bio: bio.trim(),
        avatarFile,
        sendPermission,
        members: Array.from(selectedMap.values()),
      });
      onCreated(group);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setCreating(false);
    }
  };

  const selectedMembers = Array.from(selectedMap.values());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create new group"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/30 dark:bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-folio-enter"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="folio-glass rounded-3xl w-full max-w-md max-h-[86vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-black/5 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="folio-glass-pill w-7 h-7 rounded-full flex items-center justify-center">
              <Users className="w-3.5 h-3.5 text-black dark:text-white" />
            </div>
            <h2 className="text-sm font-semibold text-black dark:text-white">New Group</h2>
          </div>
          <button
            type="button"
            {...closeHold.handlers}
            onClick={() => {
              if (closeHold.shouldSuppressClick()) return;
              onClose();
            }}
            style={closeHold.style}
            aria-label="Close"
            className={`folio-glass-pill touch-none select-none w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 ${
              closeHold.lifting ? 'relative z-30' : 'relative z-10'
            }`}
          >
            <X className="w-4 h-4 pointer-events-none" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {/* Group Photo & Name */}
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              {...avatarHold.handlers}
              onClick={() => {
                if (avatarHold.shouldSuppressClick()) return;
                fileInputRef.current?.click();
              }}
              style={avatarHold.style}
              aria-label="Choose group photo"
              className={`folio-glass-pill touch-none select-none relative w-16 h-16 rounded-full shrink-0 overflow-hidden ring-2 ring-black/10 dark:ring-white/15 shadow-lg flex items-center justify-center group ${
                avatarHold.lifting ? 'z-30' : 'z-10'
              }`}
            >
              {avatarPreview ? (
                <img
                  src={avatarPreview}
                  alt="Group preview"
                  className="w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <Camera className="w-5 h-5 text-neutral-600 dark:text-neutral-200 pointer-events-none" />
              )}
              <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                <Camera className="w-4 h-4 text-white" />
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarPicked}
              className="hidden"
            />
            <div className="flex-1 min-w-0 space-y-1.5">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={48}
                placeholder="Group name"
                className="folio-glass-subtle w-full rounded-full px-4 py-2 text-sm font-medium text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={160}
                placeholder="Group description / bio (optional)"
                className="folio-glass-subtle w-full rounded-2xl px-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 resize-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
            </div>
          </div>

          {/* Messaging Permission (draggable liquid glass pill toggle) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              <Lock className="w-3 h-3" />
              <span>Who can send messages</span>
            </div>
            <div className="flex justify-center">
              <DraggableSegmentedControl
                ariaLabel="Who can send messages"
                surfaceClassName="folio-glass-subtle w-full"
                pillClassName="bg-black dark:bg-white shadow-sm"
                activeTextClassName="text-white dark:text-black font-semibold"
                inactiveTextClassName="text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white"
                buttonClassName="flex-1 py-2 text-xs leading-none"
                value={sendPermission}
                onChange={setSendPermission}
                options={SEND_PERMISSION_OPTIONS}
              />
            </div>
          </div>

          {/* Selected Members Chips */}
          {selectedMembers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedMembers.map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => toggleMember(m)}
                  className="folio-glass-pill pl-1 pr-2.5 py-1 rounded-full flex items-center gap-1.5 text-[11px] font-medium text-black dark:text-white active:scale-95 transition-transform"
                >
                  <UserAvatar
                    uid={m.uid}
                    name={m.displayName}
                    avatarColor={m.avatarColor}
                    avatarUrl={m.avatarUrl}
                    className="w-5 h-5"
                    textClassName="text-[9px] font-semibold"
                  />
                  <span className="truncate max-w-[100px]">{m.displayName}</span>
                  <X className="w-3 h-3 text-neutral-400" />
                </button>
              ))}
            </div>
          )}

          {/* Member Picker */}
          <div className="space-y-2">
            <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Add members ({selectedMembers.length})
            </p>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search friends or @handle…"
                className="folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
              {searching && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5 py-0.5">
              {candidateList.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-4">
                  No users found.
                </p>
              ) : (
                candidateList.map((peer) => (
                  <MemberCandidatePill
                    key={peer.uid}
                    peer={peer}
                    isSelected={selectedMap.has(peer.uid)}
                    onToggle={() => toggleMember(peer)}
                  />
                ))
              )}
            </div>
          </div>

          {error && (
            <p className="folio-glass-crimson rounded-full px-3.5 py-2 text-xs text-center text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-black/5 dark:border-white/10 flex items-center justify-end gap-2">
          <button
            type="button"
            {...cancelHold.handlers}
            onClick={() => {
              if (cancelHold.shouldSuppressClick()) return;
              onClose();
            }}
            style={cancelHold.style}
            className={`folio-glass-pill touch-none select-none px-4 py-2 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 ${
              cancelHold.lifting ? 'relative z-20' : ''
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={creating || !name.trim()}
            {...createHold.handlers}
            onClick={(e) => {
              if (createHold.shouldSuppressClick()) {
                e.preventDefault();
              }
            }}
            style={createHold.style}
            className={`touch-none select-none folio-glass-yellow px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 ${
              createHold.lifting ? 'relative z-20' : ''
            }`}
          >
            {creating && <Loader2 className="w-3.5 h-3.5 animate-spin pointer-events-none" />}
            <span className="pointer-events-none">Create Group</span>
          </button>
        </div>
      </form>
    </div>
  );
};
