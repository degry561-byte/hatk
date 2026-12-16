export type Language = 'en' | 'ar';
export type ThemeMode = 'light' | 'dark';
export type NavSection =
  | 'home'
  | 'voice'
  | 'chat'
  | 'reels'
  | 'explore'
  | 'profile'
  | 'notifications'
  | 'admin';
export type ComposerPostType = 'text' | 'photo' | 'album' | 'video' | 'moment' | 'poll';
export type FeedMode = 'foryou' | 'following' | 'latest';

export interface HatUser {
  id: number;
  username: string;
  displayName: string;
  bio: string;
  websiteUrl: string;
  phoneNumber?: string;
  avatarUrl: string;
  coverUrl: string;
  voiceIntroData: string;
  voiceIntroDuration: number;
  isPrivate: boolean;
  isVerified: boolean;
  isDeactivated?: boolean;
  role: string;
  email?: string;
  isSuspended?: boolean;
  publicKeyJwk?: JsonWebKey | null;
  identityFingerprint?: string;
  isFollowing?: boolean;
  isBlocked?: boolean;
  isOnline?: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface UserStats {
  followersCount: number;
  followingCount: number;
  postsCount: number;
}

export interface ExtendedUserSettings {
  profileVisibility?: 'everyone' | 'followers' | 'only_me';
  restrictedUserIds?: number[];
  pushNotifications?: boolean;
  notifyFollowers?: boolean;
  notifyCalls?: boolean;
  notifyStories?: boolean;
  notifyCommunities?: boolean;
  notificationSounds?: boolean;
  themePreference?: 'light' | 'dark' | 'system';
  languagePreference?: 'en' | 'ar';
  fontSize?: 'small' | 'medium' | 'large';
  compactMode?: boolean;
  autoplayVideos?: boolean;
  sensitiveContentFilter?: 'standard' | 'strict';
  searchHistory?: string[];
  messagePrivacy?: 'everyone' | 'followers' | 'nobody';
  readReceipts?: boolean;
  lastSeenVisibility?: 'everyone' | 'followers' | 'nobody';
  whoCanContactMe?: 'everyone' | 'followers' | 'verified';
  callPrivacy?: 'everyone' | 'followers' | 'nobody';
  noiseSuppression?: boolean;
  dataSaver?: boolean;
  mediaAutoDownload?: 'always' | 'wifi' | 'never';
  saveDownloadsToDevice?: boolean;
  sessions?: Array<{
    id: string;
    device: string;
    platform: string;
    lastActiveAt: string;
    current?: boolean;
  }>;
}

export interface UserPreferences {
  notInterestedPostIds: number[];
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyMessages: boolean;
  notifySpaces: boolean;
  showOnlineStatus: boolean;
  twoFactorEnabled: boolean;
  extendedSettings?: ExtendedUserSettings;
}

export interface HatComment {
  id: number;
  postId: number;
  authorId: number;
  parentId: number | null;
  content: string;
  voiceAudioUrl: string;
  voiceDuration: number;
  createdAt: string;
  author: HatUser | null;
}

export interface HatPost {
  id: number;
  authorId: number;
  content: string;
  postType: 'text' | 'photo' | 'video' | 'album' | 'poll' | 'moment';
  mediaUrls: string[];
  locationTag: string;
  hashtags: string[];
  quotePostId: number | null;
  repostOfId: number | null;
  pollQuestion: string;
  pollOptions: string[];
  isShortVideo: boolean;
  communityId?: number | null;
  viewsCount?: number;
  expiresAt: string | null;
  scheduledFor: string | null;
  createdAt: string;
  updatedAt: string;
  author: HatUser;
  isFollowingAuthor: boolean;
  reactionCount: number;
  reactionBreakdown: { like: number; spark: number; insight: number };
  userReaction: 'like' | 'spark' | 'insight' | null;
  commentCount: number;
  commentsPreview: HatComment[];
  pollTallies: number[];
  totalPollVotes: number;
  userVote: number | null;
  isBookmarked: boolean;
  bookmarkCollection: string | null;
}

export interface HatStory {
  id: number;
  authorId: number;
  mediaUrl: string;
  mediaType: 'photo' | 'video' | 'text';
  caption: string;
  textOverlay: string;
  audience: 'public' | 'close_friends';
  isFeatured: boolean;
  expiresAt: string;
  createdAt: string;
  author: HatUser;
  viewCount: number;
  hasViewed?: boolean;
  viewers: Array<HatUser & { reaction: string; viewedAt: string }>;
}

export interface HatConversation {
  id: number;
  type: 'direct' | 'group' | 'secret';
  title: string;
  isPinned: boolean;
  isArchived: boolean;
  disappearSeconds: number;
  createdById: number;
  createdAt: string;
  participants: HatUser[];
  lastMessage: HatMessage | null;
}

export interface HatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  isEncrypted: boolean;
  ciphertext: string;
  iv: string;
  senderPublicKeyJwk: JsonWebKey | null;
  plaintext: string;
  messageType: 'text' | 'voice' | 'image' | 'file' | 'future';
  attachmentUrl: string;
  attachmentName: string;
  replyToId: number | null;
  reactions: Record<string, number[]>;
  deliverAt: string | null;
  expiresAt: string | null;
  isDeleted: boolean;
  editedAt?: string | null;
  createdAt: string;
  sender?: HatUser;
  decryptedText?: string;
}

