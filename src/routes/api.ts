import express, { Router, type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, gt, gte, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  blocks,
  bookmarks,
  channelMembers,
  channelPosts,
  channels,
  comments,
  communities,
  communityJoinRequests,
  communityMembers,
  conversationMembers,
  conversations,
  createAuditLog,
  curatedItems,
  curationConfig,
  follows,
  getFeedPosts,
  getUserStats,
  messages,
  notifications,
  pollVotes,
  postReactions,
  postViews,
  posts,
  publicUserProjection,
  reports,
  spaceMessages,
  spaces,
  stories,
  storyViews,
  userPreferences,
  users,
} from '../db/queries.ts';
import { ensureSeedData, ensureUserWelcomeData } from '../db/seed.ts';
import {
  type AuthRequest,
  optionalAuth,
  requireAdmin,
  requireAuth,
} from '../middleware/auth.ts';
import { realtimeHub } from './realtime.ts';
import {
  registerUser,
  loginUser,
  destroySession,
  changePassword,
} from '../storage/authEngine.ts';
import {
  migrateLegacyBase64ToUploads,
  saveUploadedFile,
  UploadValidationError,
} from '../storage/engine.ts';

export const apiRouter = Router();

// Sliding-window in-memory rate limiter for write & AI endpoints
function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthRequest;
    const key = authReq.dbUser?.id
      ? `u:${authReq.dbUser.id}:${req.path}`
      : `ip:${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const recent = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      return res
        .status(429)
        .json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 2000) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
    next();
  };
}

const aiRateLimit = createRateLimiter(20, 60_000);
const writeRateLimit = createRateLimiter(60, 60_000);

function parsePositiveInt(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function sanitizeSafeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/uploads/')) &&
    !/\.\.|\\|\0|\?|#/.test(trimmed)
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function persistUploadedMediaUrl(raw: unknown, prefix = 'media'): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return saveUploadedFile(trimmed, prefix);
  }
  return sanitizeSafeUrl(trimmed);
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\p{L}\p{N}_]+/gu) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 12);
}

let legacyMediaMigrated = false;
let legacyMediaMigrationPromise: Promise<void> | null = null;

// Bootstrap seed & legacy Base64->uploads migration on first API hit
apiRouter.use(async (_req, _res, next) => {
  try {
    await ensureSeedData();
    if (!legacyMediaMigrated) {
      if (!legacyMediaMigrationPromise) {
        legacyMediaMigrationPromise = migrateLegacyBase64ToUploads()
          .then(() => {
            legacyMediaMigrated = true;
          })
          .catch((err) => {
            console.warn('Legacy media migration skipped:', err);
          });
      }
      await legacyMediaMigrationPromise;
    }
    next();
  } catch (err) {
    next(err);
  }
});

// ==================== HATK HEALTH & INDEPENDENT AUTH ====================

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'HATK', timestamp: new Date().toISOString() });
});

apiRouter.post('/auth/register', async (req, res) => {
  try {
    const { username, email, password, displayName } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'الرجاء إدخال اسم المستخدم، البريد الإلكتروني، وكلمة المرور' });
    }
    const result = await registerUser({ username, email, password, displayName });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'فشل إنشاء الحساب' });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ error: 'الرجاء إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور' });
    }
    const result = await loginUser(identifier, password);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'فشل تسجيل الدخول' });
  }
});

apiRouter.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split('Bearer ')[1];
      await destroySession(token);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشل تسجيل الخروج' });
  }
});

apiRouter.post('/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const { currentPassword, newPassword } = req.body || {};
    await changePassword(me.id, String(currentPassword || ''), String(newPassword || ''));
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'فشل تغيير كلمة المرور' });
  }
});

apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);
    res.json({
      user: {
        ...publicUserProjection(me),
        email: me.email,
        phoneNumber: me.phoneNumber,
      },
      preferences: prefs || null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشل جلب بيانات المستخدم' });
  }
});

// ==================== CURRENT USER & PROFILE ====================

apiRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    await ensureUserWelcomeData(me.id).catch((err) => {
      console.warn('Welcome data skipped:', err);
    });
    const stats = await getUserStats(me.id);
    let [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    if (!prefs) {
      [prefs] = await db
        .insert(userPreferences)
        .values({ userId: me.id })
        .onConflictDoNothing({ target: userPreferences.userId })
        .returning();
      if (!prefs) {
        [prefs] = await db
          .select()
          .from(userPreferences)
          .where(eq(userPreferences.userId, me.id))
          .limit(1);
      }
    }

    res.json({
      user: {
        ...publicUserProjection(me),
        email: me.email,
        phoneNumber: me.phoneNumber,
      },
      stats,
      preferences: prefs || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load profile' });
  }
});

apiRouter.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      displayName,
      username,
      bio,
      websiteUrl,
      phoneNumber,
      avatarUrl,
      coverUrl,
      isPrivate,
      voiceIntroData,
      voiceIntroDuration,
      publicKeyJwk,
      identityFingerprint,
    } = req.body;

    const updates: Partial<typeof users.$inferInsert> = {};

    if (typeof displayName === 'string' && displayName.trim().length >= 1) {
      updates.displayName = displayName.trim().slice(0, 60);
    }
    if (typeof username === 'string') {
      const cleaned = username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
      if (cleaned.length < 3 || cleaned.length > 24) {
        return res
          .status(400)
          .json({ error: 'Username must be 3-24 characters (a-z, 0-9, _, .)' });
      }
      if (cleaned !== me.username) {
        const existing = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, cleaned))
          .limit(1);
        if (existing.length > 0) {
          return res.status(409).json({ error: 'Username already taken' });
        }
        updates.username = cleaned;
      }
    }
    if (typeof bio === 'string') {
      updates.bio = bio.trim().slice(0, 280);
    }
    if (typeof websiteUrl === 'string') {
      updates.websiteUrl = websiteUrl.trim() ? sanitizeSafeUrl(websiteUrl) : '';
    }
    if (typeof phoneNumber === 'string') {
      updates.phoneNumber = phoneNumber.trim().slice(0, 32);
    }
    if (typeof avatarUrl === 'string') {
      updates.avatarUrl = avatarUrl.trim()
        ? persistUploadedMediaUrl(avatarUrl, 'avatar')
        : '';
    }
    if (typeof coverUrl === 'string') {
      updates.coverUrl = coverUrl.trim()
        ? persistUploadedMediaUrl(coverUrl, 'cover')
        : '';
    }
    if (typeof isPrivate === 'boolean') {
      updates.isPrivate = isPrivate;
    }
    if (typeof voiceIntroData === 'string') {
      updates.voiceIntroData = voiceIntroData
        ? persistUploadedMediaUrl(voiceIntroData, 'voice')
        : '';
    }
    if (typeof voiceIntroDuration === 'number' && voiceIntroDuration >= 0) {
      updates.voiceIntroDuration = Math.min(60, Math.round(voiceIntroDuration));
    }
    if (publicKeyJwk && typeof publicKeyJwk === 'object') {
      updates.publicKeyJwk = publicKeyJwk;
    }
    if (typeof identityFingerprint === 'string') {
      updates.identityFingerprint = identityFingerprint.slice(0, 64);
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, me.id))
      .returning();

    res.json({
      user: {
        ...publicUserProjection(updated),
        email: updated.email,
        phoneNumber: updated.phoneNumber,
      },
    });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to update profile' });
  }
});

apiRouter.patch('/me/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      notifyLikes,
      notifyComments,
      notifyMessages,
      notifySpaces,
      showOnlineStatus,
      twoFactorEnabled,
      extendedSettings,
    } = req.body;

    const [existing] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const mergedExtended =
      extendedSettings && typeof extendedSettings === 'object'
        ? {
            ...((existing?.extendedSettings as Record<string, unknown>) || {}),
            ...extendedSettings,
          }
        : (existing?.extendedSettings as Record<string, unknown>) || {};

    const [updated] = await db
      .insert(userPreferences)
      .values({
        userId: me.id,
        notifyLikes: typeof notifyLikes === 'boolean' ? notifyLikes : true,
        notifyComments: typeof notifyComments === 'boolean' ? notifyComments : true,
        notifyMessages: typeof notifyMessages === 'boolean' ? notifyMessages : true,
        notifySpaces: typeof notifySpaces === 'boolean' ? notifySpaces : true,
        showOnlineStatus: typeof showOnlineStatus === 'boolean' ? showOnlineStatus : true,
        twoFactorEnabled: typeof twoFactorEnabled === 'boolean' ? twoFactorEnabled : false,
        extendedSettings: mergedExtended,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          ...(typeof notifyLikes === 'boolean' ? { notifyLikes } : {}),
          ...(typeof notifyComments === 'boolean' ? { notifyComments } : {}),
          ...(typeof notifyMessages === 'boolean' ? { notifyMessages } : {}),
          ...(typeof notifySpaces === 'boolean' ? { notifySpaces } : {}),
          ...(typeof showOnlineStatus === 'boolean' ? { showOnlineStatus } : {}),
          ...(typeof twoFactorEnabled === 'boolean' ? { twoFactorEnabled } : {}),
          ...(extendedSettings && typeof extendedSettings === 'object'
            ? { extendedSettings: mergedExtended }
            : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ preferences: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save preferences' });
  }
});

apiRouter.get('/me/activity', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const hiddenIds = prefs?.notInterestedPostIds || [];
    const ext = (prefs?.extendedSettings || {}) as Record<string, any>;
    const restrictedIds: number[] = Array.isArray(ext.restrictedUserIds)
      ? ext.restrictedUserIds
      : [];

    const [
      myPosts,
      archivedStories,
      myComments,
      myReactions,
      myBookmarks,
      hiddenPosts,
      restrictedUsers,
      securityLogs,
    ] = await Promise.all([
      db.select().from(posts).where(eq(posts.authorId, me.id)).orderBy(desc(posts.createdAt)).limit(25),
      db.select().from(stories).where(eq(stories.authorId, me.id)).orderBy(desc(stories.createdAt)).limit(30),
      db.select({ id: comments.id }).from(comments).where(eq(comments.authorId, me.id)),
      db.select({ id: postReactions.id }).from(postReactions).where(eq(postReactions.userId, me.id)),
      db.select({ id: bookmarks.id }).from(bookmarks).where(eq(bookmarks.userId, me.id)),
      hiddenIds.length > 0
        ? db.select().from(posts).where(inArray(posts.id, hiddenIds))
        : Promise.resolve([]),
      restrictedIds.length > 0
        ? db.select().from(users).where(inArray(users.id, restrictedIds))
        : Promise.resolve([]),
      db
        .select()
        .from(auditLogs)
        .where(
          or(
            eq(auditLogs.actorId, me.id),
            and(eq(auditLogs.targetType, 'user'), eq(auditLogs.targetId, me.id))
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    res.json({
      activitySummary: {
        postsCount: myPosts.length,
        commentsCount: myComments.length,
        likesGivenCount: myReactions.length,
        bookmarksCount: myBookmarks.length,
        storiesCount: archivedStories.length,
      },
      archivedStories,
      hiddenPosts,
      restrictedUsers: restrictedUsers.map(publicUserProjection),
      securityLogs,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load activity' });
  }
});

apiRouter.post('/me/unhide-post/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const updatedIds = (prefs?.notInterestedPostIds || []).filter((id: number) => id !== postId);
    const [updated] = await db
      .update(userPreferences)
      .set({ notInterestedPostIds: updatedIds, updatedAt: new Date() })
      .where(eq(userPreferences.userId, me.id))
      .returning();

    res.json({ preferences: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to unhide post' });
  }
});

apiRouter.post('/me/verification-request', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
    await db.insert(reports).values({
      reporterId: me.id,
      targetType: 'user',
      targetId: me.id,
      reason: `Verification request${note ? `: ${note}` : ''}`,
      status: 'pending',
    });
    await createAuditLog({
      actorId: me.id,
      action: 'account:verification_requested',
      targetType: 'user',
      targetId: me.id,
      details: note || 'User submitted account verification request',
    });
    res.status(201).json({ submitted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to submit verification request' });
  }
});

apiRouter.post('/me/deactivate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    await db
      .update(users)
      .set({ isDeactivated: true })
      .where(eq(users.id, me.id));
    await createAuditLog({
      actorId: me.id,
      action: 'account:deactivated',
      targetType: 'user',
      targetId: me.id,
      details: `User @${me.username} temporarily deactivated their account`,
    });
    res.json({ deactivated: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to deactivate account' });
  }
});

apiRouter.post('/me/sessions/ping', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const sessionId =
      typeof req.body.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 64)
        : 'web-current';
    const device =
      typeof req.body.device === 'string' && req.body.device.trim()
        ? req.body.device.trim().slice(0, 80)
        : 'HATK Client';
    const platform =
      typeof req.body.platform === 'string' && req.body.platform.trim()
        ? req.body.platform.trim().slice(0, 40)
        : 'Web';

    const [existing] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const ext = ((existing?.extendedSettings as Record<string, any>) || {});
    const prevSessions: Array<any> = Array.isArray(ext.sessions) ? ext.sessions : [];
    const nextSessions = [
      { id: sessionId, device, platform, lastActiveAt: new Date().toISOString() },
      ...prevSessions.filter((s) => s && s.id !== sessionId),
    ].slice(0, 8);

    const [updated] = await db
      .insert(userPreferences)
      .values({
        userId: me.id,
        extendedSettings: { ...ext, sessions: nextSessions },
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          extendedSettings: { ...ext, sessions: nextSessions },
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ preferences: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record session' });
  }
});

apiRouter.post('/me/sessions/revoke-others', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const keepId =
      typeof req.body.currentSessionId === 'string' ? req.body.currentSessionId.trim() : '';

    const [existing] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const ext = ((existing?.extendedSettings as Record<string, any>) || {});
    const prevSessions: Array<any> = Array.isArray(ext.sessions) ? ext.sessions : [];
    const kept = prevSessions.filter((s) => s && s.id === keepId);

    const [updated] = await db
      .update(userPreferences)
      .set({
        extendedSettings: { ...ext, sessions: kept },
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, me.id))
      .returning();

    await createAuditLog({
      actorId: me.id,
      action: 'security:sessions_revoked',
      targetType: 'user',
      targetId: me.id,
      details: 'Revoked all other active device sessions',
    });

    res.json({ preferences: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to revoke sessions' });
  }
});

apiRouter.get('/me/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const [myPosts, myBookmarks, myFollows, myPrefs] = await Promise.all([
      db.select().from(posts).where(eq(posts.authorId, me.id)),
      db.select().from(bookmarks).where(eq(bookmarks.userId, me.id)),
      db.select().from(follows).where(eq(follows.followerId, me.id)),
      db.select().from(userPreferences).where(eq(userPreferences.userId, me.id)),
    ]);

    res.json({
      exportedAt: new Date().toISOString(),
      account: {
        username: me.username,
        displayName: me.displayName,
        email: me.email,
        phoneNumber: me.phoneNumber,
        bio: me.bio,
        websiteUrl: me.websiteUrl,
        createdAt: me.createdAt,
      },
      posts: myPosts,
      bookmarks: myBookmarks,
      followingIds: myFollows.map((f) => f.followingId),
      preferences: myPrefs[0] || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to export data' });
  }
});

apiRouter.delete('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    await createAuditLog({
      actorId: me.id,
      action: 'account:deleted',
      targetType: 'user',
      targetId: me.id,
      details: `User @${me.username} deleted their account`,
    });
    await db.delete(users).where(eq(users.id, me.id));
    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete account' });
  }
});

// ==================== USERS, FOLLOWS & BLOCKS ====================

apiRouter.get('/users', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const viewerId = req.dbUser?.id;

    let blockedIds: number[] = [];
    let followingIds: number[] = [];

    if (viewerId) {
      const bRows = await db
        .select()
        .from(blocks)
        .where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)));
      blockedIds = bRows.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId));

      const fRows = await db
        .select()
        .from(follows)
        .where(eq(follows.followerId, viewerId));
      followingIds = fRows.map((f) => f.followingId);
    }

    const rows = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.isSuspended, false),
          q
            ? or(
                ilike(users.username, `%${q}%`),
                ilike(users.displayName, `%${q}%`),
                ilike(users.bio, `%${q}%`)
              )
            : undefined
        )
      )
      .orderBy(desc(users.createdAt))
      .limit(30);

    const list = rows
      .filter((u) => !blockedIds.includes(u.id))
      .map((u) => ({
        ...publicUserProjection(u),
        isFollowing: followingIds.includes(u.id),
        isOnline: realtimeHub.isUserOnline(u.id),
      }));

    res.json({ users: list });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load users' });
  }
});

apiRouter.get('/users/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const targetId = parsePositiveInt(req.params.id);
    if (!targetId) return res.status(400).json({ error: 'Invalid user ID' });

    const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target || target.isSuspended) {
      return res.status(404).json({ error: 'User not found' });
    }

    const stats = await getUserStats(target.id);
    const viewerId = req.dbUser?.id;
    let isFollowing = false;
    let isBlocked = false;

    if (viewerId) {
      const [f] = await db
        .select()
        .from(follows)
        .where(and(eq(follows.followerId, viewerId), eq(follows.followingId, target.id)))
        .limit(1);
      isFollowing = Boolean(f);

      const [b] = await db
        .select()
        .from(blocks)
        .where(and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, target.id)))
        .limit(1);
      isBlocked = Boolean(b);
    }

    const userPosts =
      !target.isPrivate || viewerId === target.id || isFollowing
        ? await db
            .select()
            .from(posts)
            .where(eq(posts.authorId, target.id))
            .orderBy(desc(posts.createdAt))
            .limit(30)
        : [];

    const followerRows = await db
      .select({ user: users })
      .from(follows)
      .innerJoin(users, eq(follows.followerId, users.id))
      .where(eq(follows.followingId, target.id))
      .limit(30);

    const followingRows = await db
      .select({ user: users })
      .from(follows)
      .innerJoin(users, eq(follows.followingId, users.id))
      .where(eq(follows.followerId, target.id))
      .limit(30);

    res.json({
      user: {
        ...publicUserProjection(target),
        isFollowing,
        isBlocked,
        isOnline: realtimeHub.isUserOnline(target.id),
      },
      stats,
      posts: userPosts,
      followers: followerRows.map((r) => publicUserProjection(r.user)),
      following: followingRows.map((r) => publicUserProjection(r.user)),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load user profile' });
  }
});

apiRouter.post('/users/:id/follow', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const targetId = parsePositiveInt(req.params.id);
    if (!targetId || targetId === me.id) {
      return res.status(400).json({ error: 'Invalid follow target' });
    }

    const existing = await db
      .select()
      .from(follows)
      .where(and(eq(follows.followerId, me.id), eq(follows.followingId, targetId)))
      .limit(1);

    if (existing.length > 0) {
      await db
        .delete(follows)
        .where(and(eq(follows.followerId, me.id), eq(follows.followingId, targetId)));
      return res.json({ following: false });
    }

    await db.insert(follows).values({ followerId: me.id, followingId: targetId });
    const [notif] = await db
      .insert(notifications)
      .values({
        recipientId: targetId,
        actorId: me.id,
        type: 'follow',
        entityId: me.id,
        message: `${me.displayName} started following you`,
      })
      .returning();

    realtimeHub.sendToUsers([targetId], { type: 'notification:new', notification: notif });
    res.json({ following: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update follow' });
  }
});

apiRouter.post('/users/:id/block', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const targetId = parsePositiveInt(req.params.id);
    if (!targetId || targetId === me.id) {
      return res.status(400).json({ error: 'Invalid block target' });
    }

    const existing = await db
      .select()
      .from(blocks)
      .where(and(eq(blocks.blockerId, me.id), eq(blocks.blockedId, targetId)))
      .limit(1);

    if (existing.length > 0) {
      await db
        .delete(blocks)
        .where(and(eq(blocks.blockerId, me.id), eq(blocks.blockedId, targetId)));
      return res.json({ blocked: false });
    }

    await db.insert(blocks).values({ blockerId: me.id, blockedId: targetId });
    await db
      .delete(follows)
      .where(
        or(
          and(eq(follows.followerId, me.id), eq(follows.followingId, targetId)),
          and(eq(follows.followerId, targetId), eq(follows.followingId, me.id))
        )
      );
    res.json({ blocked: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update block' });
  }
});

apiRouter.get('/blocks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const rows = await db
      .select({ user: users })
      .from(blocks)
      .innerJoin(users, eq(blocks.blockedId, users.id))
      .where(eq(blocks.blockerId, me.id));

    res.json({ blockedUsers: rows.map((r) => publicUserProjection(r.user)) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load blocked users' });
  }
});

// ==================== SOCIAL FEED & POSTS ====================

apiRouter.get('/feed', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const modeParam = String(req.query.mode || 'foryou');
    const mode =
      modeParam === 'following' || modeParam === 'latest' ? modeParam : 'foryou';
    const hashtag = typeof req.query.hashtag === 'string' ? req.query.hashtag : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const communityId = parsePositiveInt(req.query.communityId) ?? undefined;
    const limit = Math.min(80, Math.max(1, Number(req.query.limit) || 40));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const feed = await getFeedPosts({
      viewerId: req.dbUser?.id,
      mode,
      hashtag,
      query,
      communityId,
      limit,
      offset,
    });
    res.json({ posts: feed, hasMore: feed.length === limit });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch feed' });
  }
});

apiRouter.post('/posts', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      content,
      postType = 'text',
      mediaUrls = [],
      locationTag = '',
      pollQuestion = '',
      pollOptions = [],
      quotePostId = null,
      repostOfId = null,
      isShortVideo = false,
      durationSeconds = null,
      communityId = null,
      expiresInMinutes = 0,
      scheduledFor = null,
    } = req.body;

    if (
      (Boolean(isShortVideo) || postType === 'moment') &&
      typeof durationSeconds === 'number' &&
      Number.isFinite(durationSeconds) &&
      durationSeconds > 120
    ) {
      return res
        .status(400)
        .json({ error: 'Reels have a strict maximum duration of 120 seconds.' });
    }

    if (typeof content !== 'string' || (!content.trim() && (!Array.isArray(mediaUrls) || mediaUrls.length === 0))) {
      return res.status(400).json({ error: 'Post content or media is required' });
    }

    const parsedCommunityId = parsePositiveInt(communityId);
    if (parsedCommunityId) {
      const [member] = await db
        .select()
        .from(communityMembers)
        .where(
          and(
            eq(communityMembers.communityId, parsedCommunityId),
            eq(communityMembers.userId, me.id)
          )
        )
        .limit(1);
      if (!member) {
        return res
          .status(403)
          .json({ error: 'Join this community before publishing inside it' });
      }
    }

    const safeMedia = Array.isArray(mediaUrls)
      ? mediaUrls
          .slice(0, 6)
          .map((u) => persistUploadedMediaUrl(u, 'post'))
          .filter(Boolean)
      : [];

    const safePollOptions = Array.isArray(pollOptions)
      ? pollOptions
          .filter((o) => typeof o === 'string' && o.trim())
          .map((o) => o.trim().slice(0, 80))
          .slice(0, 4)
      : [];

    const expiresAt =
      typeof expiresInMinutes === 'number' && expiresInMinutes > 0
        ? new Date(Date.now() + expiresInMinutes * 60 * 1000)
        : null;

    const scheduledDate =
      typeof scheduledFor === 'string' && scheduledFor
        ? new Date(scheduledFor)
        : null;

    const hashtags = extractHashtags(content);

    const [created] = await db
      .insert(posts)
      .values({
        authorId: me.id,
        content: content.trim().slice(0, 2000),
        postType: ['text', 'photo', 'video', 'album', 'poll', 'moment'].includes(postType)
          ? postType
          : 'text',
        mediaUrls: safeMedia,
        locationTag: typeof locationTag === 'string' ? locationTag.trim().slice(0, 80) : '',
        hashtags,
        quotePostId: parsePositiveInt(quotePostId),
        repostOfId: parsePositiveInt(repostOfId),
        pollQuestion:
          typeof pollQuestion === 'string' ? pollQuestion.trim().slice(0, 140) : '',
        pollOptions: safePollOptions,
        isShortVideo: Boolean(isShortVideo),
        communityId: parsedCommunityId,
        expiresAt,
        scheduledFor:
          scheduledDate && !Number.isNaN(scheduledDate.getTime()) ? scheduledDate : null,
      })
      .returning();

    res.status(201).json({ post: created });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to publish post' });
  }
});

apiRouter.post('/posts/:id/view', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [updated] = await db
      .update(posts)
      .set({ viewsCount: sql`${posts.viewsCount} + 1` })
      .where(eq(posts.id, postId))
      .returning({ id: posts.id, viewsCount: posts.viewsCount });

    if (!updated) return res.status(404).json({ error: 'Post not found' });

    await db.insert(postViews).values({
      postId,
      viewerId: req.dbUser?.id ?? null,
    });

    res.json({ viewsCount: updated.viewsCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record view' });
  }
});

// ==================== SMART TRANSLATION (SERVER-SIDE GEMINI) ====================

apiRouter.post('/translate', optionalAuth, aiRateLimit, async (req, res) => {
  try {
    const { text, targetLang } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text is required for translation' });
    }
    const target = targetLang === 'ar' ? 'Arabic' : 'English';
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: 'Translation service is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Translate the following social media text cleanly into ${target}. Preserve #hashtags, @mentions, line breaks, and natural tone. Return ONLY the translated text without commentary or quotes.\n\n${text
        .trim()
        .slice(0, 2000)}`,
    });

    const translatedText = (response.text || '').trim();
    if (!translatedText) {
      return res.status(502).json({ error: 'Translation engine returned an empty result.' });
    }

    res.json({
      translatedText,
      targetLang: targetLang === 'ar' ? 'ar' : 'en',
    });
  } catch (error: any) {
    console.error('Translation failed:', error);
    res.status(502).json({
      error: error?.message || 'Unable to translate content right now. Please try again.',
    });
  }
});

