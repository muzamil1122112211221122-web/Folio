import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Loader2,
  MessageCircle,
  Phone,
  Sparkles,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type { CallMode } from '../services/calls';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  getHandleProfile,
  sendFriendRequest,
  unfollowUser,
} from '../services/social';
import type {
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  UserProfile,
} from '../types/social';

interface UserProfileModalProps {
  user: HandleProfile | null;
  me: UserProfile;
  onlineUids: Set<string>;
  activeStoryUids: Set<string>;
  followers: FollowEdgeItem[];
  following: FollowEdgeItem[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  onClose: () => void;
  onStartChat: (peer: HandleProfile) => void;
  onStartCall?: (peer: HandleProfile, mode: CallMode) => void;
  onViewStory: (authorUid: string) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  user,
  me,
  onlineUids,
  activeStoryUids,
  followers,
  following,
  incomingRequests,
  outgoingRequests,
  onClose,
  onStartChat,
  onStartCall,
  onViewStory,
}) => {
  const [hydratedUser, setHydratedUser] = useState<HandleProfile | null>(user);
  const [loadingBio, setLoadingBio] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setHydratedUser(user);
    setFeedback(null);
    if (!user) return;

    let cancelled = false;
    setLoadingBio(true);
    void getHandleProfile(user.handle)
      .then((fresh) => {
        if (!cancelled && fresh) {
          setHydratedUser(fresh);
        }
      })
      .catch(() => {
        // Keep initial user details
      })
      .finally(() => {
        if (!cancelled) setLoadingBio(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, onClose]);

  const target = hydratedUser || user;

  const relationship = useMemo(() => {
    if (!target) {
      return {
        isSelf: false,
        isFollowing: false,
        followsMe: false,
        incoming: undefined as FriendRequestItem | undefined,
        outgoing: undefined as FriendRequestItem | undefined,
      };
    }
    return {
      isSelf: target.uid === me.uid,
      isFollowing: following.some((f) => f.followingUid === target.uid),
      followsMe: followers.some((f) => f.followerUid === target.uid),
      incoming: incomingRequests.find((r) => r.fromUid === target.uid),
      outgoing: outgoingRequests.find((r) => r.toUid === target.uid),
    };
  }, [target, me.uid, following, followers, incomingRequests, outgoingRequests]);

  if (!target) return null;

  const isOnline = !relationship.isSelf && onlineUids.has(target.uid);
  const hasStory = activeStoryUids.has(target.uid);

  const runSocialAction = async (fn: () => Promise<void>, successMessage?: string) => {
    if (busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await fn();
      if (successMessage) setFeedback(successMessage);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update connection.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${target.displayName} profile`}
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 animate-folio-enter"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="folio-glass w-full max-w-md rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5 text-black dark:text-white"
      >
        {/* Top Row: Avatar (with optional story ring) + Close */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              disabled={!hasStory}
              onClick={() => {
                if (!hasStory) return;
                onViewStory(target.uid);
              }}
              aria-label={hasStory ? `View ${target.displayName}'s status` : target.displayName}
              className={`relative shrink-0 rounded-full transition-transform ${
                hasStory
                  ? 'p-[3px] bg-gradient-to-tr from-yellow-400 via-amber-400 to-yellow-500 shadow-[0_0_16px_rgba(250,204,21,0.38)] active:scale-95 cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              <div
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center text-white text-2xl font-semibold shadow-md ${
                  hasStory
                    ? 'ring-2 ring-white dark:ring-[#0B0B0B]'
                    : 'ring-2 ring-white/70 dark:ring-white/15'
                }`}
                style={{ backgroundColor: target.avatarColor }}
              >
                {target.displayName.slice(0, 1).toUpperCase()}
              </div>
              {isOnline && (
                <span
                  aria-label="Online"
                  className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                />
              )}
            </button>

            <div className="min-w-0 space-y-1">
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight truncate">
                {target.displayName}
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="folio-glass-pill inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-mono text-neutral-600 dark:text-neutral-300">
                  @{target.handle}
                </span>
                {isOnline && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-yellow-400/20 text-amber-800 dark:text-yellow-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-yellow-400" />
                    Online
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white shrink-0 active:scale-95 transition-transform"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bio */}
        <div className="folio-glass-subtle rounded-2xl px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              About
            </span>
            {loadingBio && <Loader2 className="w-3 h-3 animate-spin text-neutral-400" />}
          </div>
          <p className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-200 leading-relaxed">
            {target.bio?.trim() || 'Curious reader on Folio.'}
          </p>

          {!relationship.isSelf &&
            (relationship.isFollowing || relationship.followsMe || relationship.outgoing) && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {relationship.isFollowing && relationship.followsMe ? (
                  <span className="folio-glass-pill px-2.5 py-0.5 rounded-full text-[10px] font-medium text-neutral-700 dark:text-neutral-200">
                    Mutual friends
                  </span>
                ) : (
                  <>
                    {relationship.isFollowing && (
                      <span className="folio-glass-pill px-2.5 py-0.5 rounded-full text-[10px] font-medium text-neutral-700 dark:text-neutral-200">
                        Following
                      </span>
                    )}
                    {relationship.followsMe && (
                      <span className="folio-glass-pill px-2.5 py-0.5 rounded-full text-[10px] font-medium text-neutral-700 dark:text-neutral-200">
                        Follows you
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
        </div>

        {feedback && (
          <p className="text-xs text-center text-neutral-600 dark:text-neutral-300">{feedback}</p>
        )}

        {/* Primary Actions */}
        <div className="space-y-2">
          {hasStory && (
            <button
              type="button"
              onClick={() => onViewStory(target.uid)}
              className="folio-glass-yellow w-full py-2.5 px-4 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Sparkles className="w-4 h-4" />
              <span>View Status</span>
            </button>
          )}

          {!relationship.isSelf && (
            <div className="flex items-center gap-2">
              {relationship.incoming ? (
                <>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runSocialAction(
                        () => acceptFriendRequest(relationship.incoming!, me),
                        `Connected with @${target.handle}!`
                      )
                    }
                    className="flex-1 py-2.5 px-4 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runSocialAction(() => declineFriendRequest(relationship.incoming!, me))
                    }
                    className="folio-glass-pill py-2.5 px-4 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 active:scale-95 transition-all disabled:opacity-50"
                  >
                    Decline
                  </button>
                </>
              ) : relationship.isFollowing ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    void runSocialAction(
                      () => unfollowUser(me.uid, target.uid),
                      `Unfollowed @${target.handle}`
                    )
                  }
                  className="folio-glass-pill flex-1 py-2.5 px-4 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Unfollow</span>
                </button>
              ) : relationship.outgoing ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    void runSocialAction(
                      () => cancelFriendRequest(me.uid, target.uid),
                      `Cancelled request to @${target.handle}`
                    )
                  }
                  className="folio-glass-pill flex-1 py-2.5 px-4 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Requested</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    void runSocialAction(
                      () => sendFriendRequest(me, target),
                      `Friend request sent to @${target.handle}!`
                    )
                  }
                  className="flex-1 py-2.5 px-4 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Friend</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartChat(target);
                }}
                className="folio-glass-pill flex-1 py-2.5 px-4 rounded-full text-xs font-semibold text-black dark:text-white flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Message</span>
              </button>

              {onStartCall && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartCall(target, 'audio');
                    }}
                    aria-label={`Audio call ${target.displayName}`}
                    className="folio-glass-button w-10 h-10 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white shrink-0 active:scale-95 transition-transform"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartCall(target, 'video');
                    }}
                    aria-label={`Video call ${target.displayName}`}
                    className="folio-glass-button w-10 h-10 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white shrink-0 active:scale-95 transition-transform"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
