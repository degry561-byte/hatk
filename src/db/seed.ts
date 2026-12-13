import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  channelMembers,
  channelPosts,
  channels,
  comments,
  communities,
  communityMembers,
  conversationMembers,
  conversations,
  curatedItems,
  curationConfig,
  follows,
  messages,
  notifications,
  postReactions,
  posts,
  spaceMessages,
  spaces,
  stories,
  userPreferences,
  users,
} from './schema.ts';

import { hashPassword } from '../storage/authEngine.ts';
import { readTable, writeTable } from '../storage/engine.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) {
    return seedPromise;
  }
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    console.error('Seed error:', err);
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // Always guarantee the local admin account exists with a valid Argon2id hash
  const existingUsers = await readTable<any>('users');
  const hasAdmin = existingUsers.some(
    (u) => u.username === 'admin' && typeof u.passwordHash === 'string' && u.passwordHash.startsWith('$argon2')
  );
  if (!hasAdmin) {
    const adminHash = await hashPassword('admin123');
    const cleanUsers = existingUsers.filter(
      (u) => u.username !== 'admin' && !String(u.username || '').startsWith('test_user_')
    );
    const maxId = cleanUsers.reduce((m, u) => Math.max(m, Number(u.id) || 0), 0);
    cleanUsers.unshift({
      id: maxId + 1,
      uid: 'hat_admin_master',
      email: 'degry561@gmail.com',
      username: 'admin',
      displayName: 'HATK Administrator',
      passwordHash: adminHash,
      bio: 'HATK Platform Administrator',
      websiteUrl: '',
      phoneNumber: '',
      avatarUrl: '',
      coverUrl: '',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: true,
      isDeactivated: false,
      role: 'admin',
      isSuspended: false,
      publicKeyJwk: null,
      identityFingerprint: '',
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    });
    await writeTable('users', cleanUsers);
  }

  const existingCurated = await db.select({ id: curatedItems.id }).from(curatedItems).limit(1);
  if (existingCurated.length === 0) {
    await db.insert(curatedItems).values([
      {
        source: 'hatk',
        category: 'news',
        title: 'إطلاق منصة هاتك HATK الرسمية',
        content: 'انطلاق منصة هاتك HATK لتكون الوجهة الاجتماعية الأولى في العراق والعالم العربي بتصميم أسود فاخر، تشفير E2EE، ومحادثات وقنوات فورية. #HATK #العراق',
        mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
        authorName: 'إدارة هاتك',
        authorHandle: '@hatk_official',
        authorAvatar: '/pwa-192x192.png',
        sourceUrl: 'https://hatk.app',
        isEditorial: true,
        isLiveFetched: false,
        isPinned: true,
      },
      {
        source: 'x',
        category: 'tech',
        title: 'أهم تطورات الذكاء الاصطناعي وهندسة النظم',
        content: 'نظرة معمقة على كيفية دمج نماذج اللغة الحديثة في البنى التحتية الموزعة لضمان استجابة فائقة السرية والسرعة. #Tech #AI #Programming',
        mediaUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
        authorName: 'تارق حداد',
        authorHandle: '@tariq_dev',
        authorAvatar: '/src/assets/images/avatar_tariq_dev_1796351199897.jpg',
        sourceUrl: 'https://twitter.com/tariq_dev/status/example',
        isEditorial: true,
        isLiveFetched: false,
        isPinned: false,
      },
      {
        source: 'instagram',
        category: 'entertainment',
        title: 'معرض العمارة والتصميم المعاصر في دبي',
        content: 'جولة بصرية في أحدث المشاريع المعمارية المستدامة التي تجمع بين التراث والابتكار الرقمي الحديث. #Architecture #Design #Dubai',
        mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
        authorName: 'نادية المنصور',
        authorHandle: '@nadia.studio',
        authorAvatar: '/src/assets/images/avatar_nadia_creator_1796351199241.jpg',
        sourceUrl: 'https://instagram.com/p/example',
        isEditorial: true,
        isLiveFetched: false,
        isPinned: false,
      },
      {
        source: 'x',
        category: 'sports',
        title: 'تغطية حية لبطولة كأس الخليج العربي',
        content: 'أجواء حماسية ومتابعة دقيقة لمباريات البطولة وأبرز اللحظات الرياضية في الملاعب العراقية والعربية. #Sports #Iraq #GulfCup',
        mediaUrl: '/src/assets/images/story_desert_dusk_1796351200183.jpg',
        authorName: 'رياضة العرب',
        authorHandle: '@arab_sports',
        authorAvatar: '/pwa-192x192.png',
        sourceUrl: 'https://twitter.com/arab_sports/status/example',
        isEditorial: true,
        isLiveFetched: false,
        isPinned: false,
      },
      {
        source: 'hatk',
        category: 'news',
        title: 'تحديث واجهات HATK والوضع الداكن الفاخر',
        content: 'التحديث الجديد يجلب تصاميم مستوحاة من أفضل تطبيقات التواصل مع دعم كامل للغة العربية والإنجليزية وإعدادات الأمان المتقدمة. #HATK #UI',
        mediaUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
        authorName: 'فريق تطوير هاتك',
        authorHandle: '@hatk_news',
        authorAvatar: '/pwa-192x192.png',
        sourceUrl: 'https://hatk.app/news',
        isEditorial: true,
        isLiveFetched: false,
        isPinned: false,
      },
    ]);

    await db.insert(curationConfig).values({
      xKeywords: ['#HATK', '#العراق', '#Tech', '#News'],
      xHashtags: ['hatk', 'iraq', 'tech', 'news', 'sports'],
      fetchStatus: 'Disconnected: API Credentials Not Configured in Environment',
      livePostCountX: 0,
      livePostCountIG: 0,
    });
  }

  const existingNadia = await db
    .select()
    .from(users)
    .where(eq(users.username, 'nadia.studio'))
    .limit(1);

  if (existingNadia.length > 0) {
    return;
  }

  const defaultPassHash = await hashPassword('password123');

  const [nadia] = await db
    .insert(users)
    .values({
      uid: 'seed_uid_nadia',
      email: 'nadia@hat.social',
      username: 'nadia.studio',
      displayName: 'Nadia Al-Mansoor',
      bio: 'Creative director & architectural curator. Exploring visual culture across Dubai & London. نادية المنصور — إخراج إبداعي.',
      websiteUrl: 'https://nadia.studio',
      avatarUrl: '/src/assets/images/avatar_nadia_creator_1796351199241.jpg',
      isVerified: true,
      role: 'user',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Nadia Al-Mansoor' },
    })
    .returning();

  const [tariq] = await db
    .insert(users)
    .values({
      uid: 'seed_uid_tariq',
      email: 'tariq@hat.social',
      username: 'tariq.arch',
      displayName: 'Tariq Haddad',
      bio: 'Distributed systems & cryptography engineer. Building privacy-first communication tools.',
      websiteUrl: 'https://tariq.dev',
      avatarUrl: '/src/assets/images/avatar_tariq_dev_1796351199897.jpg',
      isVerified: true,
      role: 'moderator',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Tariq Haddad' },
    })
    .returning();

  const [elena] = await db
    .insert(users)
    .values({
      uid: 'seed_uid_elena',
      email: 'elena@hat.social',
      username: 'elena.lens',
      displayName: 'Elena Novak',
      bio: 'Documentary photographer · 35mm film & natural light essays.',
      websiteUrl: 'https://elenanovak.org',
      avatarUrl: '/src/assets/images/avatar_elena_photo_1796351199147.jpg',
      isVerified: true,
      role: 'user',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { displayName: 'Elena Novak' },
    })
    .returning();

  // Attach Argon2id password hashes to seeded users
  const allUsersNow = await readTable<any>('users');
  const seededIds = new Set([nadia.id, tariq.id, elena.id]);
  let updatedUsers = false;
  for (const u of allUsersNow) {
    if (seededIds.has(u.id) && !u.passwordHash) {
      u.passwordHash = defaultPassHash;
      updatedUsers = true;
    }
  }
  if (updatedUsers) {
    await writeTable('users', allUsersNow);
  }

  for (const u of [nadia, tariq, elena]) {
    await db
      .insert(userPreferences)
      .values({ userId: u.id })
      .onConflictDoNothing({ target: userPreferences.userId });
  }

  await db
    .insert(follows)
    .values([
      { followerId: nadia.id, followingId: tariq.id },
      { followerId: nadia.id, followingId: elena.id },
      { followerId: tariq.id, followingId: nadia.id },
      { followerId: elena.id, followingId: nadia.id },
    ])
    .onConflictDoNothing();

  const [post1] = await db
    .insert(posts)
    .values({
      authorId: nadia.id,
      content:
        'Golden hour hitting the travertine facade of the new cultural pavilion. When architecture creates quiet space for people to gather, everything slows down. #architecture #design #dubai',
      postType: 'photo',
      mediaUrls: ['/src/assets/images/post_architecture_dubai_1796351200093.jpg'],
      locationTag: 'Dubai Design District',
      hashtags: ['architecture', 'design', 'dubai'],
    })
    .returning();

  const [post2] = await db
    .insert(posts)
    .values({
      authorId: tariq.id,
      content:
        'في منصة هاتك، الخصوصية ليست ميزة إضافية بل أساس معماري. المحادثات السرية تعتمد على تشفير حقيقي من طرف إلى طرف بحيث تبقى المفاتيح على جهازك فقط.\n\nPrivacy is architectural, not an afterthought. #privacy #cryptography #hatk',
      postType: 'text',
      hashtags: ['privacy', 'cryptography', 'hatk'],
    })
    .returning();

  const [post3] = await db
    .insert(posts)
    .values({
      authorId: elena.id,
      content:
        'Morning study at the industrial design desk before heading out with the 35mm camera. Clean tools change how you think. #photography #minimalism #workspace',
      postType: 'photo',
      mediaUrls: ['/src/assets/images/post_studio_desk_1796351200635.jpg'],
      locationTag: 'Zurich Studio',
      hashtags: ['photography', 'minimalism', 'workspace'],
    })
    .returning();

  const [post4] = await db
    .insert(posts)
    .values({
      authorId: nadia.id,
      content:
        'Community Pulse: Which capability matters most to you in a unified social platform? #community #pulse',
      postType: 'poll',
      pollQuestion: 'What is your top priority on HATK?',
      pollOptions: [
        'Chronological feed without noise',
        'Verified E2EE Secret Chats',
        'Unified Communities & Audio Spaces',
        'Bilingual Arabic RTL & English',
      ],
      hashtags: ['community', 'pulse'],
    })
    .returning();

  const [post5] = await db
    .insert(posts)
    .values({
      authorId: elena.id,
      content:
        'Evening light moving across the dunes — captured as a vertical Moment on 35mm. #moments #desert #cinema',
      postType: 'moment',
      mediaUrls: ['/src/assets/images/story_desert_dusk_1796351200183.jpg'],
      locationTag: 'Al Marmoom Reserve',
      hashtags: ['moments', 'desert', 'cinema'],
      isShortVideo: true,
    })
    .returning();

  await db
    .insert(postReactions)
    .values([
      { postId: post1.id, userId: tariq.id, reaction: 'like' },
      { postId: post1.id, userId: elena.id, reaction: 'spark' },
      { postId: post2.id, userId: nadia.id, reaction: 'insight' },
      { postId: post3.id, userId: nadia.id, reaction: 'like' },
      { postId: post5.id, userId: tariq.id, reaction: 'like' },
    ])
    .onConflictDoNothing();

  await db.insert(comments).values([
    {
      postId: post1.id,
      authorId: elena.id,
      content: 'The evening reflections on the glass overhang are remarkable.',
    },
    {
      postId: post2.id,
      authorId: nadia.id,
      content: 'اتفق تماماً — وضوح التشفير والتحكم بالمفاتيح يمنح ثقة حقيقية.',
    },
    {
      postId: post4.id,
      authorId: tariq.id,
      content: 'All four working together in one interface is the real breakthrough.',
    },
  ]);

  const expires24h = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(stories).values([
    {
      authorId: elena.id,
      mediaUrl: '/src/assets/images/story_desert_dusk_1796351200183.jpg',
      mediaType: 'photo',
      caption: 'Blue hour dunes before nightfall',
      textOverlay: 'Dusk Study · 18:40',
      audience: 'public',
      isFeatured: true,
      expiresAt: expires24h,
    },
    {
      authorId: nadia.id,
      mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      mediaType: 'photo',
      caption: 'Pavilion opening night',
      textOverlay: 'D3 Pavilion',
      audience: 'public',
      isFeatured: true,
      expiresAt: expires24h,
    },
  ]);

  const [comm1] = await db
    .insert(communities)
    .values({
      slug: 'design-architecture',
      name: 'Design & Architecture',
      description:
        'A curated community for spatial design, brutalist & contemporary architecture, and visual craft.',
      category: 'Design',
      coverUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      ownerId: nadia.id,
    })
    .returning();

  const [comm2] = await db
    .insert(communities)
    .values({
      slug: 'arabic-tech-circle',
      name: 'Arabic Tech & Privacy Circle',
      description:
        'مناقشات التقنية، الهندسة البرمجية، والتصميم العربي الحديث.',
      category: 'Technology',
      coverUrl: '/src/assets/images/post_studio_desk_1796351200635.jpg',
      ownerId: tariq.id,
    })
    .returning();

  await db
    .insert(communityMembers)
    .values([
      { communityId: comm1.id, userId: nadia.id, role: 'owner' },
      { communityId: comm1.id, userId: elena.id, role: 'member' },
      { communityId: comm2.id, userId: tariq.id, role: 'owner' },
      { communityId: comm2.id, userId: nadia.id, role: 'member' },
    ])
    .onConflictDoNothing();

  const [chan1] = await db
    .insert(channels)
    .values({
      communityId: comm1.id,
      slug: 'hatk-editorial',
      name: 'HATK Editorial Dispatch',
      description: 'Official dispatches, design notes, and platform updates.',
      ownerId: nadia.id,
    })
    .returning();

  const [chan2] = await db
    .insert(channels)
    .values({
      communityId: comm2.id,
      slug: 'security-notes',
      name: 'Security & Cryptography Notes',
      description: 'Deep dives on ECDH key exchange, zero-knowledge design, and digital safety.',
      ownerId: tariq.id,
    })
    .returning();

  await db
    .insert(channelMembers)
    .values([
      { channelId: chan1.id, userId: nadia.id, role: 'owner' },
      { channelId: chan1.id, userId: tariq.id, role: 'subscriber' },
      { channelId: chan2.id, userId: tariq.id, role: 'owner' },
    ])
    .onConflictDoNothing();

  await db.insert(channelPosts).values([
    {
      channelId: chan1.id,
      authorId: nadia.id,
      content:
        'Welcome to HATK Editorial Dispatch. Expect weekly essays on independent digital communities and bilingual typography.',
      mediaUrl: '/src/assets/images/post_architecture_dubai_1796351200093.jpg',
      reactions: { heart: 14, spark: 9 },
    },
    {
      channelId: chan2.id,
      authorId: tariq.id,
      content:
        'Reminder: Verify your contact safety fingerprint inside Secret Chats before exchanging sensitive files.',
      reactions: { shield: 18 },
    },
  ]);

  const [space1] = await db
    .insert(spaces)
    .values({
      communityId: comm1.id,
      hostId: nadia.id,
      title: 'Designing Calm Social Spaces · Arabic & Global Perspectives',
      topic: 'Design & Culture',
      isLive: true,
    })
    .returning();

  await db.insert(spaceMessages).values([
    {
      spaceId: space1.id,
      authorId: nadia.id,
      content: 'Welcome everyone to HATK Spaces! Drop your thoughts in the room chat or turn on your mic.',
    },
    {
      spaceId: space1.id,
      authorId: tariq.id,
      content: 'Glad to be here — really excited about combining channels and chronological feeds.',
    },
  ]);
}