// ==================== CREATOR STUDIO ANALYTICS ====================

apiRouter.get('/creator-studio', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const now = Date.now();
    const day7 = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const day30 = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const myPosts = await db
      .select()
      .from(posts)
      .where(eq(posts.authorId, me.id))
      .orderBy(desc(posts.createdAt));

    const postIds = myPosts.map((p) => p.id);

    const [reactionRows, commentRows, viewRows, followerRows] = await Promise.all([
      postIds.length > 0
        ? db.select().from(postReactions).where(inArray(postReactions.postId, postIds))
        : Promise.resolve([]),
      postIds.length > 0
        ? db.select().from(comments).where(inArray(comments.postId, postIds))
        : Promise.resolve([]),
      postIds.length > 0
        ? db
            .select()
            .from(postViews)
            .where(and(inArray(postViews.postId, postIds), gte(postViews.createdAt, day30)))
        : Promise.resolve([]),
      db.select().from(follows).where(eq(follows.followingId, me.id)),
    ]);

    const totalViews = myPosts.reduce((acc, p) => acc + (p.viewsCount || 0), 0);
    const weeklyViews = viewRows.filter((v) => new Date(v.createdAt) >= day7).length;
    const monthlyViews = viewRows.length;
    const totalReactions = reactionRows.length;
    const totalComments = commentRows.length;
    const denominator = Math.max(totalViews, myPosts.length);
    const engagementRate =
      denominator > 0
        ? Number((((totalReactions + totalComments) / denominator) * 100).toFixed(1))
        : 0;

    const weeklyNewFollowers = followerRows.filter(
      (f) => new Date(f.createdAt) >= day7
    ).length;
    const monthlyNewFollowers = followerRows.filter(
      (f) => new Date(f.createdAt) >= day30
    ).length;

    const bucketMap = new Map<
      string,
      { type: string; count: number; views: number; engagements: number }
    >([
      ['Home Media', { type: 'Home Media', count: 0, views: 0, engagements: 0 }],
      ['Voice', { type: 'Voice', count: 0, views: 0, engagements: 0 }],
      ['Reels', { type: 'Reels', count: 0, views: 0, engagements: 0 }],
    ]);

    const enrichedPosts = myPosts.map((p) => {
      const pReacts = reactionRows.filter((r) => r.postId === p.id);
      const pComments = commentRows.filter((c) => c.postId === p.id);
      const engagements = pReacts.length + pComments.length;
      const bucketKey =
        p.isShortVideo || p.postType === 'moment'
          ? 'Reels'
          : p.postType === 'text' || p.postType === 'poll'
          ? 'Voice'
          : 'Home Media';
      const bucket = bucketMap.get(bucketKey)!;
      bucket.count += 1;
      bucket.views += p.viewsCount || 0;
      bucket.engagements += engagements;

      return {
        ...p,
        author: publicUserProjection(me),
        isFollowingAuthor: false,
        reactionCount: pReacts.length,
        reactionBreakdown: {
          like: pReacts.filter((r) => r.reaction === 'like').length,
          spark: pReacts.filter((r) => r.reaction === 'spark').length,
          insight: pReacts.filter((r) => r.reaction === 'insight').length,
        },
        userReaction: null,
        commentCount: pComments.length,
        commentsPreview: [],
        pollTallies: [],
        totalPollVotes: 0,
        userVote: null,
        isBookmarked: false,
        bookmarkCollection: null,
        engagements,
      };
    });

    const weeklySeries: Array<{ date: string; views: number; newFollowers: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now - i * 24 * 60 * 60 * 1000);
      const isoDay = d.toISOString().slice(0, 10);
      const views = viewRows.filter(
        (v) => new Date(v.createdAt).toISOString().slice(0, 10) === isoDay
      ).length;
      const newFollowers = followerRows.filter(
        (f) => new Date(f.createdAt).toISOString().slice(0, 10) === isoDay
      ).length;
      weeklySeries.push({ date: isoDay, views, newFollowers });
    }

    const topPosts = [...enrichedPosts]
      .sort((a, b) => (b.viewsCount || 0) + b.engagements * 3 - ((a.viewsCount || 0) + a.engagements * 3))
      .slice(0, 5);

    res.json({
      summary: {
        totalPosts: myPosts.length,
        totalViews,
        weeklyViews,
        monthlyViews,
        totalReactions,
        totalComments,
        engagementRate,
        followersCount: followerRows.length,
        weeklyNewFollowers,
        monthlyNewFollowers,
      },
      breakdownByType: Array.from(bucketMap.values()),
      weeklySeries,
      topPosts,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load Creator Studio analytics' });
  }
});

