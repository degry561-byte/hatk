import type {
  HatChannel,
  HatComment,
  HatCommunity,
  HatConversation,
  HatMessage,
  HatNotification,
  HatPost,
  HatSpace,
  HatStory,
  HatUser,
  UserPreferences,
} from '../types/hat';

const STORAGE_KEY = 'hatk_mobile_local_store_v1';
const TOKEN_KEY = 'hat_session_token';

interface StoredUser extends HatUser {
  passwordHash: string;
}

interface StoredPost {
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
  viewsCount: number;
  expiresAt: string | null;
  scheduledFor: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredComment {
  id: number;
  postId: number;
  authorId: number;
  parentId: number | null;
  content: string;
  voiceAudioUrl: string;
  voiceDuration: number;
  createdAt: string;
}

interface StoredReaction {
  postId: number;
  userId: number;
  reactionType: 'like' | 'spark' | 'insight';
}

interface StoredPollVote {
  postId: number;
  userId: number;
  optionIndex: number;
}

interface StoredBookmark {
  postId: number;
  userId: number;
  collectionName: string;
  createdAt: string;
}

interface StoredFollow {
  followerId: number;
  followingId: number;
}

interface StoredBlock {
  blockerId: number;
  blockedId: number;
}

interface StoredStory {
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
  viewers: Array<{ userId: number; reaction: string; viewedAt: string }>;
}

interface StoredCuratedItem {
  id: number;
  source: 'hatk' | 'x' | 'instagram';
  category: string;
  title: string;
  content: string;
  mediaUrl: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  sourceUrl: string;
  isEditorial: boolean;
  isLiveFetched: boolean;
  isPinned: boolean;
  isHidden?: boolean;
  createdAt: string;
}

interface MobileStore {
  nextId: number;
  users: StoredUser[];
  sessions: Array<{ token: string; userId: number; createdAt: string }>;
  preferences: Record<number, UserPreferences>;
  posts: StoredPost[];
  comments: StoredComment[];
  reactions: StoredReaction[];
  pollVotes: StoredPollVote[];
  bookmarks: StoredBookmark[];
  follows: StoredFollow[];
  blocks: StoredBlock[];
  stories: StoredStory[];
  curatedItems: StoredCuratedItem[];
  conversations: Array<{
    id: number;
    type: 'direct' | 'group' | 'secret';
    title: string;
    isPinned: boolean;
    isArchived: boolean;
    disappearSeconds: number;
    createdById: number;
    memberIds: number[];
    createdAt: string;
  }>;
  messages: HatMessage[];
  channels: Array<{
    id: number;
    communityId: number | null;
    slug: string;
    name: string;
    description: string;
    isPrivate: boolean;
    ownerId: number;
    subscriberIds: number[];
    posts: Array<{
      id: number;
      channelId: number;
      authorId: number;
      content: string;
      mediaUrl: string;
      reactions: Record<string, number>;
      createdAt: string;
    }>;
  }>;
  communities: Array<{
    id: number;
    slug: string;
    name: string;
    description: string;
    category: string;
    coverUrl: string;
    isPrivate: boolean;
    ownerId: number;
    memberIds: number[];
    createdAt: string;
  }>;
  spaces: Array<{
    id: number;
    communityId: number | null;
    hostId: number;
    title: string;
    topic: string;
    streamType: 'audio' | 'video';
    description: string;
    invitedGuestIds: number[];
    activeSpeakerIds: number[];
    mutedUserIds: number[];
    viewerCount: number;
    isLive: boolean;
    createdAt: string;
    messages: Array<{
      id: number;
      spaceId: number;
      authorId: number;
      content: string;
      createdAt: string;
    }>;
  }>;
  notifications: HatNotification[];
  reports: Array<{ id: number; reporterId: number; targetType: string; targetId: number; reason: string; createdAt: string }>;
  securityLogs: Array<{ id: number; userId: number; action: string; details: string; createdAt: string }>;
}

function randomHex(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < bytes; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashLocalPassword(password: string, existingSalt?: string): Promise<string> {
  const salt = existingSalt || randomHex(16);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(salt),
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    const hashHex = Array.from(new Uint8Array(derived), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
    return `pbkdf2$${salt}$${hashHex}`;
  }

  // Fallback deterministic iterative mixer if subtle is unavailable in older WebView
  let acc = 0x811c9dc5;
  const combined = `${salt}:${password}`;
  for (let round = 0; round < 5000; round++) {
    for (let i = 0; i < combined.length; i++) {
      acc ^= combined.charCodeAt(i) + (round & 0xff);
      acc = Math.imul(acc, 0x01000193);
    }
  }
  return `local$${salt}$${(acc >>> 0).toString(16)}`;
}

async function verifyLocalPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt] = parts;
  const recomputed = await hashLocalPassword(password, salt);
  return recomputed === storedHash;
}

function defaultPreferences(): UserPreferences {
  return {
    notInterestedPostIds: [],
    notifyLikes: true,
    notifyComments: true,
    notifyMessages: true,
    notifySpaces: true,
    showOnlineStatus: true,
    twoFactorEnabled: false,
    extendedSettings: {
      profileVisibility: 'everyone',
      restrictedUserIds: [],
      pushNotifications: true,
      notifyFollowers: true,
      notifyCalls: true,
      notifyStories: true,
      notifyCommunities: true,
      notificationSounds: true,
      themePreference: 'dark',
      languagePreference: 'ar',
      fontSize: 'medium',
      compactMode: false,
      autoplayVideos: true,
      sensitiveContentFilter: 'standard',
      searchHistory: [],
      messagePrivacy: 'everyone',
      readReceipts: true,
      lastSeenVisibility: 'everyone',
      whoCanContactMe: 'everyone',
      callPrivacy: 'everyone',
      noiseSuppression: true,
      dataSaver: false,
      mediaAutoDownload: 'always',
      saveDownloadsToDevice: false,
      sessions: [
        {
          id: 'android_local_current',
          device: 'Android Device (HATK Local)',
          platform: 'Android',
          lastActiveAt: new Date().toISOString(),
          current: true,
        },
      ],
    },
  };
}

