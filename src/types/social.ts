export interface HandleProfile {
  uid: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  avatarUrl?: string;
  pronouns?: string;
  gender?: string;
  createdAt?: number;
}

export interface UserProfile extends HandleProfile {
  email: string;
  updatedAt?: number;
}

export interface ChatThread {
  chatId: string;
  participantUids: [string, string];
  uidA: string;
  uidB: string;
  handleA: string;
  handleB: string;
  displayNameA: string;
  displayNameB: string;
  avatarColorA: string;
  avatarColorB: string;
  lastMessageText: string;
  lastMessageKind: 'text' | 'article';
  lastSenderUid: string;
  lastMessageAt: number;
  unreadByUid: string;
  unreadCount: number;
  createdAt: number;
}

export interface SharedArticlePayload {
  title: string;
  language: string;
  description?: string;
  extract?: string;
  thumbnail?: string;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderHandle: string;
  kind: 'text' | 'article';
  text: string;
  articleTitle: string;
  articleLang: string;
  articleDescription: string;
  articleExtract: string;
  articleThumbnail: string;
  createdAt: number;
  reactions?: Record<string, string>;
}

export interface FriendRequestItem {
  requestId: string;
  fromUid: string;
  toUid: string;
  fromHandle: string;
  toHandle: string;
  fromDisplayName: string;
  toDisplayName: string;
  fromAvatarColor: string;
  toAvatarColor: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
}

export interface FollowEdgeItem {
  followId: string;
  followerUid: string;
  followingUid: string;
  followerHandle: string;
  followingHandle: string;
  followerDisplayName: string;
  followingDisplayName: string;
  followerAvatarColor: string;
  followingAvatarColor: string;
  createdAt: number;
}