apiRouter.patch('/posts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Post not found' });
    if (existing.authorId !== me.id) {
      return res.status(403).json({ error: 'You can only edit your own posts' });
    }

    const content =
      typeof req.body.content === 'string' ? req.body.content.trim().slice(0, 2000) : existing.content;
    const [updated] = await db
      .update(posts)
      .set({
        content,
        hashtags: extractHashtags(content),
        updatedAt: new Date(),
      })
      .where(eq(posts.id, postId))
      .returning();

    res.json({ post: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update post' });
  }
});

apiRouter.delete('/posts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Post not found' });
    if (existing.authorId !== me.id && me.role !== 'admin' && me.role !== 'moderator') {
      return res.status(403).json({ error: 'Not authorized to delete this post' });
    }

    await db.delete(posts).where(eq(posts.id, postId));
    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete post' });
  }
});

apiRouter.post('/posts/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    const reaction = ['like', 'spark', 'insight'].includes(req.body.reaction)
      ? req.body.reaction
      : 'like';
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const existing = await db
      .select()
      .from(postReactions)
      .where(and(eq(postReactions.postId, postId), eq(postReactions.userId, me.id)))
      .limit(1);

    if (existing.length > 0 && existing[0].reaction === reaction) {
      await db.delete(postReactions).where(eq(postReactions.id, existing[0].id));
      return res.json({ reaction: null });
    }

    await db
      .insert(postReactions)
      .values({ postId, userId: me.id, reaction })
      .onConflictDoUpdate({
        target: [postReactions.postId, postReactions.userId],
        set: { reaction },
      });

    if (post.authorId !== me.id) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientId: post.authorId,
          actorId: me.id,
          type: 'like',
          entityId: post.id,
          message: `${me.displayName} reacted (${reaction}) to your post`,
        })
        .returning();
      realtimeHub.sendToUsers([post.authorId], {
        type: 'notification:new',
        notification: notif,
      });
    }

    res.json({ reaction });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to react to post' });
  }
});

apiRouter.post('/posts/:id/vote', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    const optionIndex = Number(req.body.optionIndex);
    if (!postId || !Number.isInteger(optionIndex) || optionIndex < 0) {
      return res.status(400).json({ error: 'Invalid vote payload' });
    }

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post || optionIndex >= (post.pollOptions || []).length) {
      return res.status(404).json({ error: 'Poll option not found' });
    }

    await db
      .insert(pollVotes)
      .values({ postId, userId: me.id, optionIndex })
      .onConflictDoUpdate({
        target: [pollVotes.postId, pollVotes.userId],
        set: { optionIndex },
      });

    res.json({ voted: optionIndex });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record vote' });
  }
});

apiRouter.post('/posts/:id/not-interested', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, me.id))
      .limit(1);

    const existingList = prefs?.notInterestedPostIds || [];
    const updatedList = [...new Set([...existingList, postId])];

    await db
      .insert(userPreferences)
      .values({ userId: me.id, notInterestedPostIds: updatedList })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { notInterestedPostIds: updatedList, updatedAt: new Date() },
      });

    res.json({ hidden: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update preference' });
  }
});

apiRouter.get('/posts/:id/comments', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const rows = await db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.authorId, users.id))
      .where(eq(comments.postId, postId))
      .orderBy(desc(comments.createdAt));

    res.json({
      comments: rows.map((r) => ({
        ...r.comment,
        author: publicUserProjection(r.author),
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load comments' });
  }
});

apiRouter.post('/posts/:id/comments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const { content = '', voiceAudioUrl = '', voiceDuration = 0, parentId = null } = req.body;
    const safeVoice = voiceAudioUrl
      ? persistUploadedMediaUrl(voiceAudioUrl, 'comment_voice')
      : '';

    if ((!content || !String(content).trim()) && !safeVoice) {
      return res.status(400).json({ error: 'Comment text or voice clip required' });
    }

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const [created] = await db
      .insert(comments)
      .values({
        postId,
        authorId: me.id,
        parentId: parsePositiveInt(parentId),
        content: String(content || '').trim().slice(0, 1000),
        voiceAudioUrl: safeVoice,
        voiceDuration: Math.min(120, Math.max(0, Number(voiceDuration) || 0)),
      })
      .returning();

    if (post.authorId !== me.id) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientId: post.authorId,
          actorId: me.id,
          type: 'comment',
          entityId: post.id,
          message: `${me.displayName} commented on your post`,
        })
        .returning();
      realtimeHub.sendToUsers([post.authorId], {
        type: 'notification:new',
        notification: notif,
      });
    }

    res.status(201).json({
      comment: { ...created, author: publicUserProjection(me) },
    });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to post comment' });
  }
});

apiRouter.post('/posts/:id/bookmark', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const postId = parsePositiveInt(req.params.id);
    if (!postId) return res.status(400).json({ error: 'Invalid post ID' });

    const collectionName =
      typeof req.body.collectionName === 'string' && req.body.collectionName.trim()
        ? req.body.collectionName.trim().slice(0, 40)
        : 'Saved';

    const existing = await db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, me.id), eq(bookmarks.postId, postId)))
      .limit(1);

    if (existing.length > 0 && !req.body.collectionName) {
      await db.delete(bookmarks).where(eq(bookmarks.id, existing[0].id));
      return res.json({ bookmarked: false, collectionName: null });
    }

    await db
      .insert(bookmarks)
      .values({ userId: me.id, postId, collectionName })
      .onConflictDoUpdate({
        target: [bookmarks.userId, bookmarks.postId],
        set: { collectionName },
      });

    res.json({ bookmarked: true, collectionName });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update bookmark' });
  }
});

apiRouter.get('/bookmarks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const rows = await db
      .select({ bookmark: bookmarks, post: posts, author: users })
      .from(bookmarks)
      .innerJoin(posts, eq(bookmarks.postId, posts.id))
      .innerJoin(users, eq(posts.authorId, users.id))
      .where(eq(bookmarks.userId, me.id))
      .orderBy(desc(bookmarks.createdAt));

    res.json({
      bookmarks: rows.map((r) => ({
        ...r.bookmark,
        post: { ...r.post, author: publicUserProjection(r.author) },
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load Smart Archive' });
  }
});

// ==================== STORIES & MY MOMENTS ====================

apiRouter.get('/stories', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const now = new Date();
    const viewerId = req.dbUser?.id;

    let followingIds: number[] = [];
    if (viewerId) {
      const fRows = await db
        .select({ followingId: follows.followingId })
        .from(follows)
        .where(eq(follows.followerId, viewerId));
      followingIds = fRows.map((f) => f.followingId);
    }

    const rows = await db
      .select({ story: stories, author: users })
      .from(stories)
      .innerJoin(users, eq(stories.authorId, users.id))
      .where(gt(stories.expiresAt, now))
      .orderBy(desc(stories.createdAt))
      .limit(40);

    const visibleRows = rows.filter((r) => {
      if (r.story.audience === 'close_friends') {
        return viewerId === r.story.authorId || followingIds.includes(r.story.authorId);
      }
      return true;
    });

    const storyIds = visibleRows.map((r) => r.story.id);
    const views =
      storyIds.length > 0
        ? await db
            .select({ view: storyViews, viewer: users })
            .from(storyViews)
            .innerJoin(users, eq(storyViews.viewerId, users.id))
            .where(inArray(storyViews.storyId, storyIds))
        : [];

    res.json({
      stories: visibleRows.map((r) => {
        const sViews = views.filter((v) => v.view.storyId === r.story.id);
        return {
          ...r.story,
          author: publicUserProjection(r.author),
          viewCount: sViews.length,
          hasViewed: Boolean(viewerId && sViews.some((v) => v.view.viewerId === viewerId)),
          viewers:
            viewerId === r.story.authorId
              ? sViews.map((v) => ({
                  ...publicUserProjection(v.viewer),
                  reaction: v.view.reaction,
                  viewedAt: v.view.viewedAt,
                }))
              : [],
        };
      }),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load stories' });
  }
});

apiRouter.post('/stories', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      mediaUrl = '',
      mediaType = 'photo',
      caption = '',
      textOverlay = '',
      audience = 'public',
      isFeatured = false,
    } = req.body;

    const safeMedia = mediaUrl ? persistUploadedMediaUrl(mediaUrl, 'story') : '';
    if (!safeMedia && !textOverlay.trim() && !caption.trim()) {
      return res.status(400).json({ error: 'Story media or text is required' });
    }

    const [created] = await db
      .insert(stories)
      .values({
        authorId: me.id,
        mediaUrl: safeMedia,
        mediaType: ['photo', 'video', 'text'].includes(mediaType) ? mediaType : 'photo',
        caption: String(caption || '').trim().slice(0, 240),
        textOverlay: String(textOverlay || '').trim().slice(0, 100),
        audience: audience === 'close_friends' ? 'close_friends' : 'public',
        isFeatured: Boolean(isFeatured),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .returning();

    res.status(201).json({
      story: { ...created, author: publicUserProjection(me), viewCount: 0, viewers: [] },
    });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to publish story' });
  }
});

apiRouter.delete('/stories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const storyId = parsePositiveInt(req.params.id);
    if (!storyId) return res.status(400).json({ error: 'Invalid story ID' });

    const [existing] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, storyId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Story not found' });
    if (existing.authorId !== me.id && me.role !== 'admin' && me.role !== 'moderator') {
      return res.status(403).json({ error: 'Not authorized to delete this story' });
    }

    await db.delete(stories).where(eq(stories.id, storyId));
    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete story' });
  }
});

