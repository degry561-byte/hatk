import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull(),
    bio: text('bio').default('').notNull(),
    websiteUrl: text('website_url').default('').notNull(),
    phoneNumber: text('phone_number').default('').notNull(),
    avatarUrl: text('avatar_url').default('').notNull(),
    coverUrl: text('cover_url').default('').notNull(),
    voiceIntroData: text('voice_intro_data').default('').notNull(),
    voiceIntroDuration: integer('voice_intro_duration').default(0).notNull(),
    isPrivate: boolean('is_private').default(false).notNull(),
    isVerified: boolean('is_verified').default(false).notNull(),
    isDeactivated: boolean('is_deactivated').default(false).notNull(),
    role: text('role').default('user').notNull(), // 'user' | 'moderator' | 'admin'
    isSuspended: boolean('is_suspended').default(false).notNull(),
    publicKeyJwk: jsonb('public_key_jwk').$type<Record<string, unknown> | null>(),
    identityFingerprint: text('identity_fingerprint').default('').notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('users_username_idx').on(table.username),
    index('users_uid_idx').on(table.uid),
  ]
);

export const follows = pgTable(
  'follows',
  {
    id: serial('id').primaryKey(),
    followerId: integer('follower_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    followingId: integer('following_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('follows_pair_idx').on(table.followerId, table.followingId),
  ]
);

export const posts = pgTable(
  'posts',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    content: text('content').notNull(),
    postType: text('post_type').default('text').notNull(), // 'text' | 'photo' | 'video' | 'album' | 'poll' | 'moment'
    mediaUrls: jsonb('media_urls').$type<string[]>().default([]).notNull(),
    locationTag: text('location_tag').default('').notNull(),
    hashtags: jsonb('hashtags').$type<string[]>().default([]).notNull(),
    quotePostId: integer('quote_post_id'),
    repostOfId: integer('repost_of_id'),
    pollQuestion: text('poll_question').default('').notNull(),
    pollOptions: jsonb('poll_options').$type<string[]>().default([]).notNull(),
    isShortVideo: boolean('is_short_video').default(false).notNull(),
    communityId: integer('community_id'),
    viewsCount: integer('views_count').default(0).notNull(),
    expiresAt: timestamp('expires_at'),
    scheduledFor: timestamp('scheduled_for'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('posts_author_idx').on(table.authorId),
    index('posts_created_idx').on(table.createdAt),
    index('posts_community_idx').on(table.communityId),
  ]
);

export const postViews = pgTable(
  'post_views',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    viewerId: integer('viewer_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('post_views_post_idx').on(table.postId),
    index('post_views_created_idx').on(table.createdAt),
  ]
);

export const postReactions = pgTable(
  'post_reactions',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reaction: text('reaction').default('like').notNull(), // 'like' | 'spark' | 'insight'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('post_reactions_user_post_idx').on(table.postId, table.userId),
  ]
);

export const pollVotes = pgTable(
  'poll_votes',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    optionIndex: integer('option_index').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poll_votes_user_post_idx').on(table.postId, table.userId),
  ]
);

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    parentId: integer('parent_id'),
    content: text('content').default('').notNull(),
    voiceAudioUrl: text('voice_audio_url').default('').notNull(),
    voiceDuration: integer('voice_duration').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('comments_post_idx').on(table.postId)]
);

export const bookmarks = pgTable(
  'bookmarks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    collectionName: text('collection_name').default('Saved').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bookmarks_user_post_idx').on(table.userId, table.postId),
  ]
);

export const stories = pgTable(
  'stories',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    mediaUrl: text('media_url').default('').notNull(),
    mediaType: text('media_type').default('photo').notNull(), // 'photo' | 'video' | 'text'
    caption: text('caption').default('').notNull(),
    textOverlay: text('text_overlay').default('').notNull(),
    audience: text('audience').default('public').notNull(), // 'public' | 'close_friends'
    isFeatured: boolean('is_featured').default(false).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('stories_author_idx').on(table.authorId)]
);

