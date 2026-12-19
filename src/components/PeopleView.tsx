import React, { useEffect, useMemo, useState } from 'react';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { UserAvatar } from './UserAvatar';
import {
  AtSign,
  Check,
  Clock,
  Loader2,
  MessageCircle,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  followUserDirect,
  normalizeHandle,
  removeFollower,
  searchHandlesByPrefix,
  sendFriendRequest,
  unfollowUser,
} from '../services/social';
import { useOnlineUsers } from '../services/presence';
import { useActiveStoryAuthorUids, useUnviewedStoryAuthorUids } from '../services/stories';
import type {
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  UserProfile,
} from '../types/social';

type PeopleTab = 'search' | 'requests' | 'followers' | 'following';

interface PeopleViewProps {
  profile: UserProfile | null;
  hasFirebaseAuth: boolean;
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  followers: FollowEdgeItem[];
  following: FollowEdgeItem[];
  soundEnabled: boolean;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onStartChat: (peer: HandleProfile) => void;
  onOpenProfile?: (user: HandleProfile) => void;
  onOpenStory?: (authorUid: string) => void;
}

export const PeopleView: React.FC<PeopleViewProps> = ({
  profile,
  hasFirebaseAuth,
  incomingRequests,
  outgoingRequests,
  followers,
  following,
  soundEnabled,
  onOpenAuth,
  onStartChat,
  onOpenProfile,
  onOpenStory,
}) => {
  const onlineUids = useOnlineUsers();
  const activeStoryUids = useActiveStoryAuthorUids(profile?.uid);
  const unviewedStoryUids = useUnviewedStoryAuthorUids(profile?.uid);
  const [tab, setTab] = useState<PeopleTab>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<HandleProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchHandlesByPrefix(searchQuery);
        if (!cancelled) {
          setResults(list.filter((u) => u.uid !== profile.uid));
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profile, searchQuery]);

  const followingSet = useMemo(
    () => new Set(following.map((f) => f.followingUid)),
    [following]
  );
  const followerSet = useMemo(
    () => new Set(followers.map((f) => f.followerUid)),
    [followers]
  );
  const outgoingMap = useMemo(() => {
    const m = new Map<string, FriendRequestItem>();
    outgoingRequests.forEach((r) => m.set(r.toUid, r));
    return m;
  }, [outgoingRequests]);
  const incomingMap = useMemo(() => {
    const m = new Map<string, FriendRequestItem>();
    incomingRequests.forEach((r) => m.set(r.fromUid, r));
    return m;
  }, [incomingRequests]);

  const runAction = async (uid: string, action: () => Promise<void>, message?: string) => {
    setBusyUid(uid);
    setFeedback(null);
    try {
      await action();
      if (message) setFeedback(message);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action could not be completed.');
    } finally {
      setBusyUid(null);
    }
  };

  if (!profile) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-14 sm:py-20 animate-folio-enter">
        <div className="folio-glass rounded-3xl p-8 sm:p-10 text-center space-y-5">
          <div className="folio-glass-pill w-14 h-14 rounded-full mx-auto flex items-center justify-center text-black dark:text-white">
            <Users className="w-6 h-6" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-2xl font-semibold tracking-tight text-black dark:text-white">
              Find friends by @handle
            </h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {hasFirebaseAuth
                ? 'Claim your @handle to search accounts, send friend requests, and manage followers.'
                : 'Log in or create a @handle account to search readers, send friend requests, follow, and chat.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="folio-glass-pill px-5 py-2.5 rounded-full text-xs sm:text-sm font-medium text-black dark:text-white active:scale-95 transition-all"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all"
            >
              {hasFirebaseAuth ? 'Claim @handle' : 'Create account'}
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 animate-folio-enter">
      {/* Header & Counts */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            @{profile.handle}
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-black dark:text-white">
            Accounts &amp; Friends
          </h1>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('followers')}
            className="folio-glass-pill px-3.5 py-1.5 rounded-full text-neutral-700 dark:text-neutral-200 active:scale-95 transition-all"
          >
            <span className="font-semibold text-black dark:text-white tabular-nums">
              {followers.length}
            </span>{' '}
            followers
          </button>
          <button
            type="button"
            onClick={() => setTab('following')}
            className="folio-glass-pill px-3.5 py-1.5 rounded-full text-neutral-700 dark:text-neutral-200 active:scale-95 transition-all"
          >
            <span className="font-semibold text-black dark:text-white tabular-nums">
              {following.length}
            </span>{' '}
            following
          </button>
        </div>
      </div>

      {/* Draggable Sliding Segmented Pill Tabs */}
      <DraggableSegmentedControl<PeopleTab>
        ariaLabel="Accounts and friends sections"
        equalWidth
        soundEnabled={soundEnabled}
        value={tab}
        onChange={(nextTab) => {
          setTab(nextTab);
          setFeedback(null);
        }}
        deps={[incomingRequests.length, followers.length, following.length]}
        options={[
          { id: 'search', label: 'Search' },
          {
            id: 'requests',
            label:
              incomingRequests.length > 0
                ? `Requests (${incomingRequests.length})`
                : 'Requests',
          },
          { id: 'followers', label: `Followers (${followers.length})` },
          { id: 'following', label: `Following (${following.length})` },
        ]}
      />

      {feedback && (
        <div className="folio-glass-subtle px-4 py-2.5 rounded-2xl text-xs text-neutral-700 dark:text-neutral-200 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: SEARCH ACCOUNTS & SEND FRIEND REQUESTS */}
      {tab === 'search' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search accounts by @handle…"
              className="folio-glass w-full rounded-full pl-11 pr-10 py-3 text-sm text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
            />
            {searching && (
              <Loader2 className="w-4 h-4 animate-spin text-neutral-400 absolute right-4 top-1/2 -translate-y-1/2" />
            )}
          </div>

          {results.length === 0 && !searching ? (
            <div className="folio-glass rounded-3xl p-10 text-center space-y-2">
              <AtSign className="w-6 h-6 mx-auto text-neutral-400" />
              <p className="text-sm font-medium text-black dark:text-white">
                {searchQuery.trim()
                  ? `No account matched "@${normalizeHandle(searchQuery)}".`
                  : 'No other accounts found yet.'}
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Invite a friend to create their @handle on Folio, connect, and chat!
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {results.map((user) => {
                const isFollowing = followingSet.has(user.uid);
                const followsMe = followerSet.has(user.uid);
                const outgoing = outgoingMap.get(user.uid);
                const incoming = incomingMap.get(user.uid);
                const isBusy = busyUid === user.uid;

                return (
                  <div
                    key={user.uid}
                    className="folio-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeStoryUids.has(user.uid) && onOpenStory) {
                            onOpenStory(user.uid);
                          } else {
                            onOpenProfile?.(user);
                          }
                        }}
                        aria-label={
                          activeStoryUids.has(user.uid)
                            ? `View ${user.displayName}'s status`
                            : `View ${user.displayName}'s profile`
                        }
                        className="relative shrink-0 active:scale-95 transition-transform"
                      >
                        <div
                          className={`rounded-full ${
                            activeStoryUids.has(user.uid)
                              ? unviewedStoryUids.has(user.uid)
                                ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B]'
                                : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
                              : ''
                          }`}
                        >
                          <UserAvatar
                            uid={user.uid}
                            name={user.displayName}
                            avatarColor={user.avatarColor}
                            avatarUrl={user.avatarUrl}
                            className="w-11 h-11"
                            textClassName="text-sm font-semibold"
                          />
                        </div>
                        {onlineUids.has(user.uid) && (
                          <span
                            aria-label="Online"
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(user)}
                        className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-black dark:text-white truncate">
                            {user.displayName}
                          </span>
                          <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                            @{user.handle}
                          </span>
                        </div>
                        {user.bio ? (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                            {user.bio}
                          </p>
                        ) : followsMe ? (
                          <p className="text-[11px] text-neutral-400 mt-0.5">Follows you</p>
                        ) : null}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartChat(user)}
                        aria-label={`Message @${user.handle}`}
                        className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white active:scale-95 transition-all"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>

                      {incoming ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runAction(
                                user.uid,
                                () => acceptFriendRequest(incoming, profile),
                                `Connected with @${user.handle}!`
                              )
                            }
                            className="px-3.5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-50"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runAction(user.uid, () => declineFriendRequest(incoming, profile))
                            }
                            aria-label="Decline request"
                            className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : isFollowing ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            runAction(
                              user.uid,
                              () => unfollowUser(profile.uid, user.uid),
                              `Unfollowed @${user.handle}`
                            )
                          }
                          className="folio-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 active:scale-95 transition-all disabled:opacity-50"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Unfollow</span>
                        </button>
                      ) : outgoing ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            runAction(
                              user.uid,
                              () => cancelFriendRequest(profile.uid, user.uid),
                              `Cancelled request to @${user.handle}`
                            )
                          }
                          className="folio-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 active:scale-95 transition-all disabled:opacity-50"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Requested</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            runAction(
                              user.uid,
                              () => sendFriendRequest(profile, user),
                              `Friend request sent to @${user.handle}!`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-50"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add Friend</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FRIEND REQUESTS (INCOMING + SENT) */}
      {tab === 'requests' && (
        <div className="space-y-6">
          <section className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 px-1">
              Incoming Requests ({incomingRequests.length})
            </h2>
            {incomingRequests.length === 0 ? (
              <div className="folio-glass rounded-2xl p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                No pending incoming friend requests.
              </div>
            ) : (
              incomingRequests.map((req) => (
                <div
                  key={req.requestId}
                  className="folio-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  {(() => {
                    const reqUser: HandleProfile = {
                      uid: req.fromUid,
                      handle: req.fromHandle,
                      displayName: req.fromDisplayName,
                      avatarColor: req.fromAvatarColor,
                      bio: '',
                    };
                    return (
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeStoryUids.has(req.fromUid) && onOpenStory) {
                              onOpenStory(req.fromUid);
                            } else {
                              onOpenProfile?.(reqUser);
                            }
                          }}
                          className="relative shrink-0 active:scale-95 transition-transform"
                        >
                          <div
                            className={`rounded-full ${
                              activeStoryUids.has(req.fromUid)
                                ? unviewedStoryUids.has(req.fromUid)
                                  ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B]'
                                  : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
                                : ''
                            }`}
                          >
                            <UserAvatar
                              uid={req.fromUid}
                              name={req.fromDisplayName}
                              avatarColor={req.fromAvatarColor}
                              className="w-10 h-10"
                              textClassName="text-sm font-semibold"
                            />
                          </div>
                          {onlineUids.has(req.fromUid) && (
                            <span
                              aria-label="Online"
                              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(reqUser)}
                          className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
                        >
                          <p className="text-sm font-semibold text-black dark:text-white truncate">
                            {req.fromDisplayName}
                          </p>
                          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate">
                            @{req.fromHandle} wants to connect
                          </p>
                        </button>
                      </div>
                    );
                  })()}

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyUid === req.fromUid}
                      onClick={() =>
                        runAction(
                          req.fromUid,
                          () => acceptFriendRequest(req, profile),
                          `Accepted @${req.fromHandle}!`
                        )
                      }
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyUid === req.fromUid}
                      onClick={() =>
                        runAction(req.fromUid, () => declineFriendRequest(req, profile))
                      }
                      className="folio-glass-pill px-3.5 py-2 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 active:scale-95 transition-all"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 px-1">
              Sent Requests ({outgoingRequests.length})
            </h2>
            {outgoingRequests.length === 0 ? (
              <div className="folio-glass rounded-2xl p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                No outgoing requests pending.
              </div>
            ) : (
              outgoingRequests.map((req) => (
                <div
                  key={req.requestId}
                  className="folio-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  {(() => {
                    const reqUser: HandleProfile = {
                      uid: req.toUid,
                      handle: req.toHandle,
                      displayName: req.toDisplayName,
                      avatarColor: req.toAvatarColor,
                      bio: '',
                    };
                    return (
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeStoryUids.has(req.toUid) && onOpenStory) {
                              onOpenStory(req.toUid);
                            } else {
                              onOpenProfile?.(reqUser);
                            }
                          }}
                          className="relative shrink-0 active:scale-95 transition-transform"
                        >
                          <div
                            className={`rounded-full ${
                              activeStoryUids.has(req.toUid)
                                ? unviewedStoryUids.has(req.toUid)
                                  ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B]'
                                  : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
                                : ''
                            }`}
                          >
                            <UserAvatar
                              uid={req.toUid}
                              name={req.toDisplayName}
                              avatarColor={req.toAvatarColor}
                              className="w-10 h-10"
                              textClassName="text-sm font-semibold"
                            />
                          </div>
                          {onlineUids.has(req.toUid) && (
                            <span
                              aria-label="Online"
                              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(reqUser)}
                          className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
                        >
                          <p className="text-sm font-semibold text-black dark:text-white truncate">
                            {req.toDisplayName}
                          </p>
                          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate">
                            @{req.toHandle} · Pending
                          </p>
                        </button>
                      </div>
                    );
                  })()}

                  <button
                    type="button"
                    disabled={busyUid === req.toUid}
                    onClick={() =>
                      runAction(
                        req.toUid,
                        () => cancelFriendRequest(profile.uid, req.toUid),
                        `Cancelled request to @${req.toHandle}`
                      )
                    }
                    className="folio-glass-pill px-3.5 py-2 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 active:scale-95 transition-all shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* TAB 3: FOLLOWERS */}
      {tab === 'followers' && (
        <div className="space-y-2.5">
          {followers.length === 0 ? (
            <div className="folio-glass rounded-3xl p-10 text-center space-y-1.5">
              <p className="text-sm font-medium text-black dark:text-white">No followers yet.</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Accept friend requests, or share your @handle to grow your circle!
              </p>
            </div>
          ) : (
            followers.map((edge) => {
              const iFollowBack = followingSet.has(edge.followerUid);
              const peer: HandleProfile = {
                uid: edge.followerUid,
                handle: edge.followerHandle,
                displayName: edge.followerDisplayName,
                avatarColor: edge.followerAvatarColor,
                bio: '',
              };

              return (
                <div
                  key={edge.followId}
                  className="folio-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeStoryUids.has(edge.followerUid) && onOpenStory) {
                          onOpenStory(edge.followerUid);
                        } else {
                          onOpenProfile?.(peer);
                        }
                      }}
                      className="relative shrink-0 active:scale-95 transition-transform"
                    >
                      <div
                        className={`rounded-full ${
                          activeStoryUids.has(edge.followerUid)
                            ? unviewedStoryUids.has(edge.followerUid)
                              ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B]'
                              : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
                            : ''
                        }`}
                      >
                        <UserAvatar
                          uid={edge.followerUid}
                          name={edge.followerDisplayName}
                          avatarColor={edge.followerAvatarColor}
                          className="w-10 h-10"
                          textClassName="text-sm font-semibold"
                        />
                      </div>
                      {onlineUids.has(edge.followerUid) && (
                        <span
                          aria-label="Online"
                          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(peer)}
                      className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
                    >
                      <p className="text-sm font-semibold text-black dark:text-white truncate">
                        {edge.followerDisplayName}
                      </p>
                      <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate">
                        @{edge.followerHandle}
                      </p>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartChat(peer)}
                      aria-label={`Message @${edge.followerHandle}`}
                      className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 active:scale-95 transition-all"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>

                    {!iFollowBack && (
                      <button
                        type="button"
                        disabled={busyUid === edge.followerUid}
                        onClick={() =>
                          runAction(
                            edge.followerUid,
                            () => followUserDirect(profile, peer),
                            `Following @${edge.followerHandle}`
                          )
                        }
                        className="px-3.5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all"
                      >
                        Follow back
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyUid === edge.followerUid}
                      onClick={() =>
                        runAction(
                          edge.followerUid,
                          () => removeFollower(profile.uid, edge.followerUid),
                          `Removed @${edge.followerHandle} from followers`
                        )
                      }
                      aria-label={`Remove @${edge.followerHandle}`}
                      className="folio-glass-pill inline-flex items-center gap-1 px-3 py-2 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-red-600 dark:hover:text-red-400 active:scale-95 transition-all"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Remove</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: FOLLOWING & UNFOLLOW */}
      {tab === 'following' && (
        <div className="space-y-2.5">
          {following.length === 0 ? (
            <div className="folio-glass rounded-3xl p-10 text-center space-y-1.5">
              <p className="text-sm font-medium text-black dark:text-white">
                Not following anyone yet.
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Search @handles in the Search tab to send friend requests!
              </p>
            </div>
          ) : (
            following.map((edge) => {
              const peer: HandleProfile = {
                uid: edge.followingUid,
                handle: edge.followingHandle,
                displayName: edge.followingDisplayName,
                avatarColor: edge.followingAvatarColor,
                bio: '',
              };

              return (
                <div
                  key={edge.followId}
                  className="folio-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeStoryUids.has(edge.followingUid) && onOpenStory) {
                          onOpenStory(edge.followingUid);
                        } else {
                          onOpenProfile?.(peer);
                        }
                      }}
                      className="relative shrink-0 active:scale-95 transition-transform"
                    >
                      <div
                        className={`rounded-full ${
                          activeStoryUids.has(edge.followingUid)
                            ? unviewedStoryUids.has(edge.followingUid)
                              ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B]'
                              : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
                            : ''
                        }`}
                      >
                        <UserAvatar
                          uid={edge.followingUid}
                          name={edge.followingDisplayName}
                          avatarColor={edge.followingAvatarColor}
                          className="w-10 h-10"
                          textClassName="text-sm font-semibold"
                        />
                      </div>
                      {onlineUids.has(edge.followingUid) && (
                        <span
                          aria-label="Online"
                          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(peer)}
                      className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
                    >
                      <p className="text-sm font-semibold text-black dark:text-white truncate">
                        {edge.followingDisplayName}
                      </p>
                      <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate">
                        @{edge.followingHandle}
                      </p>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartChat(peer)}
                      aria-label={`Message @${edge.followingHandle}`}
                      className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 active:scale-95 transition-all"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={busyUid === edge.followingUid}
                      onClick={() =>
                        runAction(
                          edge.followingUid,
                          () => unfollowUser(profile.uid, edge.followingUid),
                          `Unfollowed @${edge.followingHandle}`
                        )
                      }
                      className="folio-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 active:scale-95 transition-all"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span>Unfollow</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </main>
  );
};