apiRouter.post('/stories/:id/view', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const storyId = parsePositiveInt(req.params.id);
    if (!storyId) return res.status(400).json({ error: 'Invalid story ID' });

    const reaction =
      typeof req.body.reaction === 'string' ? req.body.reaction.slice(0, 12) : '';

    await db
      .insert(storyViews)
      .values({ storyId, viewerId: me.id, reaction })
      .onConflictDoUpdate({
        target: [storyViews.storyId, storyViews.viewerId],
        set: { ...(reaction ? { reaction } : {}), viewedAt: new Date() },
      });

    res.json({ recorded: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record view' });
  }
});

apiRouter.post('/stories/:id/reply', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const storyId = parsePositiveInt(req.params.id);
    if (!storyId) return res.status(400).json({ error: 'Invalid story ID' });

    const messageText =
      typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 500) : '';
    if (!messageText) return res.status(400).json({ error: 'Reply message is required' });

    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, storyId))
      .limit(1);
    if (!story) return res.status(404).json({ error: 'Story not found' });

    await db
      .insert(storyViews)
      .values({ storyId, viewerId: me.id, reaction: messageText.slice(0, 12) })
      .onConflictDoUpdate({
        target: [storyViews.storyId, storyViews.viewerId],
        set: { reaction: messageText.slice(0, 12), viewedAt: new Date() },
      });

    if (story.authorId !== me.id) {
      // Find or create direct conversation with story author
      const myConvs = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, me.id));
      const authorConvs = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, story.authorId));
      const sharedIds = myConvs
        .map((c) => c.conversationId)
        .filter((id) => authorConvs.some((a) => a.conversationId === id));

      let convId: number | null = null;
      if (sharedIds.length > 0) {
        const [directMatch] = await db
          .select()
          .from(conversations)
          .where(and(inArray(conversations.id, sharedIds), eq(conversations.type, 'direct')))
          .limit(1);
        if (directMatch) convId = directMatch.id;
      }

      if (!convId) {
        const [createdConv] = await db
          .insert(conversations)
          .values({ type: 'direct', title: '', createdById: me.id })
          .returning();
        await db.insert(conversationMembers).values([
          { conversationId: createdConv.id, userId: me.id, role: 'admin' },
          { conversationId: createdConv.id, userId: story.authorId, role: 'member' },
        ]);
        convId = createdConv.id;
      }

      const [dm] = await db
        .insert(messages)
        .values({
          conversationId: convId,
          senderId: me.id,
          plaintext: `Story reply: ${messageText}`,
          messageType: 'text',
        })
        .returning();

      realtimeHub.sendToUsers([me.id, story.authorId], {
        type: 'message:new',
        conversationId: convId,
        message: { ...dm, sender: publicUserProjection(me) },
      });

      const [notif] = await db
        .insert(notifications)
        .values({
          recipientId: story.authorId,
          actorId: me.id,
          type: 'message',
          entityId: convId,
          message: `${me.displayName} replied to your story`,
        })
        .returning();
      realtimeHub.sendToUsers([story.authorId], {
        type: 'notification:new',
        notification: notif,
      });
    }

    res.status(201).json({ sent: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to reply to story' });
  }
});

// ==================== EXPLORE, COMMUNITIES, CHANNELS & SPACES ====================

apiRouter.get('/explore', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const recentPosts = await getFeedPosts({ viewerId: req.dbUser?.id, mode: 'foryou' });

    const tagCounts = new Map<string, number>();
    for (const p of recentPosts) {
      for (const h of p.hashtags || []) {
        tagCounts.set(h, (tagCounts.get(h) || 0) + 1);
      }
    }
    const trendingHashtags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag, count]) => ({ tag, count }));

    const shortVideos = recentPosts.filter(
      (p) => p.isShortVideo || p.postType === 'video' || p.postType === 'moment'
    );

    res.json({
      trendingHashtags,
      shortVideos,
      popularPosts: recentPosts.slice(0, 12),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load explore feed' });
  }
});

apiRouter.get('/communities', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(communities).orderBy(desc(communities.createdAt));
    const members = await db.select().from(communityMembers);
    const viewerId = req.dbUser?.id;
    const pendingReqs = viewerId
      ? await db
          .select()
          .from(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.userId, viewerId),
              eq(communityJoinRequests.status, 'pending')
            )
          )
      : [];

    res.json({
      communities: rows.map((c) => {
        const cMembers = members.filter((m) => m.communityId === c.id);
        const myMembership = viewerId
          ? cMembers.find((m) => m.userId === viewerId) || null
          : null;
        const myReq = pendingReqs.find((r) => r.communityId === c.id) || null;
        return {
          ...c,
          memberCount: cMembers.length,
          isMember: Boolean(myMembership),
          myRole: myMembership?.role || null,
          pendingRequestStatus: myReq ? myReq.requestType : null,
        };
      }),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load communities' });
  }
});

apiRouter.post('/communities', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      name,
      description = '',
      category = 'General',
      coverUrl = '',
      isPrivate = false,
    } = req.body;
    if (typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Community name is required' });
    }
    const slugBase = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30);
    const slug = `${slugBase || 'community'}-${Date.now().toString(36)}`;

    const [created] = await db
      .insert(communities)
      .values({
        slug,
        name: name.trim().slice(0, 80),
        description: String(description).trim().slice(0, 400),
        category: String(category).trim().slice(0, 40) || 'General',
        coverUrl: coverUrl ? persistUploadedMediaUrl(coverUrl, 'community') : '',
        isPrivate: Boolean(isPrivate),
        ownerId: me.id,
      })
      .returning();

    await db
      .insert(communityMembers)
      .values({ communityId: created.id, userId: me.id, role: 'owner' });

    res.status(201).json({
      community: {
        ...created,
        memberCount: 1,
        isMember: true,
        myRole: 'owner',
        pendingRequestStatus: null,
      },
    });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to create community' });
  }
});

apiRouter.get('/communities/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const communityId = parsePositiveInt(req.params.id);
    if (!communityId) return res.status(400).json({ error: 'Invalid community ID' });

    const [comm] = await db
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) return res.status(404).json({ error: 'Community not found' });

    const viewerId = req.dbUser?.id;
    const memberRows = await db
      .select({ member: communityMembers, user: users })
      .from(communityMembers)
      .innerJoin(users, eq(communityMembers.userId, users.id))
      .where(eq(communityMembers.communityId, communityId));

    const myMembership = viewerId
      ? memberRows.find((r) => r.member.userId === viewerId) || null
      : null;
    const isAdminOrMod =
      myMembership?.member.role === 'owner' ||
      myMembership?.member.role === 'moderator' ||
      req.dbUser?.role === 'admin';

    const reqRows = isAdminOrMod
      ? await db
          .select({ req: communityJoinRequests, user: users })
          .from(communityJoinRequests)
          .innerJoin(users, eq(communityJoinRequests.userId, users.id))
          .where(
            and(
              eq(communityJoinRequests.communityId, communityId),
              eq(communityJoinRequests.status, 'pending')
            )
          )
          .orderBy(desc(communityJoinRequests.createdAt))
      : viewerId
      ? await db
          .select({ req: communityJoinRequests, user: users })
          .from(communityJoinRequests)
          .innerJoin(users, eq(communityJoinRequests.userId, users.id))
          .where(
            and(
              eq(communityJoinRequests.communityId, communityId),
              eq(communityJoinRequests.userId, viewerId),
              eq(communityJoinRequests.status, 'pending')
            )
          )
      : [];

    const canViewPosts = !comm.isPrivate || Boolean(myMembership) || req.dbUser?.role === 'admin';
    const communityPosts = canViewPosts
      ? await getFeedPosts({
          viewerId,
          mode: 'latest',
          communityId,
          limit: 50,
        })
      : [];

    const myPending = viewerId
      ? reqRows.find((r) => r.req.userId === viewerId && r.req.status === 'pending')
      : null;

    res.json({
      community: {
        ...comm,
        memberCount: memberRows.length,
        isMember: Boolean(myMembership),
        myRole: myMembership?.member.role || null,
        pendingRequestStatus: myPending?.req.requestType || null,
      },
      members: memberRows.map((r) => ({
        id: r.member.id,
        userId: r.member.userId,
        role: r.member.role,
        joinedAt: r.member.joinedAt,
        user: publicUserProjection(r.user),
      })),
      joinRequests: reqRows.map((r) => ({
        ...r.req,
        user: publicUserProjection(r.user),
      })),
      posts: communityPosts,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load community details' });
  }
});

apiRouter.patch('/communities/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    if (!communityId) return res.status(400).json({ error: 'Invalid community ID' });

    const [comm] = await db
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) return res.status(404).json({ error: 'Community not found' });

    const [member] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);
    if (
      comm.ownerId !== me.id &&
      member?.role !== 'owner' &&
      member?.role !== 'moderator' &&
      me.role !== 'admin'
    ) {
      return res.status(403).json({ error: 'Moderator or owner permissions required' });
    }

    const { name, description, category, isPrivate } = req.body;
    const [updated] = await db
      .update(communities)
      .set({
        ...(typeof name === 'string' && name.trim().length >= 2
          ? { name: name.trim().slice(0, 80) }
          : {}),
        ...(typeof description === 'string'
          ? { description: description.trim().slice(0, 400) }
          : {}),
        ...(typeof category === 'string' && category.trim()
          ? { category: category.trim().slice(0, 40) }
          : {}),
        ...(typeof isPrivate === 'boolean' ? { isPrivate } : {}),
      })
      .where(eq(communities.id, communityId))
      .returning();

    res.json({ community: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update community' });
  }
});

apiRouter.post('/communities/:id/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    if (!communityId) return res.status(400).json({ error: 'Invalid community ID' });

    const [comm] = await db
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) return res.status(404).json({ error: 'Community not found' });

    const existing = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      if (comm.ownerId === me.id) {
        return res.status(400).json({ error: 'Community owner cannot leave without deleting or transferring ownership.' });
      }
      await db.delete(communityMembers).where(eq(communityMembers.id, existing[0].id));
      return res.json({ joined: false, pending: false });
    }

    if (comm.isPrivate) {
      const [pending] = await db
        .select()
        .from(communityJoinRequests)
        .where(
          and(
            eq(communityJoinRequests.communityId, communityId),
            eq(communityJoinRequests.userId, me.id),
            eq(communityJoinRequests.status, 'pending')
          )
        )
        .limit(1);

      if (pending) {
        await db.delete(communityJoinRequests).where(eq(communityJoinRequests.id, pending.id));
        return res.json({ joined: false, pending: false });
      }

      await db.insert(communityJoinRequests).values({
        communityId,
        userId: me.id,
        requestType: 'request',
        status: 'pending',
        message: typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 200) : '',
      });

      const [notif] = await db
        .insert(notifications)
        .values({
          recipientId: comm.ownerId,
          actorId: me.id,
          type: 'community',
          entityId: communityId,
          message: `${me.displayName} requested to join ${comm.name}`,
        })
        .returning();
      realtimeHub.sendToUsers([comm.ownerId], {
        type: 'notification:new',
        notification: notif,
      });

      return res.json({ joined: false, pending: true });
    }

    await db
      .insert(communityMembers)
      .values({ communityId, userId: me.id, role: 'member' });
    res.json({ joined: true, pending: false });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update membership' });
  }
});

