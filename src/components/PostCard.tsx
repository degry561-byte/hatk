import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Clock,
  CornerDownRight,
  Eye,
  EyeOff,
  Flag,
  Heart,
  Languages,
  Lightbulb,
  Loader2,
  MapPin,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Repeat2,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import { isVideoMediaUrl } from '../lib/mediaUtils';
import { HatComment, HatPost, HatUser, Language } from '../types/hat';
import { MediaAvatar, ResilientMediaImage, VerifiedBadge } from './MediaAvatar';
import { ActionButton, BottomSheetDialog, SurfaceCard } from './ui/HatPrimitives';

interface PostCardProps {
  post: HatPost;
  currentUser: HatUser | null;
  lang: Language;
  onRefresh: () => void;
  onOpenProfile: (userId: number) => void;
  onSelectHashtag: (tag: string) => void;
  onQuotePost: (post: HatPost) => void;
  onRequireAuth: () => void;
}

export function formatRelativeTime(iso: string, lang: Language): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return lang === 'ar' ? 'الآن' : 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'ar' ? `منذ ${mins} د` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === 'ar' ? `منذ ${hours} س` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return lang === 'ar' ? `منذ ${days} ي` : `${days}d`;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  lang,
  onRefresh,
  onOpenProfile,
  onSelectHashtag,
  onQuotePost,
  onRequireAuth,
}) => {
  const isAr = lang === 'ar';
  const [menuOpen, setMenuOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<HatComment[]>(post.commentsPreview || []);
  const [commentText, setCommentText] = useState('');
  const [replyToComment, setReplyToComment] = useState<HatComment | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceDuration, setVoiceDuration] = useState(0);
  const [voiceAudioUrl, setVoiceAudioUrl] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [archiveMenuOpen, setArchiveMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [expandedText, setExpandedText] = useState(false);
  const [localViewsCount, setLocalViewsCount] = useState<number>(post.viewsCount || 0);

  // Smart Translation states
  const [translatedText, setTranslatedText] = useState<string>('');
  const [showTranslation, setShowTranslation] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [commentTranslations, setCommentTranslations] = useState<
    Record<number, { text: string; open: boolean; loading: boolean; error?: string }>
  >({});

  const cardRef = useRef<HTMLDivElement | null>(null);
  const viewRecordedRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceTimerRef = useRef<number | null>(null);

  const isOwner = currentUser?.id === post.authorId;

  useEffect(() => {
    setLocalViewsCount(post.viewsCount || 0);
  }, [post.id, post.viewsCount]);

  // Track genuine post view once when card enters viewport
  useEffect(() => {
    const el = cardRef.current;
    if (!el || viewRecordedRef.current === post.id) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.4);
        if (visible && viewRecordedRef.current !== post.id) {
          viewRecordedRef.current = post.id;
          observer.disconnect();
          apiFetch<{ viewsCount: number }>(`/api/posts/${post.id}/view`, {
            method: 'POST',
          })
            .then((res) => {
              if (typeof res?.viewsCount === 'number') {
                setLocalViewsCount(res.viewsCount);
              }
            })
            .catch(() => {
              // ignore non-critical view tracking failure
            });
        }
      },
      { threshold: 0.4 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [post.id]);

  const handleTranslatePost = async () => {
    if (translatedText) {
      setShowTranslation((prev) => !prev);
      setTranslateError('');
      return;
    }
    const containsArabic = /[\u0600-\u06FF]/.test(post.content);
    const targetLang = containsArabic ? 'en' : 'ar';

    setTranslating(true);
    setTranslateError('');
    try {
      const res = await apiFetch<{ translatedText: string }>('/api/translate', {
        method: 'POST',
        body: JSON.stringify({ text: post.content, targetLang }),
      });
      setTranslatedText(res.translatedText);
      setShowTranslation(true);
    } catch (err: any) {
      setTranslateError(
        err?.message || (isAr ? 'تعذر ترجمة النص حالياً.' : 'Translation service unavailable.')
      );
    } finally {
      setTranslating(false);
    }
  };

  const handleTranslateComment = async (comment: HatComment) => {
    const existing = commentTranslations[comment.id];
    if (existing?.text) {
      setCommentTranslations((prev) => ({
        ...prev,
        [comment.id]: { ...existing, open: !existing.open, error: undefined },
      }));
      return;
    }
    const containsArabic = /[\u0600-\u06FF]/.test(comment.content);
    const targetLang = containsArabic ? 'en' : 'ar';
    setCommentTranslations((prev) => ({
      ...prev,
      [comment.id]: { text: '', open: false, loading: true },
    }));
    try {
      const res = await apiFetch<{ translatedText: string }>('/api/translate', {
        method: 'POST',
        body: JSON.stringify({ text: comment.content, targetLang }),
      });
      setCommentTranslations((prev) => ({
        ...prev,
        [comment.id]: { text: res.translatedText, open: true, loading: false },
      }));
    } catch (err: any) {
      setCommentTranslations((prev) => ({
        ...prev,
        [comment.id]: {
          text: '',
          open: false,
          loading: false,
          error: err?.message || (isAr ? 'تعذر الترجمة' : 'Translation failed'),
        },
      }));
    }
  };

  const handleReact = async (reaction: 'like' | 'spark' | 'insight') => {
    if (!currentUser) return onRequireAuth();
    try {
      await apiFetch(`/api/posts/${post.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ reaction }),
      });
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  const handleVote = async (optionIndex: number) => {
    if (!currentUser) return onRequireAuth();
    try {
      await apiFetch(`/api/posts/${post.id}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionIndex }),
      });
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  const handleBookmark = async (collectionName?: string) => {
    if (!currentUser) return onRequireAuth();
    try {
      await apiFetch(`/api/posts/${post.id}/bookmark`, {
        method: 'POST',
        body: JSON.stringify(collectionName ? { collectionName } : {}),
      });
      setArchiveMenuOpen(false);
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  const handleNotInterested = async () => {
    if (!currentUser) return onRequireAuth();
    setMenuOpen(false);
    await apiFetch(`/api/posts/${post.id}/not-interested`, { method: 'POST' });
    onRefresh();
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
    onRefresh();
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!reportReason.trim()) return;
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'post',
        targetId: post.id,
        reason: reportReason,
      }),
    });
    setReportOpen(false);
    setReportReason('');
  };

  const toggleComments = async () => {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next) {
      try {
        const res = await apiFetch<{ comments: HatComment[] }>(
          `/api/posts/${post.id}/comments`
        );
        setComments(res.comments);
      } catch {
        // ignore
      }
    }
  };

  const startVoiceComment = async () => {
    if (!currentUser) return onRequireAuth();
    setVoiceError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          setVoiceAudioUrl(String(reader.result || ''));
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
      setVoiceDuration(0);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceDuration((prev) => prev + 1);
      }, 1000);
    } catch {
      setVoiceError(
        isAr
          ? 'يرجى السماح بالوصول إلى الميكروفون للتعليق الصوتي.'
          : 'Microphone access is needed for voice comments.'
      );
    }
  };

  const stopVoiceComment = () => {
    if (mediaRecorderRef.current && recordingVoice) {
      mediaRecorderRef.current.stop();
    }
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    setRecordingVoice(false);
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!commentText.trim() && !voiceAudioUrl) return;
    setSubmittingComment(true);
    try {
      const res = await apiFetch<{ comment: HatComment }>(
        `/api/posts/${post.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: commentText,
            voiceAudioUrl,
            voiceDuration,
            parentId: replyToComment?.id ?? null,
          }),
        }
      );
      setComments((prev) => [res.comment, ...prev]);
      setCommentText('');
      setVoiceAudioUrl('');
      setVoiceDuration(0);
      setReplyToComment(null);
      onRefresh();
    } finally {
      setSubmittingComment(false);
    }
  };

  const { topComments, repliesByParent } = useMemo(() => {
    const idSet = new Set(comments.map((c) => c.id));
    const top: HatComment[] = [];
    const childMap = new Map<number, HatComment[]>();

    for (const c of comments) {
      if (c.parentId && idSet.has(c.parentId)) {
        const list = childMap.get(c.parentId) || [];
        list.push(c);
        childMap.set(c.parentId, list);
      } else {
        top.push(c);
      }
    }
    return { topComments: top, repliesByParent: childMap };
  }, [comments]);

  const renderFormattedContent = (text: string) => {
    const parts = text.split(/(#[\p{L}\p{N}_]+|@[A-Za-z0-9_.-]+)/gu);
    return parts.map((part, idx) => {
      if (part.startsWith('#') && part.length > 1) {
        const tag = part.slice(1);
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onSelectHashtag(tag)}
            className="text-[#E11D48] hover:underline font-medium"
          >
            {part}
          </button>
        );
      }
      if (part.startsWith('@') && part.length > 1) {
        return (
          <span key={idx} className="text-slate-700 dark:text-slate-200 font-semibold">
            {part}
          </span>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const isLongText = post.content.length > 360;
  const displayedBody =
    isLongText && !expandedText ? `${post.content.slice(0, 360)}…` : post.content;

  return (
    <div ref={cardRef}>
      <SurfaceCard className="p-4 sm:p-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => onOpenProfile(post.author.id)}
            className="flex items-center gap-3 text-start group min-w-0"
          >
            <MediaAvatar
              src={post.author.avatarUrl}
              name={post.author.displayName}
              size="md"
              isOnline={post.author.isOnline}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display font-semibold text-[15px] text-[#0B0C10] dark:text-[#F5F7FA] group-hover:text-[#E11D48] transition-colors truncate">
                  {post.author.displayName}
                </span>
                <VerifiedBadge verified={post.author.isVerified} />
              </div>
              <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">@{post.author.username}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums shrink-0">{formatRelativeTime(post.createdAt, lang)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                  <Eye className="w-3 h-3" />
                  {localViewsCount}
                </span>
                {post.locationTag && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 truncate max-w-[140px]">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{post.locationTag}</span>
                    </span>
                  </>
                )}
                {post.expiresAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 text-[#E11D48] font-medium shrink-0">
                      <Clock className="w-3 h-3" />
                      {isAr ? 'مؤقت' : 'Temporary'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="min-w-[44px] min-h-[44px] -me-2 -mt-1 flex items-center justify-center rounded-xl text-slate-400 hover:text-[#0B0C10] dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] transition-colors shrink-0"
            aria-label="Post options"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>

        {/* Body text + Long-form expand + Smart Translation */}
        {post.content && (
          <div className="mt-3 space-y-2">
            <p className="text-[15px] leading-[1.6] text-[#0B0C10] dark:text-[#F5F7FA]/95 whitespace-pre-line">
              {renderFormattedContent(displayedBody)}
            </p>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              {isLongText && (
                <button
                  type="button"
                  onClick={() => setExpandedText((e) => !e)}
                  className="font-semibold text-[#E11D48] hover:underline"
                >
                  {expandedText
                    ? isAr
                      ? 'عرض أقل'
                      : 'Show less'
                    : isAr
                    ? 'قراءة المزيد'
                    : 'Read more'}
                </button>
              )}

              <button
                type="button"
                onClick={handleTranslatePost}
                disabled={translating}
                className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400 hover:text-[#E11D48] transition-colors disabled:opacity-50"
              >
                {translating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E11D48]" />
                ) : (
                  <Languages className="w-3.5 h-3.5 text-[#E11D48]" />
                )}
                <span>
                  {showTranslation
                    ? isAr
                      ? 'إخفاء الترجمة'
                      : 'Hide Translation'
                    : isAr
                    ? 'ترجمة ذكية'
                    : 'Translate'}
                </span>
              </button>
            </div>

            {translateError && (
              <p className="text-xs text-rose-500">{translateError}</p>
            )}

            {showTranslation && translatedText && (
              <div className="p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] border border-[#E11D48]/25 space-y-1">
                <div className="text-[11px] font-medium text-[#E11D48] flex items-center gap-1.5">
                  <Languages className="w-3.5 h-3.5" />
                  <span>{isAr ? 'الترجمة الذكية' : 'Translated'}</span>
                </div>
                <p className="text-sm leading-relaxed text-[#0B0C10] dark:text-[#F5F7FA] whitespace-pre-line">
                  {translatedText}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Media gallery */}
        {post.mediaUrls && post.mediaUrls.length > 0 && (
          <div
            className={`mt-3.5 grid gap-2 ${
              post.mediaUrls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {post.mediaUrls.map((url, idx) =>
              isVideoMediaUrl(url) ? (
                <video
                  key={idx}
                  src={resolveMediaUrl(url)}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-h-[460px] rounded-xl bg-black object-cover"
                />
              ) : (
                <ResilientMediaImage
                  key={idx}
                  src={url}
                  alt={`Post media ${idx + 1}`}
                  className={`w-full rounded-xl object-cover border border-[#111426]/[0.06] dark:border-white/10 ${
                    post.isShortVideo ? 'aspect-[9/14] max-h-[520px]' : 'max-h-[440px]'
                  }`}
                />
              )
            )}
          </div>
        )}

        {/* Poll */}
        {post.postType === 'poll' && post.pollOptions && post.pollOptions.length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-slate-900/[0.06] dark:border-white/[0.08] space-y-2">
            {post.pollQuestion && (
              <div className="text-sm font-semibold text-[#0B0C10] dark:text-[#F5F7FA]">
                {post.pollQuestion}
              </div>
            )}
            {post.pollOptions.map((option, idx) => {
              const votes = post.pollTallies[idx] || 0;
              const pct =
                post.totalPollVotes > 0
                  ? Math.round((votes / post.totalPollVotes) * 100)
                  : 0;
              const selected = post.userVote === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleVote(idx)}
                  className={`relative w-full min-h-[44px] text-start px-3.5 py-2.5 rounded-xl border text-sm overflow-hidden transition-colors active:scale-[0.99] ${
                    selected
                      ? 'border-[#E11D48] text-[#0B0C10] dark:text-white font-semibold'
                      : 'border-slate-900/[0.08] dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-[#E11D48]/50'
                  }`}
                >
                  <div
                    className={`absolute inset-y-0 start-0 transition-all duration-300 ${
                      selected ? 'bg-[#E11D48]/20' : 'bg-slate-100 dark:bg-white/[0.06]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  <div className="relative flex items-center justify-between gap-2">
                    <span>{option}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {pct}%
                    </span>
                  </div>
                </button>
              );
            })}
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {post.totalPollVotes} {isAr ? 'صوت' : 'votes'}
            </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="mt-4 pt-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-1 text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-0.5 sm:gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => handleReact('like')}
              className={`min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-all active:scale-95 ${
                post.userReaction === 'like'
                  ? 'text-[#E11D48] bg-[#E11D48]/12'
                  : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Heart
                className={`w-4 h-4 ${post.userReaction === 'like' ? 'fill-current' : ''}`}
              />
              <span className="tabular-nums">{post.reactionBreakdown.like}</span>
            </button>

            <button
              type="button"
              onClick={() => handleReact('spark')}
              title="Spark"
              className={`min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-all active:scale-95 ${
                post.userReaction === 'spark'
                  ? 'text-[#E11D48] bg-[#E11D48]/12'
                  : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span className="tabular-nums">{post.reactionBreakdown.spark}</span>
            </button>

            <button
              type="button"
              onClick={() => handleReact('insight')}
              title="Insightful"
              className={`min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-all active:scale-95 ${
                post.userReaction === 'insight'
                  ? 'text-slate-900 dark:text-white bg-slate-900/10 dark:bg-white/15'
                  : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
              <span className="tabular-nums">{post.reactionBreakdown.insight}</span>
            </button>

            <button
              type="button"
              onClick={toggleComments}
              className={`min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-all active:scale-95 ${
                commentsOpen
                  ? 'text-[#E11D48] bg-[#E11D48]/12'
                  : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{post.commentCount}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!currentUser) return onRequireAuth();
                onQuotePost(post);
              }}
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] active:scale-95 transition-all"
              title={isAr ? 'إعادة نشر / اقتباس' : 'Quote / Repost'}
            >
              <Repeat2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setArchiveMenuOpen(true)}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-all active:scale-95 shrink-0 ${
              post.isBookmarked
                ? 'text-[#E11D48] bg-[#E11D48]/12'
                : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
            }`}
            aria-label="Save to Smart Archive"
          >
            <Bookmark className={`w-4 h-4 ${post.isBookmarked ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Threaded Comments & Voice Comments */}
        {commentsOpen && (
          <div className="mt-3.5 pt-3.5 border-t border-slate-900/[0.06] dark:border-white/[0.08] space-y-3">
            {replyToComment && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#E11D48]/12 text-xs text-[#E11D48]">
                <span className="flex items-center gap-1.5 truncate">
                  <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isAr ? 'رد على' : 'Replying to'} @{replyToComment.author?.username || 'member'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyToComment(null)}
                  className="p-1 hover:opacity-80"
                  aria-label="Cancel reply"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form onSubmit={handleSubmitComment} className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  replyToComment
                    ? isAr
                      ? `رد على @${replyToComment.author?.username || 'عضو'}...`
                      : `Reply to @${replyToComment.author?.username || 'member'}...`
                    : isAr
                    ? 'أضف تعليقاً أو تسجيلاً صوتياً...'
                    : 'Write a reply or voice note...'
                }
                className="flex-1 min-h-[44px] bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm text-[#0B0C10] dark:text-[#F5F7FA] focus:outline-none focus:border-[#E11D48]"
              />
              {recordingVoice ? (
                <button
                  type="button"
                  onClick={stopVoiceComment}
                  className="min-h-[44px] px-3 rounded-xl bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="tabular-nums">{voiceDuration}s</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startVoiceComment}
                  title={isAr ? 'تعليق صوتي' : 'Voice comment'}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] text-slate-600 dark:text-slate-300 hover:text-[#E11D48] flex items-center justify-center shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={submittingComment}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-gradient-to-r from-[#EF4444] to-[#E11D48] text-white flex items-center justify-center shrink-0 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            {voiceError && <p className="text-xs text-rose-500">{voiceError}</p>}

            {voiceAudioUrl && (
              <div className="flex items-center gap-2 bg-[#E11D48]/10 px-3 py-2 rounded-xl">
                <audio src={voiceAudioUrl} controls className="h-8 flex-1" />
                <button
                  type="button"
                  onClick={() => setVoiceAudioUrl('')}
                  className="text-xs text-rose-500 font-semibold px-2 py-1"
                >
                  {isAr ? 'حذف' : 'Clear'}
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {topComments.map((c) => {
                const replies = repliesByParent.get(c.id) || [];
                const cTrans = commentTranslations[c.id];
                return (
                  <div key={c.id} className="space-y-2">
                    <div className="flex items-start gap-2.5 text-sm">
                      <MediaAvatar
                        src={c.author?.avatarUrl}
                        name={c.author?.displayName || 'User'}
                        size="xs"
                      />
                      <div className="flex-1 bg-[#F6F7FA] dark:bg-[#0C0D12] rounded-xl px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-[#0B0C10] dark:text-[#F5F7FA] truncate">
                              {c.author?.displayName}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-400 tabular-nums shrink-0">
                              {formatRelativeTime(c.createdAt, lang)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {c.content && (
                              <button
                                type="button"
                                onClick={() => handleTranslateComment(c)}
                                className="text-[11px] font-medium text-slate-400 hover:text-[#E11D48]"
                              >
                                {cTrans?.loading
                                  ? '...'
                                  : cTrans?.open
                                  ? isAr
                                    ? 'الأصل'
                                    : 'Original'
                                  : isAr
                                  ? 'ترجمة'
                                  : 'Translate'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setReplyToComment(c)}
                              className="text-[11px] font-semibold text-[#E11D48] hover:underline"
                            >
                              {isAr ? 'رد' : 'Reply'}
                            </button>
                          </div>
                        </div>

                        {c.content && (
                          <p className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed">
                            {cTrans?.open && cTrans.text ? cTrans.text : c.content}
                          </p>
                        )}
                        {cTrans?.error && (
                          <p className="mt-1 text-[11px] text-rose-500">{cTrans.error}</p>
                        )}
                        {c.voiceAudioUrl && (
                          <audio src={resolveMediaUrl(c.voiceAudioUrl)} controls className="mt-2 h-8 w-full max-w-xs" />
                        )}
                      </div>
                    </div>

                    {replies.length > 0 && (
                      <div className="ms-8 space-y-2">
                        {replies.map((reply) => {
                          const rTrans = commentTranslations[reply.id];
                          return (
                            <div key={reply.id} className="flex items-start gap-2 text-xs sm:text-sm">
                              <MediaAvatar
                                src={reply.author?.avatarUrl}
                                name={reply.author?.displayName || 'User'}
                                size="xs"
                              />
                              <div className="flex-1 bg-[#F6F7FA]/70 dark:bg-[#0C0D12]/80 border border-slate-900/[0.05] dark:border-white/[0.06] rounded-xl px-3 py-2">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-[#0B0C10] dark:text-[#F5F7FA] truncate">
                                      {reply.author?.displayName}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-slate-400 tabular-nums">
                                      {formatRelativeTime(reply.createdAt, lang)}
                                    </span>
                                  </div>
                                  {reply.content && (
                                    <button
                                      type="button"
                                      onClick={() => handleTranslateComment(reply)}
                                      className="text-[11px] font-medium text-slate-400 hover:text-[#E11D48]"
                                    >
                                      {rTrans?.loading
                                        ? '...'
                                        : rTrans?.open
                                        ? isAr
                                          ? 'الأصل'
                                          : 'Original'
                                        : isAr
                                        ? 'ترجمة'
                                        : 'Translate'}
                                    </button>
                                  )}
                                </div>
                                {reply.content && (
                                  <p className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed">
                                    {rTrans?.open && rTrans.text ? rTrans.text : reply.content}
                                  </p>
                                )}
                                {rTrans?.error && (
                                  <p className="mt-1 text-[11px] text-rose-500">{rTrans.error}</p>
                                )}
                                {reply.voiceAudioUrl && (
                                  <audio src={resolveMediaUrl(reply.voiceAudioUrl)} controls className="mt-2 h-8 w-full max-w-xs" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Post Actions Bottom Sheet */}
        <BottomSheetDialog
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={isAr ? 'خيارات المنشور' : 'Post Options'}
          maxWidthClass="sm:max-w-sm"
        >
          <div className="p-4 space-y-1.5">
            {isOwner ? (
              <button
                type="button"
                onClick={handleDelete}
                className="w-full min-h-[48px] px-4 rounded-xl text-start text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-3"
              >
                <Trash2 className="w-4 h-4" />
                {isAr ? 'حذف المنشور' : 'Delete Post'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleNotInterested}
                  className="w-full min-h-[48px] px-4 rounded-xl text-start text-sm font-medium text-[#0B0C10] dark:text-[#F5F7FA] hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <EyeOff className="w-4 h-4 text-slate-500" />
                  {isAr ? 'غير مهتم بهذا المحتوى' : 'Not Interested'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen(true);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-xl text-start text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-3"
                >
                  <Flag className="w-4 h-4" />
                  {isAr ? 'إبلاغ عن المحتوى' : 'Report Post'}
                </button>
              </>
            )}
          </div>
        </BottomSheetDialog>

        {/* Smart Archive Collection Bottom Sheet */}
        <BottomSheetDialog
          open={archiveMenuOpen}
          onClose={() => setArchiveMenuOpen(false)}
          title={isAr ? 'حفظ في الأرشيف الذكي' : 'Save to Smart Archive'}
          maxWidthClass="sm:max-w-sm"
        >
          <div className="p-4 space-y-1.5">
            {['Saved', 'Design & Visuals', 'Tech & Privacy', 'Inspiration'].map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => handleBookmark(col)}
                className="w-full min-h-[46px] px-4 rounded-xl text-start text-sm font-medium text-[#0B0C10] dark:text-[#F5F7FA] hover:bg-[#E11D48]/10 hover:text-[#E11D48] flex items-center justify-between"
              >
                <span>{col}</span>
                <Bookmark className="w-4 h-4 opacity-50" />
              </button>
            ))}
            {post.isBookmarked && (
              <button
                type="button"
                onClick={() => handleBookmark()}
                className="w-full min-h-[46px] px-4 rounded-xl text-start text-sm font-medium text-rose-500 hover:bg-rose-500/10 mt-2 border-t border-slate-900/[0.06] dark:border-white/10"
              >
                {isAr ? 'إزالة من المحفوظات' : 'Remove Bookmark'}
              </button>
            )}
          </div>
        </BottomSheetDialog>

        {/* Report Bottom Sheet */}
        <BottomSheetDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          title={isAr ? 'الإبلاغ عن المنشور' : 'Report Content'}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleReportSubmit} className="p-5 space-y-4">
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              required
              placeholder={
                isAr
                  ? 'اذكر سبب البلاغ...'
                  : 'Describe why this violates community safety...'
              }
              className="w-full bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl p-3.5 text-sm focus:outline-none focus:border-[#E11D48]"
            />
            <div className="flex justify-end gap-2">
              <ActionButton variant="ghost" onClick={() => setReportOpen(false)}>
                {isAr ? 'إلغاء' : 'Cancel'}
              </ActionButton>
              <ActionButton type="submit">
                {isAr ? 'إرسال البلاغ' : 'Submit Report'}
              </ActionButton>
            </div>
          </form>
        </BottomSheetDialog>
      </SurfaceCard>
    </div>
  );
};