export const storyViews = pgTable(
  'story_views',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    viewerId: integer('viewer_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reaction: text('reaction').default('').notNull(),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('story_views_pair_idx').on(table.storyId, table.viewerId),
  ]
);

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  type: text('type').default('direct').notNull(), // 'direct' | 'group' | 'secret'
  title: text('title').default('').notNull(),
  isPinned: boolean('is_pinned').default(false).notNull(),
  isArchived: boolean('is_archived').default(false).notNull(),
  disappearSeconds: integer('disappear_seconds').default(0).notNull(),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('member').notNull(),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('conv_members_pair_idx').on(table.conversationId, table.userId),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    isEncrypted: boolean('is_encrypted').default(false).notNull(),
    ciphertext: text('ciphertext').default('').notNull(),
    iv: text('iv').default('').notNull(),
    senderPublicKeyJwk: jsonb('sender_public_key_jwk').$type<Record<string, unknown> | null>(),
    plaintext: text('plaintext').default('').notNull(), // Always empty for E2EE secret chats
    messageType: text('message_type').default('text').notNull(), // 'text' | 'voice' | 'image' | 'file' | 'future'
    attachmentUrl: text('attachment_url').default('').notNull(),
    attachmentName: text('attachment_name').default('').notNull(),
    replyToId: integer('reply_to_id'),
    reactions: jsonb('reactions').$type<Record<string, number[]>>().default({}).notNull(),
    deliverAt: timestamp('deliver_at'),
    expiresAt: timestamp('expires_at'),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    editedAt: timestamp('edited_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_conv_idx').on(table.conversationId),
    index('messages_created_idx').on(table.createdAt),
  ]
);