apiRouter.post('/communities/:id/invite', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    const targetUserId = parsePositiveInt(req.body?.userId);
    if (!communityId || !targetUserId) {
      return res.status(400).json({ error: 'Valid community and user ID required' });
    }

    const [comm] = await db
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) return res.status(404).json({ error: 'Community not found' });

    const [myMember] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!myMember || !['owner', 'moderator'].includes(myMember.role)) {
      return res.status(403).json({ error: 'Only community admins or moderators can invite users' });
    }

    const [existingMember] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, targetUserId)
        )
      )
      .limit(1);
    if (existingMember) {
      return res.status(400).json({ error: 'User is already a member of this community' });
    }

    const [reqRow] = await db
      .insert(communityJoinRequests)
      .values({
        communityId,
        userId: targetUserId,
        invitedById: me.id,
        requestType: 'invite',
        status: 'pending',
        message: `Invited by @${me.username}`,
      })
      .returning();

    const [notif] = await db
      .insert(notifications)
      .values({
        recipientId: targetUserId,
        actorId: me.id,
        type: 'community',
        entityId: communityId,
        message: `${me.displayName} invited you to join ${comm.name}`,
      })
      .returning();
    realtimeHub.sendToUsers([targetUserId], {
      type: 'notification:new',
      notification: notif,
    });

    res.status(201).json({ request: reqRow });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to send invitation' });
  }
});

apiRouter.post('/communities/:id/requests/:reqId/respond', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    const reqId = parsePositiveInt(req.params.reqId);
    const action = req.body?.action === 'approve' ? 'approve' : 'reject';
    if (!communityId || !reqId) return res.status(400).json({ error: 'Invalid ID' });

    const [reqRow] = await db
      .select()
      .from(communityJoinRequests)
      .where(
        and(
          eq(communityJoinRequests.id, reqId),
          eq(communityJoinRequests.communityId, communityId)
        )
      )
      .limit(1);
    if (!reqRow) return res.status(404).json({ error: 'Request not found' });

    const [myMember] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);
    const isAdminOrMod =
      myMember && ['owner', 'moderator'].includes(myMember.role);
    const isInvitedSelf =
      reqRow.requestType === 'invite' && reqRow.userId === me.id;

    if (!isAdminOrMod && !isInvitedSelf && me.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized to respond to this request' });
    }

    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    await db
      .update(communityJoinRequests)
      .set({ status: nextStatus })
      .where(eq(communityJoinRequests.id, reqId));

    if (action === 'approve') {
      await db
        .insert(communityMembers)
        .values({ communityId, userId: reqRow.userId, role: 'member' })
        .onConflictDoNothing();
    }

    res.json({ status: nextStatus });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to respond to join request' });
  }
});

apiRouter.patch('/communities/:id/members/:userId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    const targetUserId = parsePositiveInt(req.params.userId);
    if (!communityId || !targetUserId) {
      return res.status(400).json({ error: 'Invalid IDs' });
    }

    const [myMember] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);
    if ((!myMember || !['owner', 'moderator'].includes(myMember.role)) && me.role !== 'admin') {
      return res.status(403).json({ error: 'Community admin or moderator role required' });
    }

    const [targetMember] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, targetUserId)
        )
      )
      .limit(1);
    if (!targetMember) return res.status(404).json({ error: 'Member not found' });
    if (targetMember.role === 'owner') {
      return res.status(403).json({ error: 'Cannot modify community owner' });
    }

    if (req.body?.action === 'remove') {
      await db.delete(communityMembers).where(eq(communityMembers.id, targetMember.id));
      return res.json({ removed: true });
    }

    const nextRole = req.body?.role === 'moderator' ? 'moderator' : 'member';
    if (myMember?.role !== 'owner' && me.role !== 'admin') {
      return res.status(403).json({ error: 'Only community owner can promote or demote moderators' });
    }
    const [updated] = await db
      .update(communityMembers)
      .set({ role: nextRole })
      .where(eq(communityMembers.id, targetMember.id))
      .returning();

    res.json({ member: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update member role' });
  }
});

apiRouter.post('/communities/:id/posts', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const communityId = parsePositiveInt(req.params.id);
    if (!communityId) return res.status(400).json({ error: 'Invalid community ID' });

    const [member] = await db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, communityId),
          eq(communityMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!member) {
      return res.status(403).json({ error: 'Join the community to post discussions' });
    }

    const { content = '', postType = 'text', mediaUrls = [] } = req.body;
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Post content is required' });
    }

    const safeMedia = Array.isArray(mediaUrls)
      ? mediaUrls
          .slice(0, 4)
          .map((u) => persistUploadedMediaUrl(u, 'community_post'))
          .filter(Boolean)
      : [];

    const [created] = await db
      .insert(posts)
      .values({
        authorId: me.id,
        communityId,
        content: content.trim().slice(0, 2000),
        postType: safeMedia.length > 0 ? 'photo' : ['text', 'poll'].includes(postType) ? postType : 'text',
        mediaUrls: safeMedia,
        hashtags: extractHashtags(content),
      })
      .returning();

    res.status(201).json({ post: created });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to publish community post' });
  }
});

apiRouter.get('/channels', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(channels).orderBy(desc(channels.createdAt));
    const members = await db.select().from(channelMembers);
    const postsRows = await db
      .select({ post: channelPosts, author: users })
      .from(channelPosts)
      .innerJoin(users, eq(channelPosts.authorId, users.id))
      .orderBy(desc(channelPosts.createdAt))
      .limit(50);

    const viewerId = req.dbUser?.id;

    res.json({
      channels: rows.map((c) => {
        const cMembers = members.filter((m) => m.channelId === c.id);
        const cPosts = postsRows
          .filter((p) => p.post.channelId === c.id)
          .map((p) => ({ ...p.post, author: publicUserProjection(p.author) }));
        return {
          ...c,
          subscriberCount: cMembers.length,
          isSubscribed: viewerId ? cMembers.some((m) => m.userId === viewerId) : false,
          posts: cPosts,
        };
      }),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load channels' });
  }
});

apiRouter.post('/channels', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const { name, description = '', communityId = null } = req.body;
    if (typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Channel name is required' });
    }
    const slug = `${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28)}-${Date.now().toString(36)}`;

    const [created] = await db
      .insert(channels)
      .values({
        communityId: parsePositiveInt(communityId),
        slug,
        name: name.trim().slice(0, 80),
        description: String(description).trim().slice(0, 300),
        ownerId: me.id,
      })
      .returning();

    await db
      .insert(channelMembers)
      .values({ channelId: created.id, userId: me.id, role: 'owner' });

    res.status(201).json({
      channel: { ...created, subscriberCount: 1, isSubscribed: true, posts: [] },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create channel' });
  }
});

apiRouter.post('/channels/:id/subscribe', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const channelId = parsePositiveInt(req.params.id);
    if (!channelId) return res.status(400).json({ error: 'Invalid channel ID' });

    const existing = await db
      .select()
      .from(channelMembers)
      .where(
        and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, me.id))
      )
      .limit(1);

    if (existing.length > 0) {
      await db.delete(channelMembers).where(eq(channelMembers.id, existing[0].id));
      return res.json({ subscribed: false });
    }

    await db
      .insert(channelMembers)
      .values({ channelId, userId: me.id, role: 'subscriber' });
    res.json({ subscribed: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update subscription' });
  }
});

apiRouter.post('/channels/:id/posts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const channelId = parsePositiveInt(req.params.id);
    if (!channelId) return res.status(400).json({ error: 'Invalid channel ID' });

    const [channel] = await db
      .select()
      .from(channels)
      .where(eq(channels.id, channelId))
      .limit(1);
    if (!channel) return res.status(404).json({ error: 'Channel not found' });
    if (channel.ownerId !== me.id) {
      return res.status(403).json({ error: 'Only channel owners can broadcast' });
    }

    const { content, mediaUrl = '' } = req.body;
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Broadcast content is required' });
    }

    const [created] = await db
      .insert(channelPosts)
      .values({
        channelId,
        authorId: me.id,
        content: content.trim().slice(0, 2000),
        mediaUrl: mediaUrl ? persistUploadedMediaUrl(mediaUrl, 'channel') : '',
      })
      .returning();

    res.status(201).json({ post: { ...created, author: publicUserProjection(me) } });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to publish channel post' });
  }
});

apiRouter.post('/channel-posts/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const postId = parsePositiveInt(req.params.id);
    const key = typeof req.body.key === 'string' ? req.body.key.slice(0, 16) : 'heart';
    if (!postId) return res.status(400).json({ error: 'Invalid ID' });

    const [existing] = await db
      .select()
      .from(channelPosts)
      .where(eq(channelPosts.id, postId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const reactions = { ...(existing.reactions || {}) };
    reactions[key] = (reactions[key] || 0) + 1;

    const [updated] = await db
      .update(channelPosts)
      .set({ reactions })
      .where(eq(channelPosts.id, postId))
      .returning();

    res.json({ reactions: updated.reactions });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to react' });
  }
});

// ==================== HATK SPACES (LIVE AUDIO & TEXT ROOMS) ====================

apiRouter.get('/spaces', optionalAuth, async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({ space: spaces, host: users })
      .from(spaces)
      .innerJoin(users, eq(spaces.hostId, users.id))
      .where(eq(spaces.isLive, true))
      .orderBy(desc(spaces.createdAt));

    const spaceIds = rows.map((r) => r.space.id);
    const msgRows =
      spaceIds.length > 0
        ? await db
            .select({ msg: spaceMessages, author: users })
            .from(spaceMessages)
            .innerJoin(users, eq(spaceMessages.authorId, users.id))
            .where(inArray(spaceMessages.spaceId, spaceIds))
            .orderBy(spaceMessages.createdAt)
        : [];

    res.json({
      spaces: rows.map((r) => ({
        ...r.space,
        viewerCount: realtimeHub.getSpaceViewerCount(r.space.id),
        host: publicUserProjection(r.host),
        messages: msgRows
          .filter((m) => m.msg.spaceId === r.space.id)
          .map((m) => ({ ...m.msg, author: publicUserProjection(m.author) })),
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load HATK Spaces' });
  }
});

apiRouter.post('/spaces', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      title,
      topic = 'General',
      communityId = null,
      streamType = 'audio',
      description = '',
    } = req.body;
    if (typeof title !== 'string' || title.trim().length < 3) {
      return res.status(400).json({ error: 'Space title is required' });
    }

    const [created] = await db
      .insert(spaces)
      .values({
        hostId: me.id,
        communityId: parsePositiveInt(communityId),
        title: title.trim().slice(0, 120),
        topic: String(topic).trim().slice(0, 40) || 'General',
        streamType: streamType === 'video' ? 'video' : 'audio',
        description: String(description || '').trim().slice(0, 300),
        activeSpeakerIds: [me.id],
        isLive: true,
      })
      .returning();

    res.status(201).json({
      space: {
        ...created,
        viewerCount: 1,
        host: publicUserProjection(me),
        messages: [],
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to start HATK Space' });
  }
});

apiRouter.post('/spaces/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const spaceId = parsePositiveInt(req.params.id);
    if (!spaceId) return res.status(400).json({ error: 'Invalid space ID' });

    const { content } = req.body;
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Message content required' });
    }

    const [space] = await db.select().from(spaces).where(eq(spaces.id, spaceId)).limit(1);
    if (!space || !space.isLive) {
      return res.status(404).json({ error: 'Live stream has ended' });
    }
    if ((space.mutedUserIds || []).includes(me.id)) {
      return res.status(403).json({ error: 'You are muted by the stream host' });
    }

    const [created] = await db
      .insert(spaceMessages)
      .values({ spaceId, authorId: me.id, content: content.trim().slice(0, 500) })
      .returning();

    const payload = { ...created, author: publicUserProjection(me) };
    realtimeHub.broadcastSpace(spaceId, {
      type: 'space:message',
      spaceId,
      message: payload,
    });

    res.status(201).json({ message: payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to send Space message' });
  }
});

apiRouter.post('/spaces/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const spaceId = parsePositiveInt(req.params.id);
    if (!spaceId) return res.status(400).json({ error: 'Invalid space ID' });
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.slice(0, 8) : '❤️';

    realtimeHub.broadcastSpace(spaceId, {
      type: 'space:reaction',
      spaceId,
      emoji,
      userId: me.id,
      displayName: me.displayName,
    });
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to send reaction' });
  }
});

