import { and, desc, eq, gt, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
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
  curatedItems,
  curationConfig,
  follows,
  messages,
  notifications,
  pollVotes,
  postReactions,
  postViews,
  posts,
  reports,
  spaceMessages,
  spaces,
  stories,
  storyViews,
  userPreferences,
  users,
} from './schema.ts';

export function publicUserProjection(u: any) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio || '',
    websiteUrl: u.websiteUrl || '',
    avatarUrl: u.avatarUrl || '',
    coverUrl: u.coverUrl || '',
    voiceIntroData: u.voiceIntroData || '',
    voiceIntroDuration: u.voiceIntroDuration || 0,
    isPrivate: Boolean(u.isPrivate),
    isVerified: Boolean(u.isVerified),
    isDeactivated: Boolean(u.isDeactivated),
    role: u.role || 'user',
    publicKeyJwk: u.publicKeyJwk ?? null,
    identityFingerprint: u.identityFingerprint || '',
    lastSeenAt: u.lastSeenAt,
    createdAt: u.createdAt,
  };
}

export async function getUserStats(userId: number) {
  try {
    const [followerCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(follows)
      .where(eq(follows.followingId, userId));

    const [followingCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(follows)
      .where(eq(follows.followerId, userId));

    const [postCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(posts)
      .where(eq(posts.authorId, userId));

    return {
      followersCount: followerCountRow?.count ?? 0,
      followingCount: followingCountRow?.count ?? 0,
      postsCount: postCountRow?.count ?? 0,
    };
  } catch (error) {
    console.error('getUserStats failed:', error);
    throw new Error('Failed to load profile metrics', { cause: error });
  }
}

export async function getFeedPosts(options: {
  viewerId?: number;
  mode: 'foryou' | 'following' | 'latest';
  hashtag?: string;
  query?: string;
  communityId?: number;
  limit?: number;
  offset?: number;
}) {
  try {
    const now = new Date();
    let blockedIds: number[] = [];
    let followingIds: number[] = [];
    let notInterestedIds: number[] = [];

    if (options.viewerId) {
      const blockRows = await db
        .select()
        .from(blocks)
        .where(
          or(
            eq(blocks.blockerId, options.viewerId),
            eq(blocks.blockedId, options.viewerId)
          )
        );
      blockedIds = blockRows.map((b) =>
        b.blockerId === options.viewerId ? b.blockedId : b.blockerId
      );

      const followRows = await db
        .select({ followingId: follows.followingId })
        .from(follows)
        .where(eq(follows.followerId, options.viewerId));
      followingIds = followRows.map((f) => f.followingId);

      const prefRows = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, options.viewerId))
        .limit(1);
      if (prefRows.length > 0) {
        notInterestedIds = prefRows[0].notInterestedPostIds || [];
      }
    }

    const rawPosts = await db
      .select()
      .from(posts)
      .where(
        and(
          or(isNull(posts.expiresAt), gt(posts.expiresAt, now)),
          or(
            isNull(posts.scheduledFor),
            lte(posts.scheduledFor, now),
            options.viewerId ? eq(posts.authorId, options.viewerId) : isNull(posts.scheduledFor)
          ),
          options.query ? ilike(posts.content, `%${options.query}%`) : undefined,
          options.communityId ? eq(posts.communityId, options.communityId) : undefined
        )
      )
      .orderBy(desc(posts.createdAt))
      .limit(150);

    const filtered = rawPosts.filter((p) => {
      if (blockedIds.includes(p.authorId)) return false;
      if (notInterestedIds.includes(p.id)) return false;
      if (options.hashtag) {
        const tag = options.hashtag.toLowerCase().replace(/^#/, '');
        if (!(p.hashtags || []).some((h: string) => h.toLowerCase() === tag)) return false;
      }
      if (options.mode === 'following' && options.viewerId) {
        if (p.authorId !== options.viewerId && !followingIds.includes(p.authorId)) {
          return false;
        }
      }
      return true;
    });

    if (filtered.length === 0) return [];

    const authorIds = [...new Set(filtered.map((p) => p.authorId))];
    const postIds = filtered.map((p) => p.id);

    const [authorRows, reactionRows, commentRows, voteRows, bookmarkRows] =
      await Promise.all([
        db.select().from(users).where(inArray(users.id, authorIds)),
        db
          .select()
          .from(postReactions)
          .where(inArray(postReactions.postId, postIds)),
        db
          .select()
          .from(comments)
          .where(inArray(comments.postId, postIds))
          .orderBy(desc(comments.createdAt)),
        db.select().from(pollVotes).where(inArray(pollVotes.postId, postIds)),
        options.viewerId
          ? db
              .select()
              .from(bookmarks)
              .where(
                and(
                  eq(bookmarks.userId, options.viewerId),
                  inArray(bookmarks.postId, postIds)
                )
              )
          : Promise.resolve([]),
      ]);

    const authorMap = new Map(authorRows.map((u) => [u.id, u]));
    const commentAuthorIds = [...new Set(commentRows.map((c) => c.authorId))];
    const missingCommentAuthors = commentAuthorIds.filter((id) => !authorMap.has(id));
    if (missingCommentAuthors.length > 0) {
      const extraAuthors = await db
        .select()
        .from(users)
        .where(inArray(users.id, missingCommentAuthors));
      extraAuthors.forEach((u) => authorMap.set(u.id, u));
    }

    const enriched = filtered
      .filter((p) => {
        const author = authorMap.get(p.authorId);
        if (!author || author.isSuspended) return false;
        if (author.isPrivate && options.viewerId !== author.id && !followingIds.includes(author.id)) {
          return false;
        }
        return true;
      })
      .map((p) => {
        const author = authorMap.get(p.authorId)!;
        const pReactions = reactionRows.filter((r) => r.postId === p.id);
        const pComments = commentRows
          .filter((c) => c.postId === p.id)
          .map((c) => ({
            ...c,
            author: authorMap.get(c.authorId)
              ? publicUserProjection(authorMap.get(c.authorId)!)
              : null,
          }));
        const pVotes = voteRows.filter((v) => v.postId === p.id);
        const userReaction = options.viewerId
          ? pReactions.find((r) => r.userId === options.viewerId)?.reaction || null
          : null;
        const userVote = options.viewerId
          ? pVotes.find((v) => v.userId === options.viewerId)?.optionIndex ?? null
          : null;
        const userBookmark = bookmarkRows.find((b) => b.postId === p.id) || null;

        const pollTallies = (p.pollOptions || []).map(
          (_opt: any, idx: number) => pVotes.filter((v) => v.optionIndex === idx).length
        );

        const ageHours = Math.max(
          0.5,
          (now.getTime() - new Date(p.createdAt).getTime()) / (1000 * 60 * 60)
        );
        const followBoost = followingIds.includes(p.authorId) ? 12 : 0;
        const engagementScore = pReactions.length * 3 + pComments.length * 4 + pVotes.length * 2;
        const score = (engagementScore + followBoost + 6) / Math.pow(ageHours + 2, 0.85);

        return {
          ...p,
          author: publicUserProjection(author),
          isFollowingAuthor: followingIds.includes(author.id),
          reactionCount: pReactions.length,
          reactionBreakdown: {
            like: pReactions.filter((r) => r.reaction === 'like').length,
            spark: pReactions.filter((r) => r.reaction === 'spark').length,
            insight: pReactions.filter((r) => r.reaction === 'insight').length,
          },
          userReaction,
          commentCount: pComments.length,
          commentsPreview: pComments.slice(0, 3),
          pollTallies,
          totalPollVotes: pVotes.length,
          userVote,
          isBookmarked: Boolean(userBookmark),
          bookmarkCollection: userBookmark?.collectionName || null,
          _score: score,
        };
      });

    if (options.mode === 'foryou') {
      enriched.sort((a, b) => b._score - a._score);
    }

    const offset = Math.max(0, options.offset || 0);
    const limit = Math.min(100, Math.max(1, options.limit || 80));
    return enriched.slice(offset, offset + limit).map(({ _score, ...rest }) => rest);
  } catch (error) {
    console.error('getFeedPosts failed:', error);
    throw new Error('Failed to load social feed', { cause: error });
  }
}

export async function createAuditLog(entry: {
  actorId: number | null;
  action: string;
  targetType: string;
  targetId?: number | null;
  details?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      details: entry.details ?? '',
    });
  } catch (error) {
    console.error('createAuditLog failed:', error);
  }
}

export {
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
  curatedItems,
  curationConfig,
  follows,
  messages,
  notifications,
  pollVotes,
  postReactions,
  postViews,
  posts,
  reports,
  spaceMessages,
  spaces,
  stories,
  storyViews,
  userPreferences,
  users,
};
