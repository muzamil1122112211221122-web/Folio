import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crown,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Search,
  Shield,
  ShieldOff,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  addGroupMembers,
  isGroupAdmin,
  isGroupOwner,
  leaveGroup,
  makeGroupAdmin,
  removeGroupAdmin,
  removeGroupMember,
  setGroupSendPermission,
  updateGroupInfo,
} from '../services/groups';
import { getHandleProfile, normalizeHandle, searchHandlesByPrefix } from '../services/social';
import type {
  GroupMember,
  GroupRecord,
  GroupSendPermission,
  HandleProfile,
  UserProfile,
} from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { UserAvatar } from './UserAvatar';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';

const SEND_PERMISSION_OPTIONS = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'admins', label: 'Only admins' },
] as const;

interface LiquidPillButtonProps {
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className: string;
  baseScale?: number;
  onClick: () => void;
  children: React.ReactNode;
}

function LiquidPillButton({
  disabled = false,
  ariaLabel,
  title,
  className,
  baseScale = 1.18,
  onClick,
  children,
}: LiquidPillButtonProps) {
  const hold = useLiquidHoldPhysics({
    baseScaleX: baseScale,
    baseScaleY: baseScale,
    maxStretchX: 0.42,
    maxStretchY: 0.42,
    holdDelayMs: 140,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 8,
    captureOnHold: true,
    liftShadow: false,
  });

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      {...hold.handlers}
      style={hold.style}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (hold.shouldSuppressClick()) return;
        onClick();
      }}
      className={`${className} folio-no-select select-none touch-none relative shrink-0 disabled:opacity-50 ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      {children}
    </button>
  );
}

interface GroupInfoModalProps {
  isOpen: boolean;
  group: GroupRecord;
  profile: UserProfile;
  suggestedPeers: HandleProfile[];
  onClose: () => void;
  onLeftGroup: () => void;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  isOpen,
  group,
  profile,
  suggestedPeers,
  onClose,
  onLeftGroup,
}) => {
  const amOwner = isGroupOwner(group, profile.uid);
  const amAdmin = isGroupAdmin(group, profile.uid);

  // All edits stay strictly local until the user closes the Group Info modal.
  const [editing, setEditing] = useState(false);
  const [editNameInput, setEditNameInput] = useState(group.name);
  const [editBioInput, setEditBioInput] = useState(group.bio);

  const [draftName, setDraftName] = useState(group.name);
  const [draftBio, setDraftBio] = useState(group.bio);
  const [draftAvatarFile, setDraftAvatarFile] = useState<File | null>(null);
  const [draftAvatarPreview, setDraftAvatarPreview] = useState<string>('');
  const [draftSendPermission, setDraftSendPermission] = useState<GroupSendPermission>(
    group.sendPermission
  );
  const [pendingAddPeers, setPendingAddPeers] = useState<Map<string, HandleProfile>>(
    () => new Map()
  );
  const [pendingRemovedUids, setPendingRemovedUids] = useState<Set<string>>(() => new Set());
  const [pendingRoleOverrides, setPendingRoleOverrides] = useState<
    Map<string, 'admin' | 'member'>
  >(() => new Map());

  const [savingOnClose, setSavingOnClose] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [directoryResults, setDirectoryResults] = useState<HandleProfile[]>([]);
  const [searching, setSearching] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const avatarPreviewUrlRef = useRef<string>('');
  const committingRef = useRef(false);
  const initKeyRef = useRef<string>('');

  const revokePreviewUrl = () => {
    if (avatarPreviewUrlRef.current) {
      URL.revokeObjectURL(avatarPreviewUrlRef.current);
      avatarPreviewUrlRef.current = '';
    }
  };

  useEffect(() => {
    if (!isOpen) {
      initKeyRef.current = '';
      revokePreviewUrl();
      return;
    }
    const key = group.groupId;
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    revokePreviewUrl();
    setEditing(false);
    setEditNameInput(group.name);
    setEditBioInput(group.bio);
    setDraftName(group.name);
    setDraftBio(group.bio);
    setDraftAvatarFile(null);
    setDraftAvatarPreview('');
    setDraftSendPermission(group.sendPermission);
    setPendingAddPeers(new Map());
    setPendingRemovedUids(new Set());
    setPendingRoleOverrides(new Map());
    setSavingOnClose(false);
    setLeaving(false);
    setAddMode(false);
    setAddSearch('');
    setError(null);
  }, [isOpen, group]);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !addMode) return;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const clean = normalizeHandle(addSearch);
        let results = await searchHandlesByPrefix(clean);
        if (clean.length >= 3 && !results.some((r) => r.handle === clean)) {
          const exact = await getHandleProfile(clean);
          if (exact) results = [exact, ...results];
        }
        if (!cancelled) setDirectoryResults(results);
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
  }, [isOpen, addMode, addSearch]);

  const effectiveMembers = useMemo(() => {
    const base: Array<GroupMember & { isPendingAdd?: boolean }> = [];
    for (const m of group.members) {
      if (pendingRemovedUids.has(m.uid)) continue;
      const roleOverride = pendingRoleOverrides.get(m.uid);
      base.push({
        ...m,
        role: m.role === 'owner' ? 'owner' : roleOverride || m.role,
      });
    }
    for (const peer of pendingAddPeers.values()) {
      if (pendingRemovedUids.has(peer.uid)) continue;
      const roleOverride = pendingRoleOverrides.get(peer.uid);
      base.push({
        uid: peer.uid,
        handle: peer.handle,
        displayName: peer.displayName,
        avatarColor: peer.avatarColor,
        avatarUrl: peer.avatarUrl || '',
        role: roleOverride || 'member',
        joinedAt: Date.now(),
        isPendingAdd: true,
      });
    }
    return base;
  }, [group.members, pendingAddPeers, pendingRemovedUids, pendingRoleOverrides]);

  const effectiveMemberUidSet = useMemo(
    () => new Set(effectiveMembers.map((m) => m.uid)),
    [effectiveMembers]
  );

  const addCandidates = useMemo(() => {
    const q = addSearch.trim().toLowerCase().replace(/^@+/, '');
    const map = new Map<string, HandleProfile>();
    for (const p of suggestedPeers) {
      if (!effectiveMemberUidSet.has(p.uid) && !map.has(p.uid)) map.set(p.uid, p);
    }
    for (const u of directoryResults) {
      if (!effectiveMemberUidSet.has(u.uid) && !map.has(u.uid)) map.set(u.uid, u);
    }
    const list = Array.from(map.values());
    if (!q) return list;
    return list.filter(
      (p) => p.handle.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q)
    );
  }, [suggestedPeers, directoryResults, effectiveMemberUidSet, addSearch]);

  const hasPendingChanges = useMemo(() => {
    const effectiveName = (editing ? editNameInput : draftName).trim();
    const effectiveBio = (editing ? editBioInput : draftBio).trim();
    if (effectiveName !== group.name.trim()) return true;
    if (effectiveBio !== group.bio.trim()) return true;
    if (draftAvatarFile) return true;
    if (draftSendPermission !== group.sendPermission) return true;
    if (pendingAddPeers.size > 0) return true;
    if (pendingRemovedUids.size > 0) return true;
    for (const [uid, nextRole] of pendingRoleOverrides.entries()) {
      const orig = group.members.find((m) => m.uid === uid);
      if (orig && orig.role !== 'owner' && orig.role !== nextRole) return true;
      if (!orig && pendingAddPeers.has(uid) && nextRole === 'admin') return true;
    }
    return false;
  }, [
    editing,
    editNameInput,
    editBioInput,
    draftName,
    draftBio,
    draftAvatarFile,
    draftSendPermission,
    pendingAddPeers,
    pendingRemovedUids,
    pendingRoleOverrides,
    group.name,
    group.bio,
    group.sendPermission,
    group.members,
  ]);

  const handleCloseAndCommit = useCallback(async () => {
    if (committingRef.current || leaving) return;

    const finalName = (editing ? editNameInput : draftName).trim();
    const finalBio = (editing ? editBioInput : draftBio).trim();

    if (amAdmin && !finalName) {
      setError('Group name cannot be empty.');
      return;
    }

    const infoChanged =
      amAdmin &&
      (finalName !== group.name.trim() ||
        finalBio !== group.bio.trim() ||
        Boolean(draftAvatarFile));
    const permChanged = amAdmin && draftSendPermission !== group.sendPermission;
    const origMemberMap = new Map(group.members.map((m) => [m.uid, m]));
    const peersToAdd = amAdmin
      ? Array.from(pendingAddPeers.values()).filter(
          (p) => !origMemberMap.has(p.uid) && !pendingRemovedUids.has(p.uid)
        )
      : [];
    const membersToRemove = amAdmin
      ? Array.from(pendingRemovedUids)
          .map((uid) => origMemberMap.get(uid))
          .filter((m): m is GroupMember => Boolean(m))
      : [];
    const rolesToChange: Array<{ member: GroupMember; nextRole: 'admin' | 'member' }> = [];
    if (amOwner) {
      for (const [uid, nextRole] of pendingRoleOverrides.entries()) {
        if (pendingRemovedUids.has(uid)) continue;
        const orig = origMemberMap.get(uid);
        if (orig && orig.role !== 'owner' && orig.role !== nextRole) {
          rolesToChange.push({ member: orig, nextRole });
        } else if (!orig && nextRole === 'admin') {
          const added = pendingAddPeers.get(uid);
          if (added) {
            rolesToChange.push({
              member: {
                uid: added.uid,
                handle: added.handle,
                displayName: added.displayName,
                avatarColor: added.avatarColor,
                avatarUrl: added.avatarUrl || '',
                role: 'member',
                joinedAt: Date.now(),
              },
              nextRole: 'admin',
            });
          }
        }
      }
    }

    if (
      !infoChanged &&
      !permChanged &&
      peersToAdd.length === 0 &&
      membersToRemove.length === 0 &&
      rolesToChange.length === 0
    ) {
      onClose();
      return;
    }

    committingRef.current = true;
    setSavingOnClose(true);
    setError(null);
    try {
      if (infoChanged) {
        await updateGroupInfo({
          me: profile,
          group,
          name: finalName,
          bio: finalBio,
          avatarFile: draftAvatarFile,
        });
      }
      if (permChanged) {
        await setGroupSendPermission({
          me: profile,
          group,
          sendPermission: draftSendPermission,
        });
      }
      if (peersToAdd.length > 0) {
        await addGroupMembers({ me: profile, group, newMembers: peersToAdd });
      }
      for (const target of membersToRemove) {
        await removeGroupMember({ me: profile, group, target });
      }
      for (const { member, nextRole } of rolesToChange) {
        if (nextRole === 'admin') {
          await makeGroupAdmin({ me: profile, group, target: member });
        } else {
          await removeGroupAdmin({ me: profile, group, target: member });
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save group changes.');
    } finally {
      committingRef.current = false;
      setSavingOnClose(false);
    }
  }, [
    amAdmin,
    amOwner,
    draftAvatarFile,
    draftBio,
    draftName,
    draftSendPermission,
    editBioInput,
    editNameInput,
    editing,
    group,
    leaving,
    onClose,
    pendingAddPeers,
    pendingRemovedUids,
    pendingRoleOverrides,
    profile,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void handleCloseAndCommit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleCloseAndCommit]);

  if (!isOpen) return null;

  const handleStageInfoEdit = () => {
    const clean = editNameInput.trim();
    if (!clean) {
      setError('Group name cannot be empty.');
      return;
    }
    setDraftName(clean);
    setDraftBio(editBioInput.trim());
    setEditing(false);
    setError(null);
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please pick a valid image for the group photo.');
      return;
    }
    revokePreviewUrl();
    const preview = URL.createObjectURL(file);
    avatarPreviewUrlRef.current = preview;
    setDraftAvatarFile(file);
    setDraftAvatarPreview(preview);
    setError(null);
  };

  const handleStagePermission = (nextPerm: GroupSendPermission) => {
    if (!amAdmin || draftSendPermission === nextPerm) return;
    setDraftSendPermission(nextPerm);
    setError(null);
  };

  const handleStageAddMember = (peer: HandleProfile) => {
    setPendingRemovedUids((prev) => {
      if (!prev.has(peer.uid)) return prev;
      const next = new Set(prev);
      next.delete(peer.uid);
      return next;
    });
    const existsInOrig = group.members.some((m) => m.uid === peer.uid);
    if (!existsInOrig) {
      setPendingAddPeers((prev) => {
        const next = new Map(prev);
        next.set(peer.uid, peer);
        return next;
      });
    }
    setError(null);
  };

  const handleStageRoleToggle = (m: GroupMember, nextRole: 'admin' | 'member') => {
    const orig = group.members.find((origM) => origM.uid === m.uid);
    setPendingRoleOverrides((prev) => {
      const next = new Map(prev);
      if (orig && orig.role === nextRole) {
        next.delete(m.uid);
      } else {
        next.set(m.uid, nextRole);
      }
      return next;
    });
    setError(null);
  };

  const handleStageRemoveMember = (m: GroupMember) => {
    if (pendingAddPeers.has(m.uid)) {
      setPendingAddPeers((prev) => {
        const next = new Map(prev);
        next.delete(m.uid);
        return next;
      });
      setPendingRoleOverrides((prev) => {
        if (!prev.has(m.uid)) return prev;
        const next = new Map(prev);
        next.delete(m.uid);
        return next;
      });
      return;
    }
    setPendingRemovedUids((prev) => {
      const next = new Set(prev);
      next.add(m.uid);
      return next;
    });
    setError(null);
  };

  const handleLeave = async () => {
    if (leaving || savingOnClose) return;
    setLeaving(true);
    setError(null);
    try {
      await leaveGroup({ me: profile, group });
      onLeftGroup();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not leave group.');
    } finally {
      setLeaving(false);
    }
  };

  const shownAvatarUrl = draftAvatarPreview || group.avatarUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Group info"
      onClick={() => void handleCloseAndCommit()}
      className="fixed inset-0 z-50 bg-black/30 dark:bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-folio-enter"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="folio-glass rounded-3xl w-full max-w-md max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-black/5 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-black dark:text-white">Group Info</h2>
            {hasPendingChanges && !savingOnClose && (
              <span className="folio-glass-pill px-2 py-0.5 rounded-full text-[10px] font-medium text-amber-800 dark:text-amber-200 whitespace-nowrap">
                Applies on close
              </span>
            )}
          </div>
          <LiquidPillButton
            disabled={savingOnClose || leaving}
            ariaLabel="Close group info"
            baseScale={1.24}
            onClick={() => void handleCloseAndCommit()}
            className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200"
          >
            {savingOnClose ? (
              <Loader2 className="w-4 h-4 animate-spin pointer-events-none" />
            ) : (
              <X className="w-4 h-4 pointer-events-none" />
            )}
          </LiquidPillButton>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {/* Group Avatar + Name + Bio */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="relative">
              <UserAvatar
                name={draftName || group.name}
                avatarColor={group.avatarColor}
                avatarUrl={shownAvatarUrl}
                allowEmptyAvatar
                className="w-20 h-20 ring-2 ring-black/10 dark:ring-white/15 shadow-lg"
                textClassName="text-2xl font-semibold"
              />
              {amAdmin && (
                <>
                  <LiquidPillButton
                    disabled={savingOnClose}
                    ariaLabel="Change group photo"
                    baseScale={1.24}
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-black text-white dark:bg-white dark:text-black shadow-md flex items-center justify-center"
                  >
                    <Camera className="w-3.5 h-3.5 pointer-events-none" />
                  </LiquidPillButton>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                </>
              )}
            </div>

            {editing ? (
              <div className="w-full space-y-2 pt-1">
                <input
                  type="text"
                  value={editNameInput}
                  onChange={(e) => setEditNameInput(e.target.value)}
                  maxLength={48}
                  placeholder="Group name"
                  className="folio-glass-subtle w-full rounded-full px-4 py-2 text-sm font-medium text-center text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
                <textarea
                  rows={2}
                  value={editBioInput}
                  onChange={(e) => setEditBioInput(e.target.value)}
                  maxLength={160}
                  placeholder="Group description / bio"
                  className="folio-glass-subtle w-full rounded-2xl px-4 py-2 text-xs text-center text-black dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
                <div className="flex items-center justify-center gap-2 pt-0.5">
                  <LiquidPillButton
                    baseScale={1.16}
                    onClick={() => {
                      setEditing(false);
                      setEditNameInput(draftName);
                      setEditBioInput(draftBio);
                    }}
                    className="folio-glass-pill px-4 py-1.5 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200"
                  >
                    Cancel
                  </LiquidPillButton>
                  <LiquidPillButton
                    baseScale={1.16}
                    onClick={handleStageInfoEdit}
                    className="folio-glass-yellow px-4 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1"
                  >
                    <Check className="w-3 h-3 pointer-events-none" />
                    <span className="pointer-events-none">Done</span>
                  </LiquidPillButton>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 max-w-full">
                <div className="flex items-center justify-center gap-1.5">
                  <div className="folio-glass-pill px-4 py-1.5 rounded-full flex items-center gap-2 max-w-full">
                    <h3 className="text-sm sm:text-base font-semibold text-black dark:text-white truncate">
                      {draftName}
                    </h3>
                  </div>
                  {amAdmin && (
                    <LiquidPillButton
                      ariaLabel="Edit group info"
                      baseScale={1.24}
                      onClick={() => {
                        setEditNameInput(draftName);
                        setEditBioInput(draftBio);
                        setEditing(true);
                      }}
                      className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200"
                    >
                      <Pencil className="w-3.5 h-3.5 pointer-events-none" />
                    </LiquidPillButton>
                  )}
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Group · {effectiveMembers.length}{' '}
                  {effectiveMembers.length === 1 ? 'member' : 'members'}
                </p>
                {draftBio && (
                  <p className="text-xs text-neutral-700 dark:text-neutral-300 max-w-xs mx-auto pt-0.5 leading-relaxed">
                    {draftBio}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Messaging Permissions (WhatsApp-style liquid glass pill toggle, deferred until close) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                <Lock className="w-3 h-3" />
                <span>Send messages</span>
              </div>
              {!amAdmin && (
                <span className="text-[10px] text-neutral-400">Admin only setting</span>
              )}
            </div>
            {amAdmin ? (
              <div className="flex justify-center">
                <DraggableSegmentedControl
                  ariaLabel="Who can send messages"
                  surfaceClassName="folio-glass-subtle w-full"
                  pillClassName="bg-black dark:bg-white shadow-sm"
                  activeTextClassName="text-white dark:text-black font-semibold"
                  inactiveTextClassName="text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white"
                  buttonClassName="flex-1 py-2 text-xs leading-none"
                  value={draftSendPermission}
                  onChange={handleStagePermission}
                  options={SEND_PERMISSION_OPTIONS}
                />
              </div>
            ) : (
              <div className="folio-glass-pill rounded-full px-4 py-2.5 text-xs font-medium text-neutral-800 dark:text-neutral-100 flex items-center justify-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
                <span>
                  {draftSendPermission === 'admins'
                    ? 'Only admins can send messages'
                    : 'Everyone can send messages'}
                </span>
              </div>
            )}
          </div>

          {error && (
            <p className="folio-glass-crimson rounded-full px-3.5 py-2 text-xs text-center text-red-700 dark:text-red-300">
              {error}
            </p>
          )}

          {/* Members List & Role Controls */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Members ({effectiveMembers.length})
              </p>
              {amAdmin && (
                <LiquidPillButton
                  baseScale={1.16}
                  onClick={() => setAddMode((v) => !v)}
                  className={`${
                    addMode
                      ? 'folio-glass-yellow text-black dark:text-white'
                      : 'folio-glass-pill text-neutral-800 dark:text-neutral-100'
                  } px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1`}
                >
                  <UserPlus className="w-3 h-3 pointer-events-none" />
                  <span className="pointer-events-none">{addMode ? 'Done' : 'Add'}</span>
                </LiquidPillButton>
              )}
            </div>

            {amAdmin && addMode && (
              <div className="folio-glass-subtle rounded-3xl p-2.5 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={addSearch}
                    onChange={(e) => setAddSearch(e.target.value)}
                    placeholder="Search people to add…"
                    className="folio-glass-pill w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none"
                  />
                  {searching && (
                    <Loader2 className="w-3 h-3 animate-spin text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {addCandidates.length === 0 ? (
                    <p className="text-[11px] text-neutral-500 text-center py-2">
                      No more users found.
                    </p>
                  ) : (
                    addCandidates.map((peer) => (
                      <div
                        key={peer.uid}
                        className="folio-glass-pill flex items-center justify-between gap-2 p-1.5 pr-2 rounded-full"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar
                            uid={peer.uid}
                            name={peer.displayName}
                            avatarColor={peer.avatarColor}
                            avatarUrl={peer.avatarUrl}
                            className="w-7 h-7 shrink-0"
                            textClassName="text-[10px] font-semibold"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-black dark:text-white truncate leading-tight">
                              {peer.displayName}
                            </p>
                            <p className="text-[10px] text-neutral-500 truncate">@{peer.handle}</p>
                          </div>
                        </div>
                        <LiquidPillButton
                          baseScale={1.16}
                          onClick={() => handleStageAddMember(peer)}
                          className="folio-glass-yellow px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1"
                        >
                          <span className="pointer-events-none">Add</span>
                        </LiquidPillButton>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {effectiveMembers.map((m) => {
                const isMe = m.uid === profile.uid;
                const canOwnerToggleAdmin = amOwner && !isMe && m.role !== 'owner';
                const canRemoveThisMember =
                  !isMe && m.role !== 'owner' && (amOwner || (amAdmin && m.role === 'member'));

                return (
                  <div
                    key={m.uid}
                    className="folio-glass-subtle p-1.5 pr-2.5 rounded-full flex items-center gap-2.5"
                  >
                    <UserAvatar
                      uid={m.uid}
                      name={m.displayName}
                      avatarColor={m.avatarColor}
                      avatarUrl={m.avatarUrl}
                      className="w-9 h-9 shrink-0"
                      textClassName="text-xs font-semibold"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-semibold text-black dark:text-white truncate leading-tight">
                          {isMe ? `${m.displayName} (You)` : m.displayName}
                        </p>
                        {m.role === 'owner' && (
                          <span className="folio-glass-amber inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-semibold text-amber-900 dark:text-amber-200">
                            <Crown className="w-2.5 h-2.5" />
                            Owner
                          </span>
                        )}
                        {m.role === 'admin' && (
                          <span className="folio-glass-pill inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-semibold text-neutral-800 dark:text-neutral-200">
                            <Shield className="w-2.5 h-2.5" />
                            Admin
                          </span>
                        )}
                        {m.isPendingAdd && (
                          <span className="folio-glass-yellow inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold">
                            New
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
                        @{m.handle}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canOwnerToggleAdmin && m.role === 'member' && (
                        <LiquidPillButton
                          title="Make admin"
                          ariaLabel={`Make ${m.displayName} admin`}
                          baseScale={1.16}
                          onClick={() => handleStageRoleToggle(m, 'admin')}
                          className="folio-glass-pill px-2.5 py-1.5 rounded-full text-[10px] font-semibold text-black dark:text-white flex items-center gap-1"
                        >
                          <Shield className="w-3 h-3 pointer-events-none" />
                          <span className="hidden sm:inline pointer-events-none">Make admin</span>
                        </LiquidPillButton>
                      )}
                      {canOwnerToggleAdmin && m.role === 'admin' && (
                        <LiquidPillButton
                          title="Remove admin"
                          ariaLabel={`Remove ${m.displayName} as admin`}
                          baseScale={1.16}
                          onClick={() => handleStageRoleToggle(m, 'member')}
                          className="folio-glass-amber px-2.5 py-1.5 rounded-full text-[10px] font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1"
                        >
                          <ShieldOff className="w-3 h-3 pointer-events-none" />
                          <span className="hidden sm:inline pointer-events-none">Dismiss</span>
                        </LiquidPillButton>
                      )}
                      {canRemoveThisMember && (
                        <LiquidPillButton
                          title="Remove from group"
                          ariaLabel={`Remove ${m.displayName}`}
                          baseScale={1.2}
                          onClick={() => handleStageRemoveMember(m)}
                          className="folio-glass-crimson w-7 h-7 rounded-full flex items-center justify-center text-red-600 dark:text-red-400"
                        >
                          <UserMinus className="w-3.5 h-3.5 pointer-events-none" />
                        </LiquidPillButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Leave Group */}
          <LiquidPillButton
            disabled={leaving || savingOnClose}
            baseScale={1.06}
            onClick={() => void handleLeave()}
            className="folio-glass-crimson w-full py-2.5 rounded-full text-xs font-semibold text-red-600 dark:text-red-400 flex items-center justify-center gap-2"
          >
            {leaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin pointer-events-none" />
            ) : (
              <LogOut className="w-3.5 h-3.5 pointer-events-none" />
            )}
            <span className="pointer-events-none">Leave group</span>
          </LiquidPillButton>
        </div>
      </div>
    </div>
  );
};