apiRouter.post('/spaces/:id/invite', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const spaceId = parsePositiveInt(req.params.id);
    const guestId = parsePositiveInt(req.body?.userId);
    if (!spaceId || !guestId) return res.status(400).json({ error: 'Invalid IDs' });

    const [space] = await db.select().from(spaces).where(eq(spaces.id, spaceId)).limit(1);
    if (!space) return res.status(404).json({ error: 'Live stream not found' });
    if (space.hostId !== me.id && me.role !== 'admin') {
      return res.status(403).json({ error: 'Only host can invite guests' });
    }

    const invitedGuestIds = [...new Set([...(space.invitedGuestIds || []), guestId])];
    const [updated] = await db
      .update(spaces)
      .set({ invitedGuestIds })
      .where(eq(spaces.id, spaceId))
      .returning();

    const [notif] = await db
      .insert(notifications)
      .values({
        recipientId: guestId,
        actorId: me.id,
        type: 'space',
        entityId: spaceId,
        message: `${me.displayName} invited you to co-host "${space.title}"`,
      })
      .returning();

    realtimeHub.sendToUsers([guestId], { type: 'notification:new', notification: notif });
    realtimeHub.broadcastSpace(spaceId, { type: 'space:updated', spaceId, space: updated });
    res.json({ space: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to invite guest' });
  }
});

apiRouter.post('/spaces/:id/stage', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const spaceId = parsePositiveInt(req.params.id);
    if (!spaceId) return res.status(400).json({ error: 'Invalid space ID' });

    const [space] = await db.select().from(spaces).where(eq(spaces.id, spaceId)).limit(1);
    if (!space) return res.status(404).json({ error: 'Live stream not found' });

    const action = String(req.body?.action || '');
    const targetUserId = parsePositiveInt(req.body?.userId) || me.id;
    const isHostOrAdmin = space.hostId === me.id || me.role === 'admin';

    let speakers = new Set<number>(space.activeSpeakerIds || [space.hostId]);
    let muted = new Set<number>(space.mutedUserIds || []);

    if (action === 'accept_invite') {
      if (!(space.invitedGuestIds || []).includes(me.id) && !isHostOrAdmin) {
        return res.status(403).json({ error: 'No stage invitation found' });
      }
      speakers.add(me.id);
    } else if (isHostOrAdmin) {
      if (action === 'add_speaker') speakers.add(targetUserId);
      if (action === 'remove_speaker' && targetUserId !== space.hostId) {
        speakers.delete(targetUserId);
      }
      if (action === 'mute' && targetUserId !== space.hostId) {
        muted.add(targetUserId);
        speakers.delete(targetUserId);
      }
      if (action === 'unmute') {
        muted.delete(targetUserId);
      }
    } else {
      return res.status(403).json({ error: 'Host permissions required' });
    }

    const [updated] = await db
      .update(spaces)
      .set({
        activeSpeakerIds: [...speakers],
        mutedUserIds: [...muted],
      })
      .where(eq(spaces.id, spaceId))
      .returning();

    realtimeHub.broadcastSpace(spaceId, { type: 'space:updated', spaceId, space: updated });
    res.json({ space: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update live stage' });
  }
});

apiRouter.post('/spaces/:id/end', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const spaceId = parsePositiveInt(req.params.id);
    if (!spaceId) return res.status(400).json({ error: 'Invalid space ID' });

    const [space] = await db.select().from(spaces).where(eq(spaces.id, spaceId)).limit(1);
    if (!space) return res.status(404).json({ error: 'Space not found' });
    if (space.hostId !== me.id && me.role !== 'admin') {
      return res.status(403).json({ error: 'Only the host can end this Space' });
    }

    await db.update(spaces).set({ isLive: false }).where(eq(spaces.id, spaceId));
    realtimeHub.broadcastSpace(spaceId, { type: 'space:ended', spaceId });
    res.json({ ended: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to end Space' });
  }
});

// ==================== PRIVATE MESSAGING & E2EE SECRET CHATS ====================

apiRouter.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const memberships = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, me.id));

    const convIds = memberships.map((m) => m.conversationId);
    if (convIds.length === 0) return res.json({ conversations: [] });

    const [convRows, memberRows, msgRows] = await Promise.all([
      db
        .select()
        .from(conversations)
        .where(inArray(conversations.id, convIds))
        .orderBy(desc(conversations.isPinned), desc(conversations.createdAt)),
      db
        .select({ member: conversationMembers, user: users })
        .from(conversationMembers)
        .innerJoin(users, eq(conversationMembers.userId, users.id))
        .where(inArray(conversationMembers.conversationId, convIds)),
      db
        .select()
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, convIds),
            eq(messages.isDeleted, false),
            or(isNull(messages.deliverAt), lte(messages.deliverAt, new Date()))
          )
        )
        .orderBy(desc(messages.createdAt)),
    ]);

    const result = convRows.map((c) => {
      const participants = memberRows
        .filter((m) => m.member.conversationId === c.id)
        .map((m) => ({
          ...publicUserProjection(m.user),
          isOnline: realtimeHub.isUserOnline(m.user.id),
        }));
      const lastMessage = msgRows.find((m) => m.conversationId === c.id) || null;
      return {
        ...c,
        participants,
        lastMessage,
      };
    });

    res.json({ conversations: result });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load conversations' });
  }
});

apiRouter.post('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const {
      type = 'direct',
      title = '',
      participantIds = [],
      disappearSeconds = 0,
    } = req.body;

    const cleanIds = [
      ...new Set(
        (Array.isArray(participantIds) ? participantIds : [])
          .map((id) => parsePositiveInt(id))
          .filter((id): id is number => id !== null && id !== me.id)
      ),
    ];

    if (cleanIds.length === 0) {
      return res.status(400).json({ error: 'At least one participant is required' });
    }

    const convType = ['direct', 'group', 'secret'].includes(type) ? type : 'direct';

    // Reuse existing 1-to-1 conversation of same type if direct or secret
    if ((convType === 'direct' || convType === 'secret') && cleanIds.length === 1) {
      const otherId = cleanIds[0];
      const myConvs = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, me.id));
      const otherConvs = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, otherId));

      const sharedIds = myConvs
        .map((c) => c.conversationId)
        .filter((id) => otherConvs.some((o) => o.conversationId === id));

      if (sharedIds.length > 0) {
        const existingMatch = await db
          .select()
          .from(conversations)
          .where(
            and(
              inArray(conversations.id, sharedIds),
              eq(conversations.type, convType)
            )
          )
          .limit(1);
        if (existingMatch.length > 0) {
          return res.json({ conversation: existingMatch[0], reused: true });
        }
      }
    }

    const [created] = await db
      .insert(conversations)
      .values({
        type: convType,
        title: typeof title === 'string' ? title.trim().slice(0, 80) : '',
        disappearSeconds: Math.max(0, Number(disappearSeconds) || 0),
        createdById: me.id,
      })
      .returning();

    await db.insert(conversationMembers).values([
      { conversationId: created.id, userId: me.id, role: 'admin' },
      ...cleanIds.map((uid) => ({
        conversationId: created.id,
        userId: uid,
        role: 'member',
      })),
    ]);

    res.status(201).json({ conversation: created });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create conversation' });
  }
});

apiRouter.patch('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const convId = parsePositiveInt(req.params.id);
    if (!convId) return res.status(400).json({ error: 'Invalid ID' });

    const [member] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!member) return res.status(403).json({ error: 'Not a participant' });

    const { isPinned, isArchived, disappearSeconds } = req.body;
    const [updated] = await db
      .update(conversations)
      .set({
        ...(typeof isPinned === 'boolean' ? { isPinned } : {}),
        ...(typeof isArchived === 'boolean' ? { isArchived } : {}),
        ...(typeof disappearSeconds === 'number'
          ? { disappearSeconds: Math.max(0, Math.round(disappearSeconds)) }
          : {}),
      })
      .where(eq(conversations.id, convId))
      .returning();

    res.json({ conversation: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update conversation' });
  }
});

apiRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const convId = parsePositiveInt(req.params.id);
    if (!convId) return res.status(400).json({ error: 'Invalid conversation ID' });

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!membership) return res.status(403).json({ error: 'Access denied' });

    const now = new Date();
    const rows = await db
      .select({ message: messages, sender: users })
      .from(messages)
      .innerJoin(users, eq(messages.senderId, users.id))
      .where(
        and(
          eq(messages.conversationId, convId),
          eq(messages.isDeleted, false),
          or(isNull(messages.expiresAt), gt(messages.expiresAt, now)),
          or(
            isNull(messages.deliverAt),
            lte(messages.deliverAt, now),
            eq(messages.senderId, me.id)
          )
        )
      )
      .orderBy(messages.createdAt);

    res.json({
      messages: rows.map((r) => ({
        ...r.message,
        sender: publicUserProjection(r.sender),
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load messages' });
  }
});

apiRouter.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const convId = parsePositiveInt(req.params.id);
    if (!convId) return res.status(400).json({ error: 'Invalid conversation ID' });

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!membership) return res.status(403).json({ error: 'Not a participant' });

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, convId))
      .limit(1);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const {
      isEncrypted = false,
      ciphertext = '',
      iv = '',
      senderPublicKeyJwk = null,
      plaintext = '',
      messageType = 'text',
      attachmentUrl = '',
      attachmentName = '',
      replyToId = null,
      deliverAt = null,
      disappearSeconds = conv.disappearSeconds || 0,
    } = req.body;

    // Enforce strict Secret Chat zero-plaintext guarantee
    const encryptedMode = conv.type === 'secret' || Boolean(isEncrypted);
    if (encryptedMode) {
      if (typeof ciphertext !== 'string' || !ciphertext || typeof iv !== 'string' || !iv) {
        return res.status(400).json({
          error: 'Secret chats require client-side ciphertext and IV (no plaintext allowed)',
        });
      }
    } else if (
      (!plaintext || !String(plaintext).trim()) &&
      !attachmentUrl
    ) {
      return res.status(400).json({ error: 'Message content or attachment required' });
    }

    const safeAttachment = attachmentUrl
      ? persistUploadedMediaUrl(attachmentUrl, 'chat')
      : '';
    const deliverDate =
      typeof deliverAt === 'string' && deliverAt ? new Date(deliverAt) : null;
    const expiresAt =
      typeof disappearSeconds === 'number' && disappearSeconds > 0
        ? new Date(Date.now() + disappearSeconds * 1000)
        : null;

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        senderId: me.id,
        isEncrypted: encryptedMode,
        ciphertext: encryptedMode ? String(ciphertext) : '',
        iv: encryptedMode ? String(iv) : '',
        senderPublicKeyJwk: encryptedMode ? senderPublicKeyJwk : null,
        plaintext: encryptedMode ? '' : String(plaintext || '').trim().slice(0, 4000),
        messageType: ['text', 'voice', 'image', 'file', 'future'].includes(messageType)
          ? messageType
          : 'text',
        attachmentUrl: safeAttachment,
        attachmentName:
          typeof attachmentName === 'string' ? attachmentName.slice(0, 120) : '',
        replyToId: parsePositiveInt(replyToId),
        deliverAt:
          deliverDate && !Number.isNaN(deliverDate.getTime()) ? deliverDate : null,
        expiresAt,
      })
      .returning();

    const members = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, convId));

    const payload = { ...created, sender: publicUserProjection(me) };
    const isFuture = Boolean(
      created.deliverAt && new Date(created.deliverAt).getTime() > Date.now()
    );

    if (!isFuture) {
      realtimeHub.sendToUsers(
        members.map((m) => m.userId),
        {
          type: 'message:new',
          conversationId: convId,
          message: payload,
        }
      );

      for (const m of members) {
        if (m.userId !== me.id) {
          const [notif] = await db
            .insert(notifications)
            .values({
              recipientId: m.userId,
              actorId: me.id,
              type: 'message',
              entityId: convId,
              message: encryptedMode
                ? `${me.displayName} sent an encrypted Secret Chat message`
                : `${me.displayName} sent you a message`,
            })
            .returning();
          realtimeHub.sendToUsers([m.userId], {
            type: 'notification:new',
            notification: notif,
          });
        }
      }
    }

    res.status(201).json({ message: payload });
  } catch (error: any) {
    if (error instanceof UploadValidationError) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message || 'Failed to send message' });
  }
});

apiRouter.post('/messages/:id/react', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const msgId = parsePositiveInt(req.params.id);
    const emoji = typeof req.body.emoji === 'string' ? req.body.emoji.slice(0, 8) : '👍';
    if (!msgId) return res.status(400).json({ error: 'Invalid message ID' });

    const [msg] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!msg) return res.status(404).json({ error: 'Message not found' });

    const [membership] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, msg.conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!membership) return res.status(403).json({ error: 'Access denied' });

    const reactions = { ...(msg.reactions || {}) };
    const list = new Set(reactions[emoji] || []);
    if (list.has(me.id)) {
      list.delete(me.id);
    } else {
      list.add(me.id);
    }
    reactions[emoji] = [...list];

    const [updated] = await db
      .update(messages)
      .set({ reactions })
      .where(eq(messages.id, msgId))
      .returning();

    res.json({ reactions: updated.reactions });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to react to message' });
  }
});