export async function ensureUserWelcomeData(userId: number): Promise<void> {
  const existingConvs = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.userId, userId))
    .limit(1);

  if (existingConvs.length > 0) {
    return;
  }

  const nadiaRows = await db
    .select()
    .from(users)
    .where(eq(users.username, 'nadia.studio'))
    .limit(1);

  if (nadiaRows.length === 0 || nadiaRows[0].id === userId) {
    return;
  }

  const nadia = nadiaRows[0];

  const [conv] = await db
    .insert(conversations)
    .values({
      type: 'direct',
      title: '',
      createdById: nadia.id,
    })
    .returning();

  await db.insert(conversationMembers).values([
    { conversationId: conv.id, userId: nadia.id, role: 'member' },
    { conversationId: conv.id, userId, role: 'member' },
  ]);

  await db.insert(messages).values({
    conversationId: conv.id,
    senderId: nadia.id,
    plaintext:
      'Welcome to HATK! Feel free to test real-time messaging, voice notes, or start an end-to-end encrypted Secret Chat.',
    messageType: 'text',
  });

  await db.insert(notifications).values({
    recipientId: userId,
    actorId: nadia.id,
    type: 'message',
    entityId: conv.id,
    message: 'Nadia Al-Mansoor welcomed you to HATK',
  });
}
