import React, { useEffect, useState } from 'react';
import {
  Check,
  Flag,
  Globe,
  ImagePlus,
  Lock,
  Send,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { compressImageFile } from '../lib/mediaUtils';
import {
  HatCommunityDetail,
  HatPost,
  HatUser,
  Language,
} from '../types/hat';
import { MediaAvatar, ResilientMediaImage, VerifiedBadge } from './MediaAvatar';
import { PostCard } from './PostCard';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface CommunityDetailSheetProps {
  communityId: number | null;
  currentUser: HatUser | null;
  lang: Language;
  onClose: () => void;
  onChanged: () => void;
  onOpenProfile: (userId: number) => void;
  onQuotePost: (post: HatPost) => void;
  onRequireAuth: () => void;
}

export const CommunityDetailSheet: React.FC<CommunityDetailSheetProps> = ({
  communityId,
  currentUser,
  lang,
  onClose,
  onChanged,
  onOpenProfile,
  onQuotePost,
  onRequireAuth,
}) => {
  const isAr = lang === 'ar';
  const [detail, setDetail] = useState<HatCommunityDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [tab, setTab] = useState<'discussions' | 'members' | 'requests'>('discussions');

  // Discussion post composer
  const [postContent, setPostContent] = useState('');
  const [postMediaUrl, setPostMediaUrl] = useState('');
  const [posting, setPosting] = useState(false);

  // Invite user search
  const [inviteQuery, setInviteQuery] = useState('');
  const [userResults, setUserResults] = useState<HatUser[]>([]);
  const [inviteNotice, setInviteNotice] = useState('');

  // Report modal
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');

  const loadDetail = async () => {
    if (!communityId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<HatCommunityDetail>(`/api/communities/${communityId}`);
      setDetail(res);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          (isAr ? 'تعذر تحميل تفاصيل المجتمع.' : 'Failed to load community details.')
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (communityId) {
      setTab('discussions');
      setInviteQuery('');
      setInviteNotice('');
      loadDetail();
    } else {
      setDetail(null);
    }
  }, [communityId]);

  useEffect(() => {
    const q = inviteQuery.trim();
    if (!q || !communityId) {
      setUserResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      apiFetch<{ users: HatUser[] }>(`/api/users?q=${encodeURIComponent(q)}`)
        .then((res) => setUserResults(res.users || []))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(t);
  }, [inviteQuery, communityId]);

  if (!communityId) return null;

  const comm = detail?.community;
  const isAdminOrMod = Boolean(
    comm &&
      (comm.myRole === 'owner' ||
        comm.myRole === 'moderator' ||
        currentUser?.role === 'admin')
  );
  const isOwner = Boolean(comm && comm.myRole === 'owner');
  const myPendingInvite = detail?.joinRequests.find(
    (r) => r.userId === currentUser?.id && r.requestType === 'invite' && r.status === 'pending'
  );

  const handleJoinOrLeave = async () => {
    if (!currentUser) return onRequireAuth();
    if (!comm) return;
    try {
      await apiFetch(`/api/communities/${comm.id}/join`, { method: 'POST' });
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Action failed');
    }
  };

  const handleTogglePrivacy = async () => {
    if (!comm || !isAdminOrMod) return;
    try {
      await apiFetch(`/api/communities/${comm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPrivate: !comm.isPrivate }),
      });
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update privacy');
    }
  };

  const handleAttachPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const compressed = await compressImageFile(file, 1400, 0.82);
    setPostMediaUrl(compressed);
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!comm || !postContent.trim()) return;
    setPosting(true);
    setErrorMsg('');
    try {
      await apiFetch(`/api/communities/${comm.id}/posts`, {
        method: 'POST',
        body: JSON.stringify({
          content: postContent.trim(),
          postType: postMediaUrl ? 'photo' : 'text',
          mediaUrls: postMediaUrl ? [postMediaUrl] : [],
        }),
      });
      setPostContent('');
      setPostMediaUrl('');
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to publish post');
    } finally {
      setPosting(false);
    }
  };

  const handleRespondRequest = async (reqId: number, action: 'approve' | 'reject') => {
    if (!comm) return;
    try {
      await apiFetch(`/api/communities/${comm.id}/requests/${reqId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to respond to request');
    }
  };

  const handleInviteUser = async (userId: number) => {
    if (!comm) return;
    setInviteNotice('');
    try {
      await apiFetch(`/api/communities/${comm.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setInviteNotice(isAr ? 'تم إرسال الدعوة' : 'Invitation sent');
      setInviteQuery('');
      setUserResults([]);
      await loadDetail();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to invite user');
    }
  };

  const handleUpdateMember = async (
    userId: number,
    payload: { role?: 'moderator' | 'member'; action?: 'remove' }
  ) => {
    if (!comm) return;
    try {
      await apiFetch(`/api/communities/${comm.id}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update member');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!comm || !reportReason.trim()) return;
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'community',
        targetId: comm.id,
        reason: reportReason.trim(),
      }),
    });
    setReportOpen(false);
    setReportReason('');
  };

  return (
    <BottomSheetDialog
      open={Boolean(communityId)}
      onClose={onClose}
      title={comm?.name || (isAr ? 'المجتمع' : 'Community')}
      maxWidthClass="sm:max-w-2xl"
    >
      <div className="p-4 sm:p-5 space-y-4">
        {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadDetail} />}

        {loading && !detail ? (
          <LoadingSkeleton rows={2} />
        ) : !comm ? null : (
          <>
            {/* Header Summary */}
            <SurfaceCard className="overflow-hidden">
              {comm.coverUrl && (
                <ResilientMediaImage
                  src={comm.coverUrl}
                  alt={comm.name}
                  className="w-full h-36 object-cover"
                />
              )}
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 text-[#725CFF] font-semibold">
                        {comm.isPrivate ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        {comm.isPrivate
                          ? isAr
                            ? 'مجتمع خاص'
                            : 'Private Community'
                          : isAr
                          ? 'مجتمع عام'
                          : 'Public Community'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{comm.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-mono">
                        {comm.memberCount} {isAr ? 'عضو' : 'members'}
                      </span>
                    </div>
                    <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
                      {comm.name}
                    </h2>
                    {comm.description && (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {comm.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isAdminOrMod && (
                      <ActionButton
                        size="sm"
                        variant="secondary"
                        onClick={handleTogglePrivacy}
                      >
                        {comm.isPrivate ? (
                          <>
                            <Globe className="w-3.5 h-3.5" />
                            {isAr ? 'تحويل لعام' : 'Make Public'}
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            {isAr ? 'تحويل لخاص' : 'Make Private'}
                          </>
                        )}
                      </ActionButton>
                    )}

                    {myPendingInvite ? (
                      <div className="flex items-center gap-1.5">
                        <ActionButton
                          size="sm"
                          variant="turquoise"
                          onClick={() => handleRespondRequest(myPendingInvite.id, 'approve')}
                        >
                          <Check className="w-4 h-4" />
                          {isAr ? 'قبول الدعوة' : 'Accept Invite'}
                        </ActionButton>
                        <ActionButton
                          size="sm"
                          variant="danger"
                          onClick={() => handleRespondRequest(myPendingInvite.id, 'reject')}
                        >
                          {isAr ? 'رفض' : 'Decline'}
                        </ActionButton>
                      </div>
                    ) : !isOwner ? (
                      <ActionButton
                        size="sm"
                        variant={comm.isMember ? 'secondary' : 'primary'}
                        onClick={handleJoinOrLeave}
                      >
                        {comm.isMember
                          ? isAr
                            ? 'مغادرة المجتمع'
                            : 'Joined · Leave'
                          : comm.pendingRequestStatus === 'request'
                          ? isAr
                            ? 'بانتظار الموافقة (إلغاء)'
                            : 'Requested · Cancel'
                          : comm.isPrivate
                          ? isAr
                            ? 'طلب الانضمام'
                            : 'Request to Join'
                          : isAr
                          ? 'انضمام'
                          : 'Join'}
                      </ActionButton>
                    ) : null}

                    {!isOwner && currentUser && (
                      <button
                        type="button"
                        onClick={() => setReportOpen(true)}
                        aria-label={isAr ? 'إبلاغ عن المجتمع' : 'Report community'}
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-[#F4F5FA] dark:bg-[#111426] text-slate-500 hover:text-rose-500 flex items-center justify-center transition-colors"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </SurfaceCard>

            <SegmentedTabs
              value={tab}
              onChange={(id) => setTab(id as any)}
              fullWidth
              items={[
                { id: 'discussions', label: isAr ? 'النقاشات' : 'Discussions' },
                {
                  id: 'members',
                  label: isAr ? 'الأعضاء' : 'Members',
                  count: detail.members.length,
                },
                ...(isAdminOrMod || myPendingInvite
                  ? [
                      {
                        id: 'requests',
                        label: isAr ? 'الطلبات والدعوات' : 'Requests & Invites',
                        count: detail.joinRequests.length,
                      },
                    ]
                  : []),
              ]}
            />

            {/* DISCUSSIONS TAB */}
            {tab === 'discussions' && (
              <div className="space-y-4">
                {comm.isPrivate && !comm.isMember ? (
                  <EmptyState
                    icon={Lock}
                    title={isAr ? 'مجتمع خاص للأعضاء فقط' : 'Private Community'}
                    description={
                      isAr
                        ? 'اطلب الانضمام أو اقبل دعوتك للاطلاع على نقاشات الأعضاء.'
                        : 'Request to join or accept an invitation to view and participate in community discussions.'
                    }
                  />
                ) : (
                  <>
                    {comm.isMember && (
                      <form onSubmit={handleCreatePost} className="space-y-2.5">
                        <div className="flex items-start gap-2">
                          <textarea
                            rows={2}
                            value={postContent}
                            onChange={(e) => setPostContent(e.target.value)}
                            placeholder={
                              isAr
                                ? `شارك فكرة أو نقاشاً داخل ${comm.name}...`
                                : `Share a discussion with ${comm.name}...`
                            }
                            className="flex-1 bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-[#725CFF] resize-none"
                          />
                        </div>
                        {postMediaUrl && (
                          <div className="relative inline-block">
                            <img
                              src={postMediaUrl}
                              alt="Attachment preview"
                              className="h-28 rounded-xl object-cover border border-white/10"
                            />
                            <button
                              type="button"
                              onClick={() => setPostMediaUrl('')}
                              className="absolute top-1 end-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <label className="min-h-[38px] px-3 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#725CFF] inline-flex items-center gap-1.5 cursor-pointer">
                            <ImagePlus className="w-4 h-4 text-[#725CFF]" />
                            {isAr ? 'إرفاق صورة' : 'Add Photo'}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleAttachPhoto}
                              className="hidden"
                            />
                          </label>
                          <ActionButton
                            type="submit"
                            size="sm"
                            disabled={posting || !postContent.trim()}
                          >
                            <Send className="w-3.5 h-3.5" />
                            {posting ? (isAr ? 'نشر...' : 'Posting...') : isAr ? 'نشر' : 'Post'}
                          </ActionButton>
                        </div>
                      </form>
                    )}

                    {detail.posts.length === 0 ? (
                      <EmptyState
                        icon={Users}
                        title={isAr ? 'لا توجد نقاشات بعد' : 'No discussions in this community yet'}
                        description={
                          comm.isMember
                            ? isAr
                              ? 'كن أول من يفتح موضوعاً في هذا المجتمع.'
                              : 'Start the first discussion thread for members.'
                            : isAr
                            ? 'انضم للمجتمع لتشارك في النقاشات.'
                            : 'Join this community to publish discussions.'
                        }
                      />
                    ) : (
                      <div className="space-y-3">
                        {detail.posts.map((p) => (
                          <PostCard
                            key={p.id}
                            post={p}
                            currentUser={currentUser}
                            lang={lang}
                            onRefresh={loadDetail}
                            onOpenProfile={(uid) => {
                              onClose();
                              onOpenProfile(uid);
                            }}
                            onSelectHashtag={() => {}}
                            onQuotePost={(qp) => {
                              onClose();
                              onQuotePost(qp);
                            }}
                            onRequireAuth={onRequireAuth}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* MEMBERS & ROLES TAB */}
            {tab === 'members' && (
              <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                {detail.members.map((m) => (
                  <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProfile(m.user.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-start"
                    >
                      <MediaAvatar src={m.user.avatarUrl} name={m.user.displayName} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold flex items-center gap-1.5 truncate">
                          <span className="truncate">{m.user.displayName}</span>
                          <VerifiedBadge verified={m.user.isVerified} />
                        </div>
                        <div className="text-xs text-slate-500">
                          @{m.user.username} · {m.role}
                        </div>
                      </div>
                    </button>

                    {isAdminOrMod && m.role !== 'owner' && m.userId !== currentUser?.id && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isOwner && (
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              handleUpdateMember(m.userId, {
                                role: m.role === 'moderator' ? 'member' : 'moderator',
                              })
                            }
                          >
                            <Shield className="w-3.5 h-3.5 text-[#725CFF]" />
                            {m.role === 'moderator'
                              ? isAr
                                ? 'إزالة الإشراف'
                                : 'Demote'
                              : isAr
                              ? 'ترقية لمشرف'
                              : 'Make Mod'}
                          </ActionButton>
                        )}
                        <ActionButton
                          size="sm"
                          variant="danger"
                          onClick={() => handleUpdateMember(m.userId, { action: 'remove' })}
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </ActionButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* REQUESTS & INVITES TAB */}
            {tab === 'requests' && (
              <div className="space-y-4">
                {isAdminOrMod && (
                  <div className="space-y-2.5 p-3.5 rounded-2xl bg-[#F4F5FA] dark:bg-[#111426]">
                    <div className="text-xs font-semibold flex items-center gap-1.5 text-[#111426] dark:text-[#F4F5FA]">
                      <UserPlus className="w-4 h-4 text-[#725CFF]" />
                      {isAr ? 'دعوة عضو للمجتمع' : 'Invite Member by Name or Username'}
                    </div>
                    <input
                      type="text"
                      value={inviteQuery}
                      onChange={(e) => setInviteQuery(e.target.value)}
                      placeholder={isAr ? 'ابحث باسم المستخدم...' : 'Search username to invite...'}
                      className="w-full min-h-[40px] bg-white dark:bg-[#181C32] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#725CFF]"
                    />
                    {inviteNotice && (
                      <p className="text-xs text-[#29D3C2] font-medium">{inviteNotice}</p>
                    )}
                    {userResults.length > 0 && (
                      <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                        {userResults
                          .filter((u) => !detail.members.some((m) => m.userId === u.id))
                          .slice(0, 5)
                          .map((u) => (
                            <div
                              key={u.id}
                              className="py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <MediaAvatar src={u.avatarUrl} name={u.displayName} size="xs" />
                                <span className="truncate font-medium">
                                  {u.displayName} (@{u.username})
                                </span>
                              </div>
                              <ActionButton
                                size="sm"
                                onClick={() => handleInviteUser(u.id)}
                              >
                                {isAr ? 'دعوة' : 'Invite'}
                              </ActionButton>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {detail.joinRequests.length === 0 ? (
                  <EmptyState
                    icon={UserCheck}
                    title={isAr ? 'لا توجد طلبات معلقة' : 'No pending requests or invites'}
                  />
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {detail.joinRequests.map((req) => (
                      <div key={req.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <MediaAvatar src={req.user.avatarUrl} name={req.user.displayName} size="sm" />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">
                              {req.user.displayName}
                            </div>
                            <div className="text-xs text-slate-500">
                              @{req.user.username} ·{' '}
                              {req.requestType === 'invite'
                                ? isAr
                                  ? 'دعوة مرسلة'
                                  : 'Invited'
                                : isAr
                                ? 'طلب انضمام'
                                : 'Join request'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <ActionButton
                            size="sm"
                            variant="turquoise"
                            onClick={() => handleRespondRequest(req.id, 'approve')}
                          >
                            {isAr ? 'قبول' : 'Approve'}
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="danger"
                            onClick={() => handleRespondRequest(req.id, 'reject')}
                          >
                            {isAr ? 'رفض' : 'Decline'}
                          </ActionButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Report Community Inline Form */}
            {reportOpen && (
              <form
                onSubmit={handleSubmitReport}
                className="p-4 rounded-2xl bg-rose-500/[0.06] border border-rose-500/20 space-y-3"
              >
                <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {isAr ? 'الإبلاغ عن هذا المجتمع' : 'Report this Community'}
                </div>
                <textarea
                  rows={2}
                  required
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder={
                    isAr ? 'اذكر سبب البلاغ...' : 'Explain the policy or safety issue...'
                  }
                  className="w-full bg-white dark:bg-[#111426] border border-rose-500/20 rounded-xl p-2.5 text-xs focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <ActionButton size="sm" variant="ghost" onClick={() => setReportOpen(false)}>
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </ActionButton>
                  <ActionButton size="sm" variant="danger" type="submit">
                    {isAr ? 'إرسال البلاغ' : 'Submit Report'}
                  </ActionButton>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </BottomSheetDialog>
  );
};