apiRouter.patch('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const msgId = parsePositiveInt(req.params.id);
    if (!msgId) return res.status(400).json({ error: 'Invalid message ID' });

    const [msg] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!msg || msg.isDeleted) return res.status(404).json({ error: 'Message not found' });
    if (msg.senderId !== me.id) {
      return res.status(403).json({ error: 'Only the sender can edit this message' });
    }

    const { plaintext = '', ciphertext = '', iv = '', senderPublicKeyJwk = null } = req.body;
    let updates: Partial<typeof messages.$inferInsert>;

    if (msg.isEncrypted) {
      if (typeof ciphertext !== 'string' || !ciphertext || typeof iv !== 'string' || !iv) {
        return res.status(400).json({
          error: 'Encrypted Secret Chat messages must provide updated ciphertext and IV',
        });
      }
      updates = {
        ciphertext,
        iv,
        plaintext: '',
        ...(senderPublicKeyJwk ? { senderPublicKeyJwk } : {}),
        editedAt: new Date(),
      };
    } else {
      if (typeof plaintext !== 'string' || !plaintext.trim()) {
        return res.status(400).json({ error: 'Updated message text is required' });
      }
      updates = {
        plaintext: plaintext.trim().slice(0, 4000),
        editedAt: new Date(),
      };
    }

    const [updated] = await db
      .update(messages)
      .set(updates)
      .where(eq(messages.id, msgId))
      .returning();

    const members = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, msg.conversationId));

    const payload = { ...updated, sender: publicUserProjection(me) };
    realtimeHub.sendToUsers(
      members.map((m) => m.userId),
      {
        type: 'message:updated',
        conversationId: msg.conversationId,
        message: payload,
      }
    );

    res.json({ message: payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to edit message' });
  }
});

apiRouter.post('/messages/:id/forward', requireAuth, writeRateLimit, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const msgId = parsePositiveInt(req.params.id);
    const targetConvId = parsePositiveInt(req.body?.targetConversationId);
    if (!msgId || !targetConvId) {
      return res.status(400).json({ error: 'Valid message and target conversation ID required' });
    }

    const [msg] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!msg || msg.isDeleted) return res.status(404).json({ error: 'Message not found' });

    const [srcMember] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, msg.conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    const [dstMember] = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, targetConvId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);
    if (!srcMember || !dstMember) {
      return res.status(403).json({ error: 'Must be a participant in both conversations' });
    }

    const [targetConv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, targetConvId))
      .limit(1);
    if (!targetConv) return res.status(404).json({ error: 'Target conversation not found' });

    if (msg.isEncrypted || targetConv.type === 'secret') {
      const { ciphertext, iv, senderPublicKeyJwk } = req.body || {};
      if (!ciphertext || !iv) {
        return res.status(400).json({
          error:
            'Forwarding from or into an E2EE Secret Chat requires client-side encrypted payload.',
        });
      }
      const [created] = await db
        .insert(messages)
        .values({
          conversationId: targetConvId,
          senderId: me.id,
          isEncrypted: true,
          ciphertext: String(ciphertext),
          iv: String(iv),
          senderPublicKeyJwk: senderPublicKeyJwk || null,
          plaintext: '',
          messageType: 'text',
        })
        .returning();
      const payload = { ...created, sender: publicUserProjection(me) };
      const members = await db
        .select({ userId: conversationMembers.userId })
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, targetConvId));
      realtimeHub.sendToUsers(
        members.map((m) => m.userId),
        { type: 'message:new', conversationId: targetConvId, message: payload }
      );
      return res.status(201).json({ message: payload });
    }

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: targetConvId,
        senderId: me.id,
        plaintext: msg.plaintext ? `Forwarded:\n${msg.plaintext}` : '',
        messageType: msg.messageType,
        attachmentUrl: msg.attachmentUrl,
        attachmentName: msg.attachmentName,
      })
      .returning();

    const members = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, targetConvId));

    const payload = { ...created, sender: publicUserProjection(me) };
    realtimeHub.sendToUsers(
      members.map((m) => m.userId),
      { type: 'message:new', conversationId: targetConvId, message: payload }
    );

    res.status(201).json({ message: payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to forward message' });
  }
});

apiRouter.delete('/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const msgId = parsePositiveInt(req.params.id);
    if (!msgId) return res.status(400).json({ error: 'Invalid message ID' });

    const [msg] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    if (msg.senderId !== me.id) {
      return res.status(403).json({ error: 'Only sender can delete message' });
    }

    await db
      .update(messages)
      .set({ isDeleted: true, plaintext: '', ciphertext: '' })
      .where(eq(messages.id, msgId));

    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete message' });
  }
});

// ==================== NOTIFICATIONS & REPORTS ====================

apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const rows = await db
      .select({ notif: notifications, actor: users })
      .from(notifications)
      .leftJoin(users, eq(notifications.actorId, users.id))
      .where(eq(notifications.recipientId, me.id))
      .orderBy(desc(notifications.createdAt))
      .limit(40);

    res.json({
      notifications: rows.map((r) => ({
        ...r.notif,
        actor: r.actor ? publicUserProjection(r.actor) : null,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load notifications' });
  }
});

apiRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.recipientId, me.id));
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to mark read' });
  }
});

apiRouter.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const notifId = parsePositiveInt(req.params.id);
    if (!notifId) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.recipientId, me.id)));
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to mark notification read' });
  }
});

apiRouter.delete('/notifications/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const notifId = parsePositiveInt(req.params.id);
    if (!notifId) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    await db
      .delete(notifications)
      .where(and(eq(notifications.id, notifId), eq(notifications.recipientId, me.id)));
    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete notification' });
  }
});

apiRouter.delete('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    await db
      .delete(notifications)
      .where(eq(notifications.recipientId, me.id));
    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to clear notifications' });
  }
});

apiRouter.post('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.dbUser!;
    const { targetType, targetId, reason } = req.body;
    const validType = ['post', 'user', 'comment', 'community'].includes(targetType)
      ? targetType
      : null;
    const idNum = parsePositiveInt(targetId);

    if (!validType || !idNum || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ error: 'Valid target and reason are required' });
    }

    const [created] = await db
      .insert(reports)
      .values({
        reporterId: me.id,
        targetType: validType,
        targetId: idNum,
        reason: reason.trim().slice(0, 500),
      })
      .returning();

    res.status(201).json({ report: created });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to submit report' });
  }
});

// ==================== ADMINISTRATION DASHBOARD ====================

apiRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const [
      userCountRow,
      postCountRow,
      msgCountRow,
      commCountRow,
      pendingReportRow,
      allUsers,
      recentReports,
      recentLogs,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(posts),
      db.select({ count: sql<number>`count(*)::int` }).from(messages),
      db.select({ count: sql<number>`count(*)::int` }).from(communities),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(reports)
        .where(eq(reports.status, 'pending')),
      db.select().from(users).orderBy(desc(users.createdAt)).limit(50),
      db
        .select({ report: reports, reporter: users })
        .from(reports)
        .innerJoin(users, eq(reports.reporterId, users.id))
        .orderBy(desc(reports.createdAt))
        .limit(40),
      db
        .select({ log: auditLogs, actor: users })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    res.json({
      metrics: {
        users: userCountRow[0]?.count ?? 0,
        posts: postCountRow[0]?.count ?? 0,
        messages: msgCountRow[0]?.count ?? 0,
        communities: commCountRow[0]?.count ?? 0,
        pendingReports: pendingReportRow[0]?.count ?? 0,
      },
      users: allUsers.map((u) => ({
        ...publicUserProjection(u),
        email: u.email,
        isSuspended: u.isSuspended,
      })),
      reports: recentReports.map((r) => ({
        ...r.report,
        reporter: publicUserProjection(r.reporter),
      })),
      auditLogs: recentLogs.map((l) => ({
        ...l.log,
        actor: l.actor ? publicUserProjection(l.actor) : null,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load admin overview' });
  }
});

apiRouter.patch('/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const targetId = parsePositiveInt(req.params.id);
    if (!targetId) return res.status(400).json({ error: 'Invalid user ID' });

    const { isVerified, isSuspended, role } = req.body;
    const updates: Partial<typeof users.$inferInsert> = {};
    if (typeof isVerified === 'boolean') updates.isVerified = isVerified;
    if (typeof isSuspended === 'boolean' && targetId !== admin.id) {
      updates.isSuspended = isSuspended;
    }
    if (['user', 'moderator', 'admin'].includes(role) && admin.role === 'admin') {
      updates.role = role;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, targetId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'User not found' });

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:user_updated',
      targetType: 'user',
      targetId,
      details: `Updated @${updated.username}: ${JSON.stringify(updates)}`,
    });

    res.json({
      user: {
        ...publicUserProjection(updated),
        email: updated.email,
        isSuspended: updated.isSuspended,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update user' });
  }
});

apiRouter.patch('/admin/reports/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const reportId = parsePositiveInt(req.params.id);
    if (!reportId) return res.status(400).json({ error: 'Invalid report ID' });

    const { status, removeContent } = req.body;
    if (!['reviewed', 'resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const [updated] = await db
      .update(reports)
      .set({ status, reviewedById: admin.id })
      .where(eq(reports.id, reportId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Report not found' });

    if (removeContent && updated.targetType === 'post') {
      await db.delete(posts).where(eq(posts.id, updated.targetId));
    }

    await createAuditLog({
      actorId: admin.id,
      action: `admin:report_${status}`,
      targetType: updated.targetType,
      targetId: updated.targetId,
      details: removeContent ? 'Removed target content during resolution' : updated.reason,
    });

    res.json({ report: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to resolve report' });
  }
});

// ==================== CENTRAL CONTENT CURATION SYSTEM (X, Instagram, HATK) ====================

apiRouter.get('/curated-feed', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const tab = String(req.query.tab || 'all');
    const category = String(req.query.category || '');
    const q = String(req.query.q || '').trim();

    const conditions: any[] = [eq(curatedItems.isHidden, false)];

    if (tab === 'hatk' || tab === 'instagram' || tab === 'x') {
      conditions.push(eq(curatedItems.source, tab));
    } else if (['news', 'tech', 'sports', 'entertainment'].includes(tab)) {
      conditions.push(eq(curatedItems.category, tab));
    }

    if (category && category !== 'all') {
      conditions.push(eq(curatedItems.category, category));
    }

    if (q) {
      const searchCond = or(
        ilike(curatedItems.title, `%${q}%`),
        ilike(curatedItems.content, `%${q}%`),
        ilike(curatedItems.authorName, `%${q}%`)
      );
      if (searchCond) conditions.push(searchCond);
    }

    const items = await db
      .select()
      .from(curatedItems)
      .where(and(...conditions))
      .orderBy(desc(curatedItems.isPinned), desc(curatedItems.createdAt))
      .limit(60);

    res.json({ items });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch curated feed' });
  }
});

apiRouter.get('/admin/curation', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const hasXToken = Boolean(process.env.X_API_BEARER_TOKEN);
    const hasIgToken = Boolean(process.env.FB_ACCESS_TOKEN || process.env.IG_OEMBED_ACCESS_TOKEN);

    const [config] = await db.select().from(curationConfig).limit(1);
    const items = await db.select().from(curatedItems).orderBy(desc(curatedItems.createdAt)).limit(100);

    const stats = {
      hasXToken,
      hasIgToken,
      livePostsX: items.filter((i) => i.source === 'x' && i.isLiveFetched).length,
      livePostsInstagram: items.filter((i) => i.source === 'instagram' && i.isLiveFetched).length,
      editorialPosts: items.filter((i) => i.isEditorial).length,
      totalCurated: items.length,
      lastFetchedAt: config?.lastFetchedAt || new Date(),
      status: config?.fetchStatus || (hasXToken ? 'X API Connected' : 'X Token Missing'),
    };

    res.json({
      config: config || { xKeywords: [], xHashtags: [], fetchStatus: stats.status },
      stats,
      items,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load curation data' });
  }
});

apiRouter.post('/admin/curation/instagram', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const { url, category = 'entertainment' } = req.body;
    if (typeof url !== 'string' || !url.trim().includes('instagram.com')) {
      return res.status(400).json({ error: 'Valid public Instagram post URL is required.' });
    }

    const cleanUrl = url.trim();
    let title = 'منشور Instagram';
    let authorName = 'Instagram Creator';
    let authorHandle = '@instagram_creator';
    let mediaUrl = '/src/assets/images/post_architecture_dubai_1796351200093.jpg';
    let isLiveFromOembed = false;
    let oembedNotice = '';

    // Check official Instagram oEmbed API token
    const igToken = process.env.FB_ACCESS_TOKEN || process.env.IG_OEMBED_ACCESS_TOKEN;
    if (igToken) {
      try {
        const oembedRes = await fetch(
          `https://graph.facebook.com/v17.0/instagram_oembed?url=${encodeURIComponent(cleanUrl)}&access_token=${igToken}`
        );
        if (oembedRes.ok) {
          const data: any = await oembedRes.json();
          if (data?.title) title = data.title;
          if (data?.author_name) authorName = data.author_name;
          if (data?.author_url) authorHandle = `@${data.author_url.split('/').filter(Boolean).pop()}`;
          if (data?.thumbnail_url) mediaUrl = data.thumbnail_url;
          isLiveFromOembed = true;
        } else {
          const errData: any = await oembedRes.json().catch(() => ({}));
          oembedNotice = `Meta oEmbed API error: ${errData?.error?.message || 'Access denied'}`;
        }
      } catch (err: any) {
        oembedNotice = `Meta oEmbed Network error: ${err?.message || 'Failed to reach Meta servers'}`;
      }
    } else {
      oembedNotice = 'FB_ACCESS_TOKEN / IG_OEMBED_ACCESS_TOKEN غير مهيأ في الخادم (يتطلب Meta Graph Token). تم حفظ المنشور كـ «محتوى تحريري».';
    }

    const [created] = await db
      .insert(curatedItems)
      .values({
        source: 'instagram',
        category: ['news', 'tech', 'sports', 'entertainment', 'general'].includes(category) ? category : 'entertainment',
        title,
        content: `Instagram Post: ${cleanUrl}`,
        mediaUrl,
        authorName,
        authorHandle,
        authorAvatar: '/pwa-192x192.png',
        sourceUrl: cleanUrl,
        isEditorial: !isLiveFromOembed,
        isLiveFetched: isLiveFromOembed,
        isPinned: false,
        isHidden: false,
      })
      .returning();

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:curation_instagram_added',
      targetType: 'curated_item',
      targetId: created.id,
      details: `Added Instagram URL: ${cleanUrl}. Live: ${isLiveFromOembed}. Note: ${oembedNotice}`,
    });

    res.status(201).json({ item: created, isLive: isLiveFromOembed, notice: oembedNotice });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to add Instagram curation' });
  }
});