function createInitialStore(): MobileStore {
  const now = new Date();
  const iso = (offsetMins = 0) => new Date(now.getTime() - offsetMins * 60_000).toISOString();
  const futureIso = (hours = 24) => new Date(now.getTime() + hours * 3600_000).toISOString();

  const users: StoredUser[] = [
    {
      id: 2,
      username: 'nadia.studio',
      displayName: 'نادية المنصور · Nadia',
      bio: 'Creative director & architectural curator. إخراج إبداعي وتصميم معماري.',
      websiteUrl: 'https://nadia.studio',
      avatarUrl: '/src/assets/images/avatar_nadia_creator_1796351199241.jpg',
      coverUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: true,
      role: 'user',
      isOnline: true,
      lastSeenAt: iso(2),
      createdAt: iso(4000),
      passwordHash: '',
    },
    {
      id: 3,
      username: 'tariq.arch',
      displayName: 'طارق حداد · Tariq',
      bio: 'Distributed systems & cryptography engineer. Privacy-first communication.',
      websiteUrl: 'https://tariq.dev',
      avatarUrl: '/src/assets/images/avatar_tariq_dev_1796351199897.jpg',
      coverUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: true,
      role: 'moderator',
      isOnline: true,
      lastSeenAt: iso(5),
      createdAt: iso(3800),
      passwordHash: '',
    },
    {
      id: 4,
      username: 'elena.lens',
      displayName: 'Elena Novak',
      bio: 'Documentary photographer · 35mm film & natural light essays.',
      websiteUrl: 'https://elenanovak.org',
      avatarUrl: '/src/assets/images/avatar_elena_photo_1796351199147.jpg',
      coverUrl: '/src/assets/images/story_desert_dusk_1796351200183.jpg',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: true,
      role: 'user',
      isOnline: false,
      lastSeenAt: iso(45),
      createdAt: iso(3600),
      passwordHash: '',
    },
  ];

  const posts: StoredPost[] = [
    {
      id: 1,
      authorId: 2,
      content:
        'ساعة الغروب الذهبية على الواجهة المعمارية الجديدة. عندما يلتقي التصميم الهادئ بالتفاصيل الأصيلة. #architecture #design #dubai',
      postType: 'photo',
      mediaUrls: ['/src/assets/images/post_architecture_dubai_1796351200093.jpg'],
      locationTag: 'Dubai Design District',
      hashtags: ['architecture', 'design', 'dubai'],
      quotePostId: null,
      repostOfId: null,
      pollQuestion: '',
      pollOptions: [],
      isShortVideo: false,
      viewsCount: 148,
      expiresAt: null,
      scheduledFor: null,
      createdAt: iso(120),
      updatedAt: iso(120),
    },
    {
      id: 2,
      authorId: 3,
      content:
        'في منصة هاتك HATK، الخصوصية ليست ميزة إضافية بل أساس معماري. المحادثات السرية تعتمد على تشفير حقيقي من طرف إلى طرف بحيث تبقى المفاتيح على جهازك فقط. #privacy #cryptography #hatk',
      postType: 'text',
      mediaUrls: [],
      locationTag: 'Baghdad · Tech Hub',
      hashtags: ['privacy', 'cryptography', 'hatk'],
      quotePostId: null,
      repostOfId: null,
      pollQuestion: '',
      pollOptions: [],
      isShortVideo: false,
      viewsCount: 92,
      expiresAt: null,
      scheduledFor: null,
      createdAt: iso(95),
      updatedAt: iso(95),
    },
    {
      id: 3,
      authorId: 4,
      content:
        'دراسة صباحية في الاستوديو قبل الانطلاق بكاميرا 35mm. الأدوات النظيفة تغيّر طريقة تفكيرك. #photography #minimalism #workspace',
      postType: 'photo',
      mediaUrls: ['/src/assets/images/post_studio_desk_1796351200635.jpg'],
      locationTag: 'Zurich Studio',
      hashtags: ['photography', 'minimalism', 'workspace'],
      quotePostId: null,
      repostOfId: null,
      pollQuestion: '',
      pollOptions: [],
      isShortVideo: false,
      viewsCount: 84,
      expiresAt: null,
      scheduledFor: null,
      createdAt: iso(65),
      updatedAt: iso(65),
    },
    {
      id: 4,
      authorId: 2,
      content:
        'استطلاع المجتمع: ما هي الميزة الأهم بالنسبة لك داخل منصة هاتك HATK؟ #community #hatk',
      postType: 'poll',
      mediaUrls: [],
      locationTag: '',
      hashtags: ['community', 'hatk'],
      quotePostId: null,
      repostOfId: null,
      pollQuestion: 'ما هي الميزة الأهم بالنسبة لك داخل منصة HATK؟',
      pollOptions: [
        'موجز منظم بالصور والأخبار بدون ضجيج',
        'محادثات سرية بتشفير E2EE حقيقي',
        'قنوات ومساحات صوتية تفاعلية',
        'واجهة عربية RTL احترافية',
      ],
      isShortVideo: false,
      viewsCount: 112,
      expiresAt: null,
      scheduledFor: null,
      createdAt: iso(40),
      updatedAt: iso(40),
    },
    {
      id: 5,
      authorId: 4,
      content:
        'ضوء المساء يتحرك فوق الكثبان الذهبية — لقطة عمودية سينمائية. #moments #desert #cinema',
      postType: 'moment',
      mediaUrls: ['/src/assets/images/story_desert_dusk_1796351200183.jpg'],
      locationTag: 'Al Marmoom Reserve',
      hashtags: ['moments', 'desert', 'cinema'],
      quotePostId: null,
      repostOfId: null,
      pollQuestion: '',
      pollOptions: [],
      isShortVideo: true,
      viewsCount: 205,
      expiresAt: null,
      scheduledFor: null,
      createdAt: iso(25),
      updatedAt: iso(25),
    },
  ];

  const curatedItems: StoredCuratedItem[] = [
    {
      id: 1,
      source: 'hatk',
      category: 'news',
      title: 'إطلاق منصة هاتك HATK الرسمية',
      content:
        'انطلاق منصة هاتك HATK لتكون الوجهة الاجتماعية المتكاملة بالهوية السوداء القرمزية الفاخرة، مع دعم تشفير E2EE والمحادثات والقنوات. #HATK #العراق',
      mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      authorName: 'إدارة هاتك',
      authorHandle: '@hatk_official',
      authorAvatar: '/pwa-192x192.png',
      sourceUrl: 'https://hatk.app',
      isEditorial: true,
      isLiveFetched: false,
      isPinned: true,
      createdAt: iso(30),
    },
    {
      id: 2,
      source: 'x',
      category: 'tech',
      title: 'أهم تطورات هندسة النظم والأمن السيبراني',
      content:
        'نظرة معمقة على تأمين بيانات التطبيقات الحديثة وحفظ الخصوصية في شبكات التواصل المستقلة. #Tech #Security',
      mediaUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
      authorName: 'طارق حداد',
      authorHandle: '@tariq_dev',
      authorAvatar: '/src/assets/images/avatar_tariq_dev_1796351199897.jpg',
      sourceUrl: 'https://x.com/tariq_dev',
      isEditorial: true,
      isLiveFetched: false,
      isPinned: false,
      createdAt: iso(60),
    },
    {
      id: 3,
      source: 'instagram',
      category: 'entertainment',
      title: 'معرض العمارة والتصميم المعاصر',
      content:
        'جولة بصرية في أحدث المشاريع المعمارية المستدامة التي تجمع بين الأصالة والابتكار الرقمي. #Architecture #Design',
      mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      authorName: 'نادية المنصور',
      authorHandle: '@nadia.studio',
      authorAvatar: '/src/assets/images/avatar_nadia_creator_1796351199241.jpg',
      sourceUrl: 'https://instagram.com',
      isEditorial: true,
      isLiveFetched: false,
      isPinned: false,
      createdAt: iso(90),
    },
    {
      id: 4,
      source: 'x',
      category: 'sports',
      title: 'متابعة حية لأبرز المنافسات الرياضية العربية',
      content:
        'تغطية مستمرة وأبرز اللحظات الرياضية في الملاعب العراقية والعربية. #Sports #Iraq',
      mediaUrl: '/src/assets/images/story_desert_dusk_1796351200183.jpg',
      authorName: 'رياضة العرب',
      authorHandle: '@arab_sports',
      authorAvatar: '/pwa-192x192.png',
      sourceUrl: 'https://x.com',
      isEditorial: true,
      isLiveFetched: false,
      isPinned: false,
      createdAt: iso(110),
    },
  ];

  const stories: StoredStory[] = [
    {
      id: 1,
      authorId: 2,
      mediaUrl: '/src/assets/images/story_desert_dusk_1796351200183.jpg',
      mediaType: 'photo',
      caption: 'غروب الصحراء ✨',
      textOverlay: 'HATK Sunset',
      audience: 'public',
      isFeatured: true,
      expiresAt: futureIso(24),
      createdAt: iso(50),
      viewers: [],
    },
    {
      id: 2,
      authorId: 3,
      mediaUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
      mediaType: 'photo',
      caption: 'تجهيز الإصدار الجديد من هاتك',
      textOverlay: 'HATK Mobile',
      audience: 'public',
      isFeatured: false,
      expiresAt: futureIso(24),
      createdAt: iso(35),
      viewers: [],
    },
  ];

  const channels: MobileStore['channels'] = [
    {
      id: 1,
      communityId: 1,
      slug: 'hatk-official',
      name: 'قناة هاتك الرسمية · HATK',
      description: 'أخبار المنصة والتحديثات الأمنية والتقنية أولاً بأول.',
      isPrivate: false,
      ownerId: 3,
      subscriberIds: [2, 3, 4],
      posts: [
        {
          id: 1,
          channelId: 1,
          authorId: 3,
          content: 'مرحباً بكم في قناة هاتك الرسمية! التطبيق الآن يعمل بكامل ميزاته على أندرويد.',
          mediaUrl: '',
          reactions: { '🔥': 14, '❤️': 21 },
          createdAt: iso(80),
        },
      ],
    },
  ];

  const communities: MobileStore['communities'] = [
    {
      id: 1,
      slug: 'hatk-creators',
      name: 'مجتمع صناع المحتوى · HATK',
      description: 'مساحة للمصممين والمصورين والمطورين في العالم العربي.',
      category: 'Design & Tech',
      coverUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      isPrivate: false,
      ownerId: 2,
      memberIds: [2, 3, 4],
      createdAt: iso(1200),
    },
  ];

  const spaces: MobileStore['spaces'] = [
    {
      id: 1,
      communityId: 1,
      hostId: 3,
      title: 'حوار مفتوح: الخصوصية ومستقبل الشبكات العربية',
      topic: 'Technology',
      streamType: 'audio',
      description: 'جلسة صوتية حية حول التشفير من طرف إلى طرف وتجربة HATK.',
      invitedGuestIds: [2],
      activeSpeakerIds: [2, 3],
      mutedUserIds: [],
      viewerCount: 18,
      isLive: true,
      createdAt: iso(20),
      messages: [
        {
          id: 1,
          spaceId: 1,
          authorId: 2,
          content: 'أهلاً بالجميع في مساحة هاتك الصوتية!',
          createdAt: iso(15),
        },
      ],
    },
  ];

  return {
    nextId: 100,
    users,
    sessions: [],
    preferences: {
      2: defaultPreferences(),
      3: defaultPreferences(),
      4: defaultPreferences(),
    },
    posts,
    comments: [
      {
        id: 1,
        postId: 1,
        authorId: 3,
        parentId: null,
        content: 'إضاءة وزاوية مذهلة!',
        voiceAudioUrl: '',
        voiceDuration: 0,
        createdAt: iso(60),
      },
    ],
    reactions: [
      { postId: 1, userId: 3, reactionType: 'spark' },
      { postId: 2, userId: 2, reactionType: 'insight' },
      { postId: 5, userId: 2, reactionType: 'like' },
    ],
    pollVotes: [{ postId: 4, userId: 3, optionIndex: 1 }],
    bookmarks: [],
    follows: [{ followerId: 2, followingId: 3 }],
    blocks: [],
    stories,
    curatedItems,
    conversations: [],
    messages: [],
    channels,
    communities,
    spaces,
    notifications: [],
    reports: [],
    securityLogs: [],
  };
}