export interface HatCommunityMember {
  id: number;
  userId: number;
  role: 'owner' | 'moderator' | 'member' | string;
  joinedAt: string;
  user: HatUser;
}

export interface HatCommunityJoinRequest {
  id: number;
  communityId: number;
  userId: number;
  invitedById: number | null;
  requestType: 'request' | 'invite' | string;
  status: 'pending' | 'approved' | 'rejected' | string;
  message: string;
  createdAt: string;
  user: HatUser;
}

export interface HatCommunity {
  id: number;
  slug: string;
  name: string;
  description: string;
  category: string;
  coverUrl: string;
  isPrivate: boolean;
  ownerId: number;
  memberCount: number;
  isMember: boolean;
  myRole?: string | null;
  pendingRequestStatus?: string | null;
  createdAt: string;
}

export interface HatCommunityDetail {
  community: HatCommunity;
  members: HatCommunityMember[];
  joinRequests: HatCommunityJoinRequest[];
  posts: HatPost[];
}

export interface HatChannel {
  id: number;
  communityId: number | null;
  slug: string;
  name: string;
  description: string;
  isPrivate: boolean;
  ownerId: number;
  subscriberCount: number;
  isSubscribed: boolean;
  posts: Array<{
    id: number;
    channelId: number;
    authorId: number;
    content: string;
    mediaUrl: string;
    reactions: Record<string, number>;
    createdAt: string;
    author: HatUser;
  }>;
}

export interface HatSpace {
  id: number;
  communityId: number | null;
  hostId: number;
  title: string;
  topic: string;
  streamType?: 'audio' | 'video';
  description?: string;
  invitedGuestIds?: number[];
  activeSpeakerIds?: number[];
  mutedUserIds?: number[];
  viewerCount?: number;
  isLive: boolean;
  createdAt: string;
  host: HatUser;
  messages: Array<{
    id: number;
    spaceId: number;
    authorId: number;
    content: string;
    createdAt: string;
    author: HatUser;
  }>;
}

export interface HatNotification {
  id: number;
  recipientId: number;
  actorId: number | null;
  type: string;
  entityId: number | null;
  message: string;
  isRead: boolean;
  createdAt: string;
  actor: HatUser | null;
}

export interface CreatorStudioAnalytics {
  summary: {
    totalPosts: number;
    totalViews: number;
    weeklyViews: number;
    monthlyViews: number;
    totalReactions: number;
    totalComments: number;
    engagementRate: number;
    followersCount: number;
    weeklyNewFollowers: number;
    monthlyNewFollowers: number;
  };
  breakdownByType: Array<{
    type: string;
    count: number;
    views: number;
    engagements: number;
  }>;
  weeklySeries: Array<{
    date: string;
    views: number;
    newFollowers: number;
  }>;
  topPosts: Array<HatPost & { engagements: number }>;
}