apiRouter.post('/admin/curation/x-config', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const { xKeywords, xHashtags } = req.body;

    const keywords = Array.isArray(xKeywords) ? xKeywords.map(String).filter(Boolean).slice(0, 10) : [];
    const hashtags = Array.isArray(xHashtags) ? xHashtags.map(String).filter(Boolean).slice(0, 10) : [];

    let fetchedCount = 0;
    let fetchStatus = '';
    const xBearer = process.env.X_API_BEARER_TOKEN;

    if (!xBearer) {
      fetchStatus = 'غير متصل: X_API_BEARER_TOKEN غير موجود في بيئة الخادم. لم يتم جلب منشورات حية، وتم حفظ الكلمات المفتاحية فقط.';
    } else if (keywords.length > 0) {
      try {
        const query = keywords.join(' OR ');
        const xRes = await fetch(
          `https://api.twitter.com/2/tweets/search/recent?query=${encodeURIComponent(query)}&max_results=10&tweet.fields=created_at,author_id,public_metrics`,
          {
            headers: { Authorization: `Bearer ${xBearer}` },
          }
        );
        if (xRes.ok) {
          const xData: any = await xRes.json();
          if (Array.isArray(xData?.data)) {
            for (const t of xData.data) {
              await db
                .insert(curatedItems)
                .values({
                  source: 'x',
                  category: 'tech',
                  title: t.text.slice(0, 60),
                  content: t.text,
                  mediaUrl: '',
                  authorName: 'X Verified User',
                  authorHandle: '@x_user',
                  authorAvatar: '/pwa-192x192.png',
                  sourceUrl: `https://twitter.com/user/status/${t.id}`,
                  externalId: t.id,
                  isEditorial: false,
                  isLiveFetched: true,
                })
                .onConflictDoNothing();
              fetchedCount += 1;
            }
            fetchStatus = `تم جلب ${fetchedCount} تغريدة حية بنجاح عبر X API v2`;
          } else {
            fetchStatus = 'X API v2: لا توجد نتائج مطابقة لبحث الكلمات المفتاحية.';
          }
        } else {
          const errBody: any = await xRes.json().catch(() => ({}));
          fetchStatus = `فشل اتصال X API (كود ${xRes.status}): ${errBody?.detail || errBody?.title || 'Unauthorized'}`;
        }
      } catch (err: any) {
        fetchStatus = `خطأ في اتصال شبكة X API: ${err?.message || 'Network error'}`;
      }
    } else {
      fetchStatus = 'لم تحدد كلمات بحث لجلب التغريدات.';
    }

    const [updatedConfig] = await db
      .insert(curationConfig)
      .values({
        id: 1,
        xKeywords,
        xHashtags,
        lastFetchedAt: new Date(),
        fetchStatus,
        livePostCountX: fetchedCount,
      })
      .onConflictDoUpdate({
        target: curationConfig.id,
        set: {
          xKeywords,
          xHashtags,
          lastFetchedAt: new Date(),
          fetchStatus,
          livePostCountX: fetchedCount,
        },
      })
      .returning();

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:curation_x_updated',
      targetType: 'curation_config',
      details: `Updated X curation keywords. Status: ${fetchStatus}`,
    });

    res.json({
      config: updatedConfig,
      fetchedCount,
      connected: Boolean(xBearer && fetchedCount > 0),
      status: fetchStatus,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update X curation config' });
  }
});

apiRouter.patch('/admin/curation/items/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const itemId = parsePositiveInt(req.params.id);
    if (!itemId) return res.status(400).json({ error: 'Invalid item ID' });

    const { isPinned, isHidden, title, content, category } = req.body;
    const updates: Partial<typeof curatedItems.$inferInsert> = {};
    if (typeof isPinned === 'boolean') updates.isPinned = isPinned;
    if (typeof isHidden === 'boolean') updates.isHidden = isHidden;
    if (typeof title === 'string') updates.title = title.trim().slice(0, 140);
    if (typeof content === 'string') updates.content = content.trim().slice(0, 2000);
    if (['news', 'tech', 'sports', 'entertainment', 'general'].includes(category)) {
      updates.category = category;
    }

    const [updated] = await db
      .update(curatedItems)
      .set(updates)
      .where(eq(curatedItems.id, itemId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Curated item not found' });

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:curation_item_updated',
      targetType: 'curated_item',
      targetId: itemId,
      details: `Updated curated item ${itemId}: ${JSON.stringify(updates)}`,
    });

    res.json({ item: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update curated item' });
  }
});

apiRouter.delete('/admin/curation/items/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const itemId = parsePositiveInt(req.params.id);
    if (!itemId) return res.status(400).json({ error: 'Invalid item ID' });

    await db.delete(curatedItems).where(eq(curatedItems.id, itemId));

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:curation_item_deleted',
      targetType: 'curated_item',
      targetId: itemId,
      details: `Deleted curated item ${itemId}`,
    });

    res.json({ deleted: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete curated item' });
  }
});

// ==================== ANDROID APK RELEASE MANAGEMENT ====================

const DOWNLOADS_DIR = path.resolve(process.cwd(), 'public', 'downloads');
const APK_FILE_PATH = path.join(DOWNLOADS_DIR, 'HATK.apk');
const APK_META_PATH = path.resolve(process.cwd(), 'data', 'app_release.json');

interface ApkReleaseMeta {
  version: string;
  notes: string;
  externalUrl: string;
  updatedAt: string;
  updatedBy: string;
}

function readApkMeta(): ApkReleaseMeta {
  try {
    if (fs.existsSync(APK_META_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(APK_META_PATH, 'utf8'));
      return {
        version: typeof parsed.version === 'string' && parsed.version ? parsed.version : '1.0.0',
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
        externalUrl: typeof parsed.externalUrl === 'string' ? parsed.externalUrl : '',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : '',
      };
    }
  } catch {
    // ignore corrupted metadata
  }
  return { version: '1.0.0', notes: '', externalUrl: '', updatedAt: '', updatedBy: '' };
}

function writeApkMeta(meta: ApkReleaseMeta) {
  const dir = path.dirname(APK_META_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${APK_META_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
  fs.renameSync(tmp, APK_META_PATH);
}

function buildApkInfoPayload() {
  const meta = readApkMeta();
  if (fs.existsSync(APK_FILE_PATH)) {
    const stat = fs.statSync(APK_FILE_PATH);
    return {
      available: true,
      source: 'local' as const,
      downloadUrl: '/downloads/HATK.apk',
      fileName: 'HATK.apk',
      sizeBytes: stat.size,
      version: meta.version || '1.0.0',
      notes: meta.notes || '',
      updatedAt: meta.updatedAt || stat.mtime.toISOString(),
    };
  }
  if (meta.externalUrl) {
    return {
      available: true,
      source: 'external' as const,
      downloadUrl: meta.externalUrl,
      fileName: 'HATK.apk',
      sizeBytes: null,
      version: meta.version || '1.0.0',
      notes: meta.notes || '',
      updatedAt: meta.updatedAt || '',
    };
  }
  return {
    available: false,
    source: null,
    downloadUrl: '',
    fileName: 'HATK.apk',
    sizeBytes: null,
    version: meta.version || '1.0.0',
    notes: meta.notes || '',
    updatedAt: meta.updatedAt || '',
  };
}

apiRouter.get('/app/apk-info', (_req, res) => {
  res.json(buildApkInfoPayload());
});

apiRouter.post(
  '/admin/apk-upload',
  requireAuth,
  requireAdmin,
  express.raw({
    type: ['application/vnd.android.package-archive', 'application/octet-stream'],
    limit: '80mb',
  }),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 1024) {
        return res.status(400).json({ error: 'يرجى اختيار ملف APK صالح.' });
      }
      // Standard APK files are ZIP archives beginning with magic bytes PK (0x50 0x4B)
      if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
        return res.status(400).json({ error: 'الملف المرفوع ليس حزمة APK صالحة.' });
      }

      if (!fs.existsSync(DOWNLOADS_DIR)) {
        fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
      }
      const tmpApk = `${APK_FILE_PATH}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpApk, buf);
      fs.renameSync(tmpApk, APK_FILE_PATH);

      const rawVersion = String(req.headers['x-apk-version'] || '1.0.0').trim().slice(0, 32);
      let decodedNotes = '';
      try {
        decodedNotes = decodeURIComponent(String(req.headers['x-apk-notes'] || '')).trim().slice(0, 500);
      } catch {
        decodedNotes = '';
      }

      writeApkMeta({
        version: rawVersion || '1.0.0',
        notes: decodedNotes,
        externalUrl: '',
        updatedAt: new Date().toISOString(),
        updatedBy: admin.username,
      });

      await createAuditLog({
        actorId: admin.id,
        action: 'admin:apk_uploaded',
        targetType: 'app_release',
        details: `Uploaded HATK.apk (${(buf.length / (1024 * 1024)).toFixed(2)} MB, v${rawVersion || '1.0.0'})`,
      });

      res.json(buildApkInfoPayload());
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'فشل رفع ملف APK' });
    }
  }
);

apiRouter.post('/admin/apk-link', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    const rawUrl = String(req.body?.downloadUrl || '').trim();
    const version = String(req.body?.version || '1.0.0').trim().slice(0, 32) || '1.0.0';
    const notes = String(req.body?.notes || '').trim().slice(0, 500);

    const safeUrl = sanitizeSafeUrl(rawUrl);
    if (!safeUrl || !/^https?:\/\//i.test(safeUrl)) {
      return res.status(400).json({ error: 'يرجى إدخال رابط تحميل مباشر صحيح يبدأ بـ https://' });
    }

    writeApkMeta({
      version,
      notes,
      externalUrl: safeUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.username,
    });

    await createAuditLog({
      actorId: admin.id,
      action: 'admin:apk_link_updated',
      targetType: 'app_release',
      details: `Updated external APK download URL (v${version})`,
    });

    res.json(buildApkInfoPayload());
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'فشل حفظ رابط الـ APK' });
  }
});

apiRouter.delete('/admin/apk', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const admin = req.dbUser!;
    if (fs.existsSync(APK_FILE_PATH)) {
      fs.unlinkSync(APK_FILE_PATH);
    }
    writeApkMeta({
      version: '1.0.0',
      notes: '',
      externalUrl: '',
      updatedAt: new Date().toISOString(),
      updatedBy: admin.username,
    });
    await createAuditLog({
      actorId: admin.id,
      action: 'admin:apk_removed',
      targetType: 'app_release',
      details: 'Removed HATK APK download release',
    });
    res.json(buildApkInfoPayload());
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'فشل إزالة ملف APK' });
  }
});

apiRouter.use((_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

apiRouter.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
});

