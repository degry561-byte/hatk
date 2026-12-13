import { db } from '../db/index.ts';
import {
  users,
  posts,
  comments,
  follows,
  stories,
  messages,
  conversations,
  notifications,
  communities,
  channels,
  reports,
  userPreferences,
  postReactions,
} from '../db/schema.ts';
import { ensureStorageInitialized, readTable, writeTable } from './engine.ts';
import { hashPassword, type UserRecord } from './authEngine.ts';

export async function migratePostgresToJson() {
  console.log('🚀 Starting Phase 3 migration from PostgreSQL to local JSON storage...');
  ensureStorageInitialized();

  try {
    // 1. Migrate Users
    const sqlUsers = await db.select().from(users);
    const defaultPasswordHash = await hashPassword('password123');
    const migratedUsers: UserRecord[] = sqlUsers.map((u: any) => ({
      id: u.id,
      uid: u.uid || `hat_${u.id}`,
      email: u.email || `${u.username}@hat.local`,
      username: u.username,
      displayName: u.displayName,
      passwordHash: defaultPasswordHash,
      bio: u.bio || '',
      websiteUrl: u.websiteUrl || '',
      phoneNumber: u.phoneNumber || '',
      avatarUrl: u.avatarUrl || '',
      coverUrl: u.coverUrl || '',
      voiceIntroData: u.voiceIntroData || '',
      voiceIntroDuration: u.voiceIntroDuration || 0,
      isPrivate: u.isPrivate || false,
      isVerified: u.isVerified || false,
      isDeactivated: u.isDeactivated || false,
      role: u.role || 'user',
      isSuspended: u.isSuspended || false,
      publicKeyJwk: u.publicKeyJwk || null,
      identityFingerprint: u.identityFingerprint || '',
      lastSeenAt: u.lastSeenAt ? new Date(u.lastSeenAt).toISOString() : new Date().toISOString(),
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
    }));

    // Ensure admin user exists
    if (!migratedUsers.some((u: any) => u.username === 'admin')) {
      const adminHash = await hashPassword('admin123');
      migratedUsers.unshift({
        id: 9999,
        uid: 'hatk_admin_master',
        email: 'degry561@gmail.com',
        username: 'admin',
        displayName: 'HATK Administrator',
        passwordHash: adminHash,
        bio: 'System Administrator',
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
    }

    await writeTable('users', migratedUsers);
    console.log(`✅ Migrated ${migratedUsers.length} users.`);

    // 2. Migrate Posts
    const sqlPosts = await db.select().from(posts);
    const migratedPosts = sqlPosts.map((p: any) => ({
      id: p.id,
      authorId: p.authorId,
      content: p.content,
      postType: p.postType || 'text',
      mediaUrls: p.mediaUrls || [],
      locationTag: p.locationTag || '',
      hashtags: p.hashtags || [],
      quotePostId: p.quotePostId || null,
      repostOfId: p.repostOfId || null,
      pollQuestion: p.pollQuestion || '',
      pollOptions: p.pollOptions || [],
      isShortVideo: p.isShortVideo || false,
      communityId: p.communityId || null,
      viewsCount: p.viewsCount || 0,
      expiresAt: p.expiresAt ? new Date(p.expiresAt).toISOString() : null,
      scheduledFor: p.scheduledFor ? new Date(p.scheduledFor).toISOString() : null,
      createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : new Date().toISOString(),
      updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('posts', migratedPosts);
    console.log(`✅ Migrated ${migratedPosts.length} posts.`);

    // 3. Migrate Comments
    const sqlComments = await db.select().from(comments);
    const migratedComments = sqlComments.map((c: any) => ({
      id: c.id,
      postId: c.postId,
      authorId: c.authorId,
      parentId: c.parentId || null,
      content: c.content || '',
      voiceAudioUrl: c.voiceAudioUrl || '',
      voiceDuration: c.voiceDuration || 0,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('comments', migratedComments);
    console.log(`✅ Migrated ${migratedComments.length} comments.`);

    // 4. Migrate Likes / Reactions
    const sqlReactions = await db.select().from(postReactions);
    const migratedLikes = sqlReactions.map((r: any) => ({
      id: r.id,
      postId: r.postId,
      userId: r.userId,
      reaction: r.reaction || 'like',
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('likes', migratedLikes);
    console.log(`✅ Migrated ${migratedLikes.length} likes.`);

    // 5. Migrate Follows
    const sqlFollows = await db.select().from(follows);
    const migratedFollows = sqlFollows.map((f: any) => ({
      id: f.id,
      followerId: f.followerId,
      followingId: f.followingId,
      createdAt: f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('follows', migratedFollows);
    console.log(`✅ Migrated ${migratedFollows.length} follows.`);

    // 6. Migrate Stories
    const sqlStories = await db.select().from(stories);
    const migratedStories = sqlStories.map((s: any) => ({
      id: s.id,
      authorId: s.authorId,
      mediaUrl: s.mediaUrl || '',
      mediaType: s.mediaType || 'photo',
      caption: s.caption || '',
      textOverlay: s.textOverlay || '',
      audience: s.audience || 'public',
      isFeatured: s.isFeatured || false,
      expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : new Date(Date.now() + 86400000).toISOString(),
      createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('stories', migratedStories);
    console.log(`✅ Migrated ${migratedStories.length} stories.`);

    // 7. Migrate Messages & Conversations
    const sqlConvs = await db.select().from(conversations);
    const migratedConvs = sqlConvs.map((c: any) => ({
      id: c.id,
      type: c.type || 'direct',
      title: c.title || '',
      isPinned: c.isPinned || false,
      isArchived: c.isArchived || false,
      disappearSeconds: c.disappearSeconds || 0,
      createdById: c.createdById,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('conversations', migratedConvs);

    const sqlMessages = await db.select().from(messages);
    const migratedMessages = sqlMessages.map((m: any) => ({
      id: m.id,
      conversationId: m.conversationId,
      senderId: m.senderId,
      isEncrypted: m.isEncrypted || false,
      ciphertext: m.ciphertext || '',
      iv: m.iv || '',
      senderPublicKeyJwk: m.senderPublicKeyJwk || null,
      plaintext: m.plaintext || '',
      messageType: m.messageType || 'text',
      attachmentUrl: m.attachmentUrl || '',
      attachmentName: m.attachmentName || '',
      replyToId: m.replyToId || null,
      reactions: m.reactions || {},
      deliverAt: m.deliverAt ? new Date(m.deliverAt).toISOString() : null,
      expiresAt: m.expiresAt ? new Date(m.expiresAt).toISOString() : null,
      isDeleted: m.isDeleted || false,
      editedAt: m.editedAt ? new Date(m.editedAt).toISOString() : null,
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('messages', migratedMessages);
    console.log(`✅ Migrated ${migratedConvs.length} conversations and ${migratedMessages.length} messages.`);

    // 8. Migrate Notifications
    const sqlNotifs = await db.select().from(notifications);
    const migratedNotifs = sqlNotifs.map((n: any) => ({
      id: n.id,
      recipientId: n.recipientId,
      actorId: n.actorId || null,
      type: n.type,
      entityId: n.entityId || null,
      message: n.message,
      isRead: n.isRead || false,
      createdAt: n.createdAt ? new Date(n.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('notifications', migratedNotifs);
    console.log(`✅ Migrated ${migratedNotifs.length} notifications.`);

    // 9. Migrate Communities & Channels
    const sqlComms = await db.select().from(communities);
    const migratedComms = sqlComms.map((c: any) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description || '',
      category: c.category || 'General',
      coverUrl: c.coverUrl || '',
      isPrivate: c.isPrivate || false,
      ownerId: c.ownerId,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('communities', migratedComms);

    const sqlChans = await db.select().from(channels);
    const migratedChans = sqlChans.map((ch: any) => ({
      id: ch.id,
      communityId: ch.communityId || null,
      slug: ch.slug,
      name: ch.name,
      description: ch.description || '',
      isPrivate: ch.isPrivate || false,
      ownerId: ch.ownerId,
      createdAt: ch.createdAt ? new Date(ch.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('channels', migratedChans);
    console.log(`✅ Migrated ${migratedComms.length} communities and ${migratedChans.length} channels.`);

    // 10. Migrate Reports
    const sqlReports = await db.select().from(reports);
    const migratedReports = sqlReports.map((r: any) => ({
      id: r.id,
      reporterId: r.reporterId,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status || 'pending',
      reviewedById: r.reviewedById || null,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
    }));
    await writeTable('reports', migratedReports);
    console.log(`✅ Migrated ${migratedReports.length} reports.`);

    // 11. Migrate Settings / Preferences
    const sqlPrefs = await db.select().from(userPreferences);
    const settingsTable = await readTable('settings');
    for (const p of sqlPrefs as any[]) {
      settingsTable.push({
        id: p.id,
        userId: p.userId,
        notInterestedPostIds: p.notInterestedPostIds || [],
        notifyLikes: p.notifyLikes ?? true,
        notifyComments: p.notifyComments ?? true,
        notifyMessages: p.notifyMessages ?? true,
        notifySpaces: p.notifySpaces ?? true,
        showOnlineStatus: p.showOnlineStatus ?? true,
        twoFactorEnabled: p.twoFactorEnabled ?? false,
        extendedSettings: p.extendedSettings || {},
        updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : new Date().toISOString(),
      });
    }
    await writeTable('settings', settingsTable);
    console.log(`✅ Migrated user preferences to settings table.`);

    console.log('🎉 PostgreSQL to JSON migration completed successfully!');
  } catch (err) {
    console.error('❌ Migration failed:', err);
    throw err;
  }
}