function loadStore(): MobileStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MobileStore;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.posts)) {
        return parsed;
      }
    }
  } catch {
    // recreate corrupted local store
  }
  const initial = createInitialStore();
  saveStore(initial);
  return initial;
}

function saveStore(store: MobileStore) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function publicUser(u: StoredUser, meId?: number, follows: StoredFollow[] = [], blocks: StoredBlock[] = []): HatUser {
  const { passwordHash: _ph, ...rest } = u;
  return {
    ...rest,
    isFollowing: meId ? follows.some((f) => f.followerId === meId && f.followingId === u.id) : false,
    isBlocked: meId ? blocks.some((b) => b.blockerId === meId && b.blockedId === u.id) : false,
  };
}

function getAuthUser(store: MobileStore): StoredUser | null {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  const session = store.sessions.find((s) => s.token === token);
  if (!session) return null;
  return store.users.find((u) => u.id === session.userId && !u.isDeactivated) || null;
}

function hydratePost(store: MobileStore, p: StoredPost, meId?: number): HatPost {
  const authorRaw = store.users.find((u) => u.id === p.authorId) || store.users[0];
  const author = publicUser(authorRaw, meId, store.follows, store.blocks);
  const postComments = store.comments
    .filter((c) => c.postId === p.id)
    .map((c): HatComment => {
      const cu = store.users.find((u) => u.id === c.authorId);
      return {
        ...c,
        author: cu ? publicUser(cu, meId, store.follows, store.blocks) : null,
      };
    });
  const postReactions = store.reactions.filter((r) => r.postId === p.id);
  const breakdown = {
    like: postReactions.filter((r) => r.reactionType === 'like').length,
    spark: postReactions.filter((r) => r.reactionType === 'spark').length,
    insight: postReactions.filter((r) => r.reactionType === 'insight').length,
  };
  const myReaction = meId
    ? postReactions.find((r) => r.userId === meId)?.reactionType || null
    : null;
  const votes = store.pollVotes.filter((v) => v.postId === p.id);
  const pollTallies = (p.pollOptions || []).map(
    (_opt, idx) => votes.filter((v) => v.optionIndex === idx).length
  );
  const myVote = meId
    ? votes.find((v) => v.userId === meId)?.optionIndex ?? null
    : null;

  return {
    ...p,
    author,
    isFollowingAuthor: meId
      ? store.follows.some((f) => f.followerId === meId && f.followingId === p.authorId)
      : false,
    reactionCount: postReactions.length,
    reactionBreakdown: breakdown,
    userReaction: myReaction,
    commentCount: postComments.length,
    commentsPreview: postComments.slice(-3),
    pollTallies,
    totalPollVotes: votes.length,
    userVote: myVote,
    isBookmarked: meId
      ? store.bookmarks.some((b) => b.userId === meId && b.postId === p.id)
      : false,
    bookmarkCollection:
      meId
        ? store.bookmarks.find((b) => b.userId === meId && b.postId === p.id)?.collectionName ||
          null
        : null,
  };
}

function hydrateStories(store: MobileStore, meId?: number): HatStory[] {
  return store.stories.map((s) => {
    const authorRaw = store.users.find((u) => u.id === s.authorId) || store.users[0];
    return {
      id: s.id,
      authorId: s.authorId,
      mediaUrl: s.mediaUrl,
      mediaType: s.mediaType,
      caption: s.caption,
      textOverlay: s.textOverlay,
      audience: s.audience,
      isFeatured: s.isFeatured,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
      author: publicUser(authorRaw, meId, store.follows, store.blocks),
      viewCount: s.viewers.length,
      viewers: s.viewers
        .map((v) => {
          const vu = store.users.find((u) => u.id === v.userId);
          if (!vu) return null;
          return {
            ...publicUser(vu, meId, store.follows, store.blocks),
            reaction: v.reaction,
            viewedAt: v.viewedAt,
          };
        })
        .filter(Boolean) as HatStory['viewers'],
    };
  });
}

function hydrateChannels(store: MobileStore, meId?: number): HatChannel[] {
  return store.channels.map((ch) => ({
    id: ch.id,
    communityId: ch.communityId,
    slug: ch.slug,
    name: ch.name,
    description: ch.description,
    isPrivate: ch.isPrivate,
    ownerId: ch.ownerId,
    subscriberCount: ch.subscriberIds.length,
    isSubscribed: meId ? ch.subscriberIds.includes(meId) : false,
    posts: ch.posts.map((cp) => {
      const au = store.users.find((u) => u.id === cp.authorId) || store.users[0];
      return {
        ...cp,
        author: publicUser(au, meId, store.follows, store.blocks),
      };
    }),
  }));
}

function hydrateCommunities(store: MobileStore, meId?: number): HatCommunity[] {
  return store.communities.map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description,
    category: c.category,
    coverUrl: c.coverUrl,
    isPrivate: c.isPrivate,
    ownerId: c.ownerId,
    memberCount: c.memberIds.length,
    isMember: meId ? c.memberIds.includes(meId) : false,
    myRole: meId === c.ownerId ? 'owner' : meId && c.memberIds.includes(meId) ? 'member' : null,
    pendingRequestStatus: null,
    createdAt: c.createdAt,
  }));
}