export const communities = pgTable('communities', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  category: text('category').default('General').notNull(),
  coverUrl: text('cover_url').default('').notNull(),
  isPrivate: boolean('is_private').default(false).notNull(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const communityMembers = pgTable(
  'community_members',
  {
    id: serial('id').primaryKey(),
    communityId: integer('community_id')
      .references(() => communities.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('member').notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('community_members_pair_idx').on(table.communityId, table.userId),
  ]
);

export const communityJoinRequests = pgTable(
  'community_join_requests',
  {
    id: serial('id').primaryKey(),
    communityId: integer('community_id')
      .references(() => communities.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    invitedById: integer('invited_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestType: text('request_type').default('request').notNull(), // 'request' | 'invite'
    status: text('status').default('pending').notNull(), // 'pending' | 'approved' | 'rejected'
    message: text('message').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('community_join_req_comm_idx').on(table.communityId),
    index('community_join_req_user_idx').on(table.userId),
  ]
);

export const channels = pgTable('channels', {
  id: serial('id').primaryKey(),
  communityId: integer('community_id').references(() => communities.id, {
    onDelete: 'set null',
  }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  isPrivate: boolean('is_private').default(false).notNull(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const channelMembers = pgTable(
  'channel_members',
  {
    id: serial('id').primaryKey(),
    channelId: integer('channel_id')
      .references(() => channels.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('subscriber').notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('channel_members_pair_idx').on(table.channelId, table.userId),
  ]
);

export const channelPosts = pgTable('channel_posts', {
  id: serial('id').primaryKey(),
  channelId: integer('channel_id')
    .references(() => channels.id, { onDelete: 'cascade' })
    .notNull(),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  mediaUrl: text('media_url').default('').notNull(),
  reactions: jsonb('reactions').$type<Record<string, number>>().default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const spaces = pgTable('spaces', {
  id: serial('id').primaryKey(),
  communityId: integer('community_id').references(() => communities.id, {
    onDelete: 'set null',
  }),
  hostId: integer('host_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  topic: text('topic').default('General').notNull(),
  streamType: text('stream_type').default('audio').notNull(), // 'audio' | 'video'
  description: text('description').default('').notNull(),
  invitedGuestIds: jsonb('invited_guest_ids').$type<number[]>().default([]).notNull(),
  activeSpeakerIds: jsonb('active_speaker_ids').$type<number[]>().default([]).notNull(),
  mutedUserIds: jsonb('muted_user_ids').$type<number[]>().default([]).notNull(),
  isLive: boolean('is_live').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const spaceMessages = pgTable('space_messages', {
  id: serial('id').primaryKey(),
  spaceId: integer('space_id')
    .references(() => spaces.id, { onDelete: 'cascade' })
    .notNull(),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    recipientId: integer('recipient_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actorId: integer('actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    type: text('type').notNull(), // 'follow' | 'like' | 'comment' | 'mention' | 'message' | 'space' | 'security'
    entityId: integer('entity_id'),
    message: text('message').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_recipient_idx').on(table.recipientId)]
);

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  reporterId: integer('reporter_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetType: text('target_type').notNull(), // 'post' | 'user' | 'comment' | 'community'
  targetId: integer('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').default('pending').notNull(), // 'pending' | 'reviewed' | 'resolved' | 'dismissed'
  reviewedById: integer('reviewed_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const blocks = pgTable(
  'blocks',
  {
    id: serial('id').primaryKey(),
    blockerId: integer('blocker_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedId: integer('blocked_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('blocks_pair_idx').on(table.blockerId, table.blockedId)]
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorId: integer('actor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: integer('target_id'),
  details: text('details').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  notInterestedPostIds: jsonb('not_interested_post_ids')
    .$type<number[]>()
    .default([])
    .notNull(),
  notifyLikes: boolean('notify_likes').default(true).notNull(),
  notifyComments: boolean('notify_comments').default(true).notNull(),
  notifyMessages: boolean('notify_messages').default(true).notNull(),
  notifySpaces: boolean('notify_spaces').default(true).notNull(),
  showOnlineStatus: boolean('show_online_status').default(true).notNull(),
  twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
  extendedSettings: jsonb('extended_settings')
    .$type<Record<string, unknown>>()
    .default({})
    .notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const curatedItems = pgTable(
  'curated_items',
  {
    id: serial('id').primaryKey(),
    source: text('source').default('hatk').notNull(), // 'hatk' | 'instagram' | 'x'
    category: text('category').default('general').notNull(), // 'news' | 'tech' | 'sports' | 'entertainment' | 'general'
    title: text('title').default('').notNull(),
    content: text('content').notNull(),
    mediaUrl: text('media_url').default('').notNull(),
    authorName: text('author_name').default('').notNull(),
    authorHandle: text('author_handle').default('').notNull(),
    authorAvatar: text('author_avatar').default('').notNull(),
    sourceUrl: text('source_url').default('').notNull(),
    externalId: text('external_id').default('').notNull(),
    isEditorial: boolean('is_editorial').default(false).notNull(),
    isLiveFetched: boolean('is_live_fetched').default(false).notNull(),
    isPinned: boolean('is_pinned').default(false).notNull(),
    isHidden: boolean('is_hidden').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('curated_items_source_idx').on(table.source),
    index('curated_items_category_idx').on(table.category),
    index('curated_items_created_idx').on(table.createdAt),
  ]
);

export const curationConfig = pgTable('curation_config', {
  id: serial('id').primaryKey(),
  xKeywords: jsonb('x_keywords').$type<string[]>().default(['#Iraq', '#Baghdad', '#Tech']).notNull(),
  xHashtags: jsonb('x_hashtags').$type<string[]>().default(['tech', 'news', 'sports']).notNull(),
  lastFetchedAt: timestamp('last_fetched_at').defaultNow().notNull(),
  fetchStatus: text('fetch_status').default('Idle - Awaiting API Credentials').notNull(),
  livePostCountX: integer('live_post_count_x').default(0).notNull(),
  livePostCountIG: integer('live_post_count_ig').default(0).notNull(),
});