function hydrateSpaces(store: MobileStore, meId?: number): HatSpace[] {
  return store.spaces.map((sp) => {
    const hostRaw = store.users.find((u) => u.id === sp.hostId) || store.users[0];
    return {
      ...sp,
      host: publicUser(hostRaw, meId, store.follows, store.blocks),
      messages: sp.messages.map((m) => {
        const au = store.users.find((u) => u.id === m.authorId) || store.users[0];
        return {
          ...m,
          author: publicUser(au, meId, store.follows, store.blocks),
        };
      }),
    };
  });
}

function hydrateConversations(store: MobileStore, meId: number): HatConversation[] {
  return store.conversations
    .filter((c) => c.memberIds.includes(meId))
    .map((c) => {
      const participants = c.memberIds
        .map((id) => store.users.find((u) => u.id === id))
        .filter((u): u is StoredUser => Boolean(u))
        .map((u) => publicUser(u, meId, store.follows, store.blocks));
      const convMsgs = store.messages.filter((m) => m.conversationId === c.id && !m.isDeleted);
      const lastMessage = convMsgs.length > 0 ? convMsgs[convMsgs.length - 1] : null;
      return {
        id: c.id,
        type: c.type,
        title: c.title,
        isPinned: c.isPinned,
        isArchived: c.isArchived,
        disappearSeconds: c.disappearSeconds,
        createdById: c.createdById,
        createdAt: c.createdAt,
        participants,
        lastMessage,
      };
    });
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\p{L}\p{N}_]+/gu) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 12);
}

function parseBody(options: RequestInit): any {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body);
  } catch {
    return {};
  }
}

export async function handleMobileStandaloneRequest<T = any>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const store = loadStore();
  const me = getAuthUser(store);
  const method = (options.method || 'GET').toUpperCase();
  const urlObj = new URL(rawPath, 'https://localhost');
  const pathname = urlObj.pathname;
  const searchParams = urlObj.searchParams;
  const body = parseBody(options);

  const requireMe = (): StoredUser => {
    if (!me) {
      throw new Error('يرجى تسجيل الدخول أولاً');
    }
    return me;
  };

  // ==================== HEALTH & AUTH ====================
  if (pathname === '/api/health' && method === 'GET') {
    return {
      ok: true,
      service: 'HATK-Mobile-Local',
      mode: 'on-device',
      timestamp: new Date().toISOString(),
    } as T;
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const cleanUsername = String(body.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.]/g, '');
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim() || cleanUsername;

    if (cleanUsername.length < 3) {
      throw new Error('اسم المستخدم يجب أن يكون 3 أحرف على الأقل (أحرف إنجليزية وأرقام فقط)');
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('البريد الإلكتروني غير صالح');
    }
    if (password.length < 6) {
      throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    }
    if (store.users.some((u) => (u.email || '').toLowerCase() === cleanEmail)) {
      throw new Error('البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة.');
    }
    if (store.users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      throw new Error('اسم المستخدم مستخدم بالفعل. اختر اسماً آخر.');
    }

    const id = store.nextId++;
    const now = new Date().toISOString();
    const passwordHash = await hashLocalPassword(password);
    const newUser: StoredUser = {
      id,
      email: cleanEmail,
      username: cleanUsername,
      displayName,
      bio: 'عضو في منصة هاتك HATK',
      websiteUrl: '',
      phoneNumber: '',
      avatarUrl: '',
      coverUrl: '',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: false,
      isDeactivated: false,
      role: 'user',
      isSuspended: false,
      publicKeyJwk: null,
      identityFingerprint: '',
      isOnline: true,
      lastSeenAt: now,
      createdAt: now,
      passwordHash,
    };

    store.users.push(newUser);
    store.preferences[id] = defaultPreferences();

    const token = `hatk_local_${randomHex(24)}`;
    store.sessions.push({ token, userId: id, createdAt: now });
    store.notifications.unshift({
      id: store.nextId++,
      recipientId: id,
      actorId: 2,
      type: 'welcome',
      entityId: null,
      message: 'مرحباً بك في هاتك HATK! بياناتك محفوظة محلياً على جهازك بأمان.',
      isRead: false,
      createdAt: now,
      actor: publicUser(store.users[0], id),
    });
    store.securityLogs.unshift({
      id: store.nextId++,
      userId: id,
      action: 'register',
      details: 'تم إنشاء الحساب محلياً على الجهاز',
      createdAt: now,
    });
    saveStore(store);

    return {
      token,
      user: { ...publicUser(newUser, id), email: newUser.email },
    } as T;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const cleanId = String(body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');
    const found = store.users.find(
      (u) =>
        (u.username.toLowerCase() === cleanId || (u.email || '').toLowerCase() === cleanId) &&
        Boolean(u.passwordHash)
    );
    if (!found || !(await verifyLocalPassword(password, found.passwordHash))) {
      throw new Error('بيانات الدخول غير صحيحة');
    }
    if (found.isSuspended) {
      throw new Error('تم تعليق هذا الحساب');
    }
    found.isDeactivated = false;
    found.isOnline = true;
    found.lastSeenAt = new Date().toISOString();

    const token = `hatk_local_${randomHex(24)}`;
    store.sessions.push({ token, userId: found.id, createdAt: found.lastSeenAt });
    store.securityLogs.unshift({
      id: store.nextId++,
      userId: found.id,
      action: 'login',
      details: 'تسجيل دخول محلي على الهاتف',
      createdAt: found.lastSeenAt,
    });
    saveStore(store);

    return {
      token,
      user: { ...publicUser(found, found.id), email: found.email },
    } as T;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      store.sessions = store.sessions.filter((s) => s.token !== token);
      saveStore(store);
    }
    return { success: true } as T;
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const user = requireMe();
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 6) {
      throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
    }
    if (!(await verifyLocalPassword(currentPassword, user.passwordHash))) {
      throw new Error('كلمة المرور الحالية غير صحيحة');
    }
    user.passwordHash = await hashLocalPassword(newPassword);
    store.securityLogs.unshift({
      id: store.nextId++,
      userId: user.id,
      action: 'password_change',
      details: 'تم تحديث كلمة المرور المحلية',
      createdAt: new Date().toISOString(),
    });
    saveStore(store);
    return { success: true } as T;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = requireMe();
    const prefs = store.preferences[user.id] || defaultPreferences();
    return {
      user: { ...publicUser(user, user.id), email: user.email },
      preferences: prefs,
    } as T;
  }

  // ==================== PROFILE & SETTINGS ====================
  if (pathname === '/api/me' && method === 'GET') {
    const user = requireMe();
    const prefs = store.preferences[user.id] || defaultPreferences();
    const followersCount = store.follows.filter((f) => f.followingId === user.id).length;
    const followingCount = store.follows.filter((f) => f.followerId === user.id).length;
    const postsCount = store.posts.filter((p) => p.authorId === user.id).length;
    return {
      user: { ...publicUser(user, user.id), email: user.email },
      stats: { followersCount, followingCount, postsCount },
      preferences: prefs,
    } as T;
  }

  if (pathname === '/api/me' && method === 'PATCH') {
    const user = requireMe();
    const fields = [
      'displayName',
      'bio',
      'websiteUrl',
      'phoneNumber',
      'avatarUrl',
      'coverUrl',
      'voiceIntroData',
      'voiceIntroDuration',
      'isPrivate',
      'publicKeyJwk',
      'identityFingerprint',
    ] as const;
    for (const f of fields) {
      if (body[f] !== undefined) {
        (user as any)[f] = body[f];
      }
    }
    if (typeof body.username === 'string' && body.username.trim()) {
      const nextUn = body.username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
      if (
        nextUn.length >= 3 &&
        !store.users.some((u) => u.id !== user.id && u.username.toLowerCase() === nextUn)
      ) {
        user.username = nextUn;
      }
    }
    saveStore(store);
    return { user: { ...publicUser(user, user.id), email: user.email } } as T;
  }

  if (pathname === '/api/me' && method === 'DELETE') {
    const user = requireMe();
    store.users = store.users.filter((u) => u.id !== user.id);
    store.posts = store.posts.filter((p) => p.authorId !== user.id);
    store.sessions = store.sessions.filter((s) => s.userId !== user.id);
    saveStore(store);
    return { success: true } as T;
  }

  if (pathname === '/api/me/preferences' && method === 'PATCH') {
    const user = requireMe();
    const cur = store.preferences[user.id] || defaultPreferences();
    const next: UserPreferences = {
      ...cur,
      ...body,
      extendedSettings: {
        ...(cur.extendedSettings || {}),
        ...(body.extendedSettings || {}),
      },
    };
    store.preferences[user.id] = next;
    saveStore(store);
    return { preferences: next } as T;
  }

  if (pathname === '/api/me/activity' && method === 'GET') {
    const user = requireMe();
    const prefs = store.preferences[user.id] || defaultPreferences();
    const hiddenIds = new Set(prefs.notInterestedPostIds || []);
    const restrictedIds = new Set(prefs.extendedSettings?.restrictedUserIds || []);
    return {
      activitySummary: {
        postsCount: store.posts.filter((p) => p.authorId === user.id).length,
        commentsCount: store.comments.filter((c) => c.authorId === user.id).length,
        likesGivenCount: store.reactions.filter((r) => r.userId === user.id).length,
        bookmarksCount: store.bookmarks.filter((b) => b.userId === user.id).length,
        storiesCount: store.stories.filter((s) => s.authorId === user.id).length,
      },
      archivedStories: store.stories.filter((s) => s.authorId === user.id),
      hiddenPosts: store.posts
        .filter((p) => hiddenIds.has(p.id))
        .map((p) => ({ id: p.id, content: p.content, createdAt: p.createdAt })),
      restrictedUsers: store.users
        .filter((u) => restrictedIds.has(u.id))
        .map((u) => publicUser(u, user.id)),
      securityLogs: store.securityLogs.filter((l) => l.userId === user.id),
    } as T;
  }

  if (pathname === '/api/me/export' && method === 'GET') {
    const user = requireMe();
    return {
      exportedAt: new Date().toISOString(),
      platform: 'HATK Mobile Local',
      user: publicUser(user, user.id),
      posts: store.posts.filter((p) => p.authorId === user.id),
      bookmarks: store.bookmarks.filter((b) => b.userId === user.id),
    } as T;
  }

  if (pathname === '/api/me/deactivate' && method === 'POST') {
    const user = requireMe();
    user.isDeactivated = true;
    store.sessions = store.sessions.filter((s) => s.userId !== user.id);
    saveStore(store);
    return { success: true } as T;
  }

  if (pathname === '/api/me/verification-request' && method === 'POST') {
    const user = requireMe();
    store.securityLogs.unshift({
      id: store.nextId++,
      userId: user.id,
      action: 'verification_request',
      details: 'تم إرسال طلب التوثيق المحلي بنجاح',
      createdAt: new Date().toISOString(),
    });
    saveStore(store);
    return { success: true } as T;
  }

  if (pathname === '/api/me/sessions/revoke-others' && method === 'POST') {
    const user = requireMe();
    const token = localStorage.getItem(TOKEN_KEY);
    store.sessions = store.sessions.filter((s) => s.userId !== user.id || s.token === token);
    saveStore(store);
    return { preferences: store.preferences[user.id] || defaultPreferences() } as T;
  }

  if (pathname.startsWith('/api/me/unhide-post/') && method === 'POST') {
    const user = requireMe();
    const postId = Number(pathname.split('/').pop());
    const prefs = store.preferences[user.id] || defaultPreferences();
    prefs.notInterestedPostIds = (prefs.notInterestedPostIds || []).filter((id) => id !== postId);
    store.preferences[user.id] = prefs;
    saveStore(store);
    return { success: true } as T;
  }

  // ==================== FEED & CURATED FEED ====================
  if (pathname === '/api/feed' && method === 'GET') {
    const mode = searchParams.get('mode') || 'foryou';
    const hashtag = (searchParams.get('hashtag') || '').trim().toLowerCase();
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 40)));
    const offset = Math.max(0, Number(searchParams.get('offset') || 0));

    const hiddenSet = new Set(
      me ? store.preferences[me.id]?.notInterestedPostIds || [] : []
    );
    const blockedSet = new Set(
      me ? store.blocks.filter((b) => b.blockerId === me.id).map((b) => b.blockedId) : []
    );
    const followingSet = new Set(
      me ? store.follows.filter((f) => f.followerId === me.id).map((f) => f.followingId) : []
    );

    let filtered = store.posts.filter(
      (p) => !hiddenSet.has(p.id) && !blockedSet.has(p.authorId)
    );

    if (mode === 'following' && me) {
      filtered = filtered.filter((p) => followingSet.has(p.authorId) || p.authorId === me.id);
    }
    if (hashtag) {
      filtered = filtered.filter(
        (p) =>
          p.hashtags.some((h) => h.toLowerCase() === hashtag) ||
          p.content.toLowerCase().includes(`#${hashtag}`)
      );
    }
    if (q) {
      filtered = filtered.filter(
        (p) =>
          p.content.toLowerCase().includes(q) ||
          p.pollQuestion.toLowerCase().includes(q) ||
          p.hashtags.some((h) => h.toLowerCase().includes(q))
      );
    }

    const sorted = [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const slice = sorted.slice(offset, offset + limit);
    return {
      posts: slice.map((p) => hydratePost(store, p, me?.id)),
      hasMore: offset + limit < sorted.length,
    } as T;
  }

  if (pathname === '/api/curated-feed' && method === 'GET') {
    const tab = searchParams.get('tab') || 'all';
    const items = store.curatedItems
      .filter((item) => !item.isHidden)
      .filter((item) => {
        if (tab === 'all') return true;
        if (tab === 'hatk' || tab === 'x' || tab === 'instagram') return item.source === tab;
        return item.category === tab;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
    return { items } as T;
  }

  // ==================== POSTS ====================
  if (pathname === '/api/posts' && method === 'POST') {
    const user = requireMe();
    const content = String(body.content || '').trim();
    const postType = body.postType || 'text';
    const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls : [];
    const hashtags = Array.isArray(body.hashtags) && body.hashtags.length > 0
      ? body.hashtags
      : extractHashtags(content);
    const now = new Date().toISOString();
    const newPost: StoredPost = {
      id: store.nextId++,
      authorId: user.id,
      content,
      postType,
      mediaUrls,
      locationTag: String(body.locationTag || ''),
      hashtags,
      quotePostId: body.quotePostId || null,
      repostOfId: body.repostOfId || null,
      pollQuestion: String(body.pollQuestion || ''),
      pollOptions: Array.isArray(body.pollOptions) ? body.pollOptions : [],
      isShortVideo: Boolean(body.isShortVideo || postType === 'moment'),
      communityId: body.communityId || null,
      viewsCount: 1,
      expiresAt: body.expiresAt || null,
      scheduledFor: body.scheduledFor || null,
      createdAt: now,
      updatedAt: now,
    };
    store.posts.unshift(newPost);
    saveStore(store);
    return { post: hydratePost(store, newPost, user.id) } as T;
  }

  const postMatch = pathname.match(/^\/api\/posts\/(\d+)(?:\/([a-z-]+))?$/);
  if (postMatch) {
    const postId = Number(postMatch[1]);
    const action = postMatch[2];
    const post = store.posts.find((p) => p.id === postId);

    if (!action && method === 'DELETE') {
      const user = requireMe();
      if (!post || (post.authorId !== user.id && user.role !== 'admin')) {
        throw new Error('غير مصرح لك بحذف هذا المنشور');
      }
      store.posts = store.posts.filter((p) => p.id !== postId);
      saveStore(store);
      return { success: true } as T;
    }

    if (action === 'view' && method === 'POST') {
      if (post) {
        post.viewsCount = (post.viewsCount || 0) + 1;
        saveStore(store);
      }
      return { viewsCount: post?.viewsCount || 0 } as T;
    }

    if (action === 'react' && method === 'POST') {
      const user = requireMe();
      const reactionType = body.reactionType || 'like';
      const existingIdx = store.reactions.findIndex(
        (r) => r.postId === postId && r.userId === user.id
      );
      if (existingIdx >= 0) {
        if (store.reactions[existingIdx].reactionType === reactionType) {
          store.reactions.splice(existingIdx, 1);
        } else {
          store.reactions[existingIdx].reactionType = reactionType;
        }
      } else {
        store.reactions.push({ postId, userId: user.id, reactionType });
      }
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'vote' && method === 'POST') {
      const user = requireMe();
      const optionIndex = Number(body.optionIndex);
      const existing = store.pollVotes.find((v) => v.postId === postId && v.userId === user.id);
      if (existing) {
        existing.optionIndex = optionIndex;
      } else {
        store.pollVotes.push({ postId, userId: user.id, optionIndex });
      }
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'bookmark' && method === 'POST') {
      const user = requireMe();
      const existingIdx = store.bookmarks.findIndex(
        (b) => b.postId === postId && b.userId === user.id
      );
      let bookmarked = false;
      if (existingIdx >= 0) {
        store.bookmarks.splice(existingIdx, 1);
      } else {
        store.bookmarks.push({
          postId,
          userId: user.id,
          collectionName: String(body.collectionName || 'Saved'),
          createdAt: new Date().toISOString(),
        });
        bookmarked = true;
      }
      saveStore(store);
      return { bookmarked } as T;
    }

    if (action === 'not-interested' && method === 'POST') {
      const user = requireMe();
      const prefs = store.preferences[user.id] || defaultPreferences();
      if (!prefs.notInterestedPostIds.includes(postId)) {
        prefs.notInterestedPostIds.push(postId);
      }
      store.preferences[user.id] = prefs;
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'comments' && method === 'GET') {
      const list = store.comments
        .filter((c) => c.postId === postId)
        .map((c) => {
          const au = store.users.find((u) => u.id === c.authorId);
          return {
            ...c,
            author: au ? publicUser(au, me?.id, store.follows, store.blocks) : null,
          };
        });
      return { comments: list } as T;
    }

    if (action === 'comments' && method === 'POST') {
      const user = requireMe();
      const newComment: StoredComment = {
        id: store.nextId++,
        postId,
        authorId: user.id,
        parentId: body.parentId || null,
        content: String(body.content || ''),
        voiceAudioUrl: String(body.voiceAudioUrl || ''),
        voiceDuration: Number(body.voiceDuration || 0),
        createdAt: new Date().toISOString(),
      };
      store.comments.push(newComment);
      saveStore(store);
      return {
        comment: {
          ...newComment,
          author: publicUser(user, user.id, store.follows, store.blocks),
        },
      } as T;
    }
  }

  // ==================== STORIES ====================
  if (pathname === '/api/stories' && method === 'GET') {
    return { stories: hydrateStories(store, me?.id) } as T;
  }

  if (pathname === '/api/stories' && method === 'POST') {
    const user = requireMe();
    const now = new Date();
    const newStory: StoredStory = {
      id: store.nextId++,
      authorId: user.id,
      mediaUrl: String(body.mediaUrl || ''),
      mediaType: body.mediaType || 'photo',
      caption: String(body.caption || ''),
      textOverlay: String(body.textOverlay || ''),
      audience: body.audience || 'public',
      isFeatured: false,
      expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString(),
      createdAt: now.toISOString(),
      viewers: [],
    };
    store.stories.unshift(newStory);
    saveStore(store);
    return { story: hydrateStories(store, user.id)[0] } as T;
  }

  const storyMatch = pathname.match(/^\/api\/stories\/(\d+)(?:\/([a-z-]+))?$/);
  if (storyMatch) {
    const storyId = Number(storyMatch[1]);
    const action = storyMatch[2];
    const story = store.stories.find((s) => s.id === storyId);

    if (!action && method === 'DELETE') {
      const user = requireMe();
      store.stories = store.stories.filter((s) => !(s.id === storyId && s.authorId === user.id));
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'view' && method === 'POST' && story && me) {
      const existing = story.viewers.find((v) => v.userId === me.id);
      if (existing) {
        if (body.reaction) existing.reaction = String(body.reaction);
        existing.viewedAt = new Date().toISOString();
      } else {
        story.viewers.push({
          userId: me.id,
          reaction: String(body.reaction || ''),
          viewedAt: new Date().toISOString(),
        });
      }
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'reply' && method === 'POST') {
      requireMe();
      return { ok: true } as T;
    }
  }

  // ==================== EXPLORE & USERS ====================
  if (pathname === '/api/explore' && method === 'GET') {
    const tagCounts = new Map<string, number>();
    for (const p of store.posts) {
      for (const h of p.hashtags) {
        const key = h.toLowerCase();
        tagCounts.set(key, (tagCounts.get(key) || 0) + 1);
      }
    }
    const trendingHashtags = Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const hydrated = store.posts.map((p) => hydratePost(store, p, me?.id));
    const shortVideos = hydrated.filter((p) => p.isShortVideo || p.postType === 'moment');
    return {
      trendingHashtags,
      shortVideos,
      popularPosts: hydrated,
    } as T;
  }

  if (pathname === '/api/users' && method === 'GET') {
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const list = store.users
      .filter((u) => !u.isDeactivated)
      .filter(
        (u) =>
          !q ||
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          u.bio.toLowerCase().includes(q)
      )
      .map((u) => publicUser(u, me?.id, store.follows, store.blocks));
    return { users: list } as T;
  }

  const userMatch = pathname.match(/^\/api\/users\/(\d+)(?:\/([a-z-]+))?$/);
  if (userMatch) {
    const targetId = Number(userMatch[1]);
    const action = userMatch[2];
    const target = store.users.find((u) => u.id === targetId);

    if (!action && method === 'GET') {
      if (!target) throw new Error('المستخدم غير موجود');
      const followers = store.follows
        .filter((f) => f.followingId === targetId)
        .map((f) => store.users.find((u) => u.id === f.followerId))
        .filter((u): u is StoredUser => Boolean(u))
        .map((u) => publicUser(u, me?.id, store.follows, store.blocks));
      const following = store.follows
        .filter((f) => f.followerId === targetId)
        .map((f) => store.users.find((u) => u.id === f.followingId))
        .filter((u): u is StoredUser => Boolean(u))
        .map((u) => publicUser(u, me?.id, store.follows, store.blocks));
      const userPosts = store.posts
        .filter((p) => p.authorId === targetId)
        .map((p) => hydratePost(store, p, me?.id));
      return {
        user: publicUser(target, me?.id, store.follows, store.blocks),
        stats: {
          followersCount: followers.length,
          followingCount: following.length,
          postsCount: userPosts.length,
        },
        posts: userPosts,
        followers,
        following,
      } as T;
    }

    if (action === 'follow' && method === 'POST') {
      const user = requireMe();
      const idx = store.follows.findIndex(
        (f) => f.followerId === user.id && f.followingId === targetId
      );
      let following = false;
      if (idx >= 0) {
        store.follows.splice(idx, 1);
      } else {
        store.follows.push({ followerId: user.id, followingId: targetId });
        following = true;
      }
      saveStore(store);
      return { following } as T;
    }

    if (action === 'block' && method === 'POST') {
      const user = requireMe();
      const idx = store.blocks.findIndex(
        (b) => b.blockerId === user.id && b.blockedId === targetId
      );
      let blocked = false;
      if (idx >= 0) {
        store.blocks.splice(idx, 1);
      } else {
        store.blocks.push({ blockerId: user.id, blockedId: targetId });
        blocked = true;
      }
      saveStore(store);
      return { blocked } as T;
    }
  }

  if (pathname === '/api/blocks' && method === 'GET') {
    const user = requireMe();
    const blockedUsers = store.blocks
      .filter((b) => b.blockerId === user.id)
      .map((b) => store.users.find((u) => u.id === b.blockedId))
      .filter((u): u is StoredUser => Boolean(u))
      .map((u) => publicUser(u, user.id, store.follows, store.blocks));
    return { blockedUsers } as T;
  }

  if (pathname === '/api/bookmarks' && method === 'GET') {
    const user = requireMe();
    const bookmarks = store.bookmarks
      .filter((b) => b.userId === user.id)
      .map((b) => {
        const post = store.posts.find((p) => p.id === b.postId);
        if (!post) return null;
        return {
          ...b,
          post: hydratePost(store, post, user.id),
        };
      })
      .filter(Boolean);
    return { bookmarks } as T;
  }

  // ==================== NOTIFICATIONS ====================
  if (pathname === '/api/notifications' && method === 'GET') {
    const user = requireMe();
    return {
      notifications: store.notifications.filter((n) => n.recipientId === user.id),
    } as T;
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const user = requireMe();
    store.notifications.forEach((n) => {
      if (n.recipientId === user.id) n.isRead = true;
    });
    saveStore(store);
    return { ok: true } as T;
  }

  // ==================== CHAT & MESSAGES ====================
  if (pathname === '/api/conversations' && method === 'GET') {
    const user = requireMe();
    return { conversations: hydrateConversations(store, user.id) } as T;
  }

  if (pathname === '/api/conversations' && method === 'POST') {
    const user = requireMe();
    const participantIds = Array.isArray(body.participantIds)
      ? [...new Set([user.id, ...body.participantIds.map(Number)])]
      : [user.id];
    const conv = {
      id: store.nextId++,
      type: (body.type || 'direct') as 'direct' | 'group' | 'secret',
      title: String(body.title || ''),
      isPinned: false,
      isArchived: false,
      disappearSeconds: Number(body.disappearSeconds || 0),
      createdById: user.id,
      memberIds: participantIds,
      createdAt: new Date().toISOString(),
    };
    store.conversations.unshift(conv);
    saveStore(store);
    return { conversation: hydrateConversations(store, user.id)[0] } as T;
  }

  const convMatch = pathname.match(/^\/api\/conversations\/(\d+)(?:\/([a-z-]+))?$/);
  if (convMatch) {
    const convId = Number(convMatch[1]);
    const action = convMatch[2];
    const user = requireMe();
    const conv = store.conversations.find((c) => c.id === convId);

    if (!action && method === 'PATCH' && conv) {
      if (body.isPinned !== undefined) conv.isPinned = Boolean(body.isPinned);
      if (body.isArchived !== undefined) conv.isArchived = Boolean(body.isArchived);
      if (body.title !== undefined) conv.title = String(body.title);
      if (body.disappearSeconds !== undefined)
        conv.disappearSeconds = Number(body.disappearSeconds);
      saveStore(store);
      return {
        conversation: hydrateConversations(store, user.id).find((c) => c.id === convId),
      } as T;
    }

    if (action === 'messages' && method === 'GET') {
      const list = store.messages.filter((m) => m.conversationId === convId);
      return { messages: list } as T;
    }

    if (action === 'messages' && method === 'POST') {
      const msg: HatMessage = {
        id: store.nextId++,
        conversationId: convId,
        senderId: user.id,
        isEncrypted: Boolean(body.isEncrypted),
        ciphertext: String(body.ciphertext || ''),
        iv: String(body.iv || ''),
        senderPublicKeyJwk: body.senderPublicKeyJwk || null,
        plaintext: String(body.plaintext || ''),
        messageType: body.messageType || 'text',
        attachmentUrl: String(body.attachmentUrl || ''),
        attachmentName: String(body.attachmentName || ''),
        replyToId: body.replyToId || null,
        reactions: {},
        deliverAt: body.deliverAt || null,
        expiresAt: body.expiresAt || null,
        isDeleted: false,
        editedAt: null,
        createdAt: new Date().toISOString(),
        sender: publicUser(user, user.id, store.follows, store.blocks),
      };
      store.messages.push(msg);
      saveStore(store);
      return { message: msg } as T;
    }
  }

  const msgMatch = pathname.match(/^\/api\/messages\/(\d+)(?:\/([a-z-]+))?$/);
  if (msgMatch) {
    const msgId = Number(msgMatch[1]);
    const action = msgMatch[2];
    const user = requireMe();
    const msg = store.messages.find((m) => m.id === msgId);

    if (!action && method === 'PATCH' && msg) {
      if (body.plaintext !== undefined) msg.plaintext = String(body.plaintext);
      if (body.ciphertext !== undefined) msg.ciphertext = String(body.ciphertext);
      if (body.iv !== undefined) msg.iv = String(body.iv);
      msg.editedAt = new Date().toISOString();
      saveStore(store);
      return { message: msg } as T;
    }

    if (!action && method === 'DELETE' && msg) {
      msg.isDeleted = true;
      msg.plaintext = '';
      saveStore(store);
      return { ok: true } as T;
    }

    if (action === 'react' && method === 'POST' && msg) {
      const emoji = String(body.emoji || '❤️');
      const arr = msg.reactions[emoji] || [];
      if (arr.includes(user.id)) {
        msg.reactions[emoji] = arr.filter((id) => id !== user.id);
      } else {
        msg.reactions[emoji] = [...arr, user.id];
      }
      saveStore(store);
      return { message: msg } as T;
    }

    if (action === 'forward' && method === 'POST' && msg) {
      const targetConvId = Number(body.targetConversationId);
      const copy: HatMessage = {
        ...msg,
        id: store.nextId++,
        conversationId: targetConvId,
        senderId: user.id,
        createdAt: new Date().toISOString(),
        sender: publicUser(user, user.id, store.follows, store.blocks),
      };
      store.messages.push(copy);
      saveStore(store);
      return { message: copy } as T;
    }
  }

  // ==================== CHANNELS, COMMUNITIES, SPACES ====================
  if (pathname === '/api/channels' && method === 'GET') {
    return { channels: hydrateChannels(store, me?.id) } as T;
  }

  if (pathname === '/api/channels' && method === 'POST') {
    const user = requireMe();
    const ch = {
      id: store.nextId++,
      communityId: body.communityId || null,
      slug: String(body.name || 'channel').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + store.nextId,
      name: String(body.name || 'New Channel'),
      description: String(body.description || ''),
      isPrivate: Boolean(body.isPrivate),
      ownerId: user.id,
      subscriberIds: [user.id],
      posts: [],
    };
    store.channels.unshift(ch);
    saveStore(store);
    return { channel: hydrateChannels(store, user.id)[0] } as T;
  }

  const chanMatch = pathname.match(/^\/api\/channels\/(\d+)\/(subscribe|posts)$/);
  if (chanMatch) {
    const chanId = Number(chanMatch[1]);
    const action = chanMatch[2];
    const user = requireMe();
    const ch = store.channels.find((c) => c.id === chanId);
    if (ch && action === 'subscribe' && method === 'POST') {
      const exists = ch.subscriberIds.includes(user.id);
      ch.subscriberIds = exists
        ? ch.subscriberIds.filter((id) => id !== user.id)
        : [...ch.subscriberIds, user.id];
      saveStore(store);
      return { subscribed: !exists } as T;
    }
    if (ch && action === 'posts' && method === 'POST') {
      const post = {
        id: store.nextId++,
        channelId: ch.id,
        authorId: user.id,
        content: String(body.content || ''),
        mediaUrl: String(body.mediaUrl || ''),
        reactions: {},
        createdAt: new Date().toISOString(),
      };
      ch.posts.unshift(post);
      saveStore(store);
      return { post } as T;
    }
  }

  if (pathname.startsWith('/api/channel-posts/') && method === 'POST') {
    const cpId = Number(pathname.split('/')[3]);
    const emoji = String(body.emoji || '🔥');
    for (const ch of store.channels) {
      const cp = ch.posts.find((p) => p.id === cpId);
      if (cp) {
        cp.reactions[emoji] = (cp.reactions[emoji] || 0) + 1;
        saveStore(store);
        break;
      }
    }
    return { ok: true } as T;
  }

  if (pathname === '/api/communities' && method === 'GET') {
    return { communities: hydrateCommunities(store, me?.id) } as T;
  }

  if (pathname === '/api/communities' && method === 'POST') {
    const user = requireMe();
    const comm = {
      id: store.nextId++,
      slug: String(body.name || 'community').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + store.nextId,
      name: String(body.name || 'New Community'),
      description: String(body.description || ''),
      category: String(body.category || 'General'),
      coverUrl: String(body.coverUrl || ''),
      isPrivate: Boolean(body.isPrivate),
      ownerId: user.id,
      memberIds: [user.id],
      createdAt: new Date().toISOString(),
    };
    store.communities.unshift(comm);
    saveStore(store);
    return { community: hydrateCommunities(store, user.id)[0] } as T;
  }

  const commMatch = pathname.match(/^\/api\/communities\/(\d+)(?:\/(join))?$/);
  if (commMatch) {
    const commId = Number(commMatch[1]);
    const action = commMatch[2];
    const comm = store.communities.find((c) => c.id === commId);
    if (!comm) throw new Error('المجتمع غير موجود');
    if (!action && method === 'GET') {
      const members = comm.memberIds
        .map((id) => store.users.find((u) => u.id === id))
        .filter((u): u is StoredUser => Boolean(u))
        .map((u, idx) => ({
          id: idx + 1,
          userId: u.id,
          role: u.id === comm.ownerId ? 'owner' : 'member',
          joinedAt: comm.createdAt,
          user: publicUser(u, me?.id, store.follows, store.blocks),
        }));
      return {
        community: hydrateCommunities(store, me?.id).find((c) => c.id === commId),
        members,
        joinRequests: [],
        posts: store.posts
          .filter((p) => p.communityId === commId)
          .map((p) => hydratePost(store, p, me?.id)),
      } as T;
    }
    if (action === 'join' && method === 'POST') {
      const user = requireMe();
      const exists = comm.memberIds.includes(user.id);
      comm.memberIds = exists
        ? comm.memberIds.filter((id) => id !== user.id)
        : [...comm.memberIds, user.id];
      saveStore(store);
      return { joined: !exists, pending: false } as T;
    }
  }

  if (pathname === '/api/spaces' && method === 'GET') {
    return { spaces: hydrateSpaces(store, me?.id) } as T;
  }

  if (pathname === '/api/spaces' && method === 'POST') {
    const user = requireMe();
    const sp = {
      id: store.nextId++,
      communityId: body.communityId || null,
      hostId: user.id,
      title: String(body.title || 'HATK Space'),
      topic: String(body.topic || 'Community'),
      streamType: (body.streamType || 'audio') as 'audio' | 'video',
      description: String(body.description || ''),
      invitedGuestIds: [],
      activeSpeakerIds: [user.id],
      mutedUserIds: [],
      viewerCount: 1,
      isLive: true,
      createdAt: new Date().toISOString(),
      messages: [],
    };
    store.spaces.unshift(sp);
    saveStore(store);
    return { space: hydrateSpaces(store, user.id)[0] } as T;
  }

  const spaceMatch = pathname.match(/^\/api\/spaces\/(\d+)\/(messages|react|stage|invite|end)$/);
  if (spaceMatch) {
    const spaceId = Number(spaceMatch[1]);
    const action = spaceMatch[2];
    const user = requireMe();
    const sp = store.spaces.find((s) => s.id === spaceId);
    if (!sp) throw new Error('المساحة غير موجودة');
    if (action === 'messages' && method === 'POST') {
      const msg = {
        id: store.nextId++,
        spaceId,
        authorId: user.id,
        content: String(body.content || ''),
        createdAt: new Date().toISOString(),
      };
      sp.messages.push(msg);
      saveStore(store);
      return {
        message: {
          ...msg,
          author: publicUser(user, user.id, store.follows, store.blocks),
        },
      } as T;
    }
    if (action === 'react' && method === 'POST') {
      return { ok: true } as T;
    }
    if (action === 'stage' && method === 'POST') {
      if (!sp.activeSpeakerIds.includes(user.id)) {
        sp.activeSpeakerIds.push(user.id);
      }
      saveStore(store);
      return { space: hydrateSpaces(store, user.id).find((s) => s.id === spaceId) } as T;
    }
    if (action === 'invite' && method === 'POST') {
      const guestId = Number(body.userId);
      if (guestId && !sp.invitedGuestIds.includes(guestId)) {
        sp.invitedGuestIds.push(guestId);
      }
      saveStore(store);
      return { space: hydrateSpaces(store, user.id).find((s) => s.id === spaceId) } as T;
    }
    if (action === 'end' && method === 'POST') {
      sp.isLive = false;
      saveStore(store);
      return { ok: true } as T;
    }
  }

  // ==================== REPORTS, TRANSLATE, CREATOR STUDIO ====================
  if (pathname === '/api/reports' && method === 'POST') {
    const user = requireMe();
    store.reports.push({
      id: store.nextId++,
      reporterId: user.id,
      targetType: String(body.targetType || 'post'),
      targetId: Number(body.targetId || 0),
      reason: String(body.reason || ''),
      createdAt: new Date().toISOString(),
    });
    saveStore(store);
    return { ok: true } as T;
  }

  if (pathname === '/api/translate' && method === 'POST') {
    throw new Error('الترجمة الذكية تتطلب الاتصال بخادم HATK السحابي.');
  }

  if (pathname === '/api/creator-studio' && method === 'GET') {
    const user = requireMe();
    const myPosts = store.posts
      .filter((p) => p.authorId === user.id)
      .map((p) => hydratePost(store, p, user.id));
    const totalViews = myPosts.reduce((acc, p) => acc + (p.viewsCount || 0), 0);
    const totalReactions = myPosts.reduce((acc, p) => acc + p.reactionCount, 0);
    const totalComments = myPosts.reduce((acc, p) => acc + p.commentCount, 0);
    const followersCount = store.follows.filter((f) => f.followingId === user.id).length;

    return {
      summary: {
        totalPosts: myPosts.length,
        totalViews,
        weeklyViews: totalViews,
        monthlyViews: totalViews,
        totalReactions,
        totalComments,
        engagementRate: totalViews > 0 ? Math.round(((totalReactions + totalComments) / totalViews) * 100) : 0,
        followersCount,
        weeklyNewFollowers: followersCount,
        monthlyNewFollowers: followersCount,
      },
      breakdownByType: ['text', 'photo', 'video', 'moment', 'poll'].map((type) => {
        const subset = myPosts.filter((p) => p.postType === type);
        return {
          type,
          count: subset.length,
          views: subset.reduce((a, p) => a + (p.viewsCount || 0), 0),
          engagements: subset.reduce((a, p) => a + p.reactionCount + p.commentCount, 0),
        };
      }),
      weeklySeries: [],
      topPosts: myPosts.map((p) => ({
        ...p,
        engagements: p.reactionCount + p.commentCount,
      })),
    } as T;
  }

  throw new Error('هذه الميزة تتطلب ربط التطبيق بخادم HATK عام عبر HTTPS.');
}
