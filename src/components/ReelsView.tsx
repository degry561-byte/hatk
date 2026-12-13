import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Disc,
  Eye,
  Heart,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Repeat2,
  Send,
  Share2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import { isVideoMediaUrl } from '../lib/mediaUtils';
import { HatComment, HatPost, HatUser, Language } from '../types/hat';
import { HatkWordmark } from './HatLogo';
import { MediaAvatar, VerifiedBadge } from './MediaAvatar';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
} from './ui/HatPrimitives';

interface ReelsViewProps {
  currentUser: HatUser | null;
  lang: Language;
  onOpenProfile: (userId: number) => void;
  onQuotePost: (post: HatPost) => void;
  onCreateReel: () => void;
  onRequireAuth: () => void;
  onSelectHashtag: (tag: string) => void;
}

export const ReelsView: React.FC<ReelsViewProps> = ({
  currentUser,
  lang,
  onOpenProfile,
  onQuotePost,
  onCreateReel,
  onRequireAuth,
  onSelectHashtag,
}) => {
  const isAr = lang === 'ar';
  const [reels, setReels] = useState<HatPost[]>([]);
  const [mode, setMode] = useState<'foryou' | 'following'>('foryou');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [pausedMap, setPausedMap] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [commentReel, setCommentReel] = useState<HatPost | null>(null);
  const [comments, setComments] = useState<HatComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({});
  const viewedIdsRef = useRef<Set<number>>(new Set());

  const loadReels = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [feedRes, exploreRes] = await Promise.all([
        apiFetch<{ posts?: HatPost[] }>(`/api/feed?mode=${mode}&limit=60`),
        mode === 'foryou'
          ? apiFetch<{ shortVideos?: HatPost[] }>('/api/explore')
          : Promise.resolve({ shortVideos: [] as HatPost[] }),
      ]);

      // STRICT: Reels displays real video media ONLY (duration <= 120s). Never render text-only or static photos.
      const combined = new Map<number, HatPost>();
      const tryAddReel = (p: HatPost) => {
        const primary = p.mediaUrls?.[0];
        if (!primary || !isVideoMediaUrl(primary)) return;
        const isShortEligible =
          p.isShortVideo ||
          p.postType === 'moment' ||
          p.postType === 'video';
        if (!isShortEligible) return;
        combined.set(p.id, p);
      };

      for (const p of feedRes?.posts || []) tryAddReel(p);
      if (mode === 'foryou') {
        for (const p of exploreRes?.shortVideos || []) {
          if (!combined.has(p.id)) tryAddReel(p);
        }
      }

      const list = Array.from(combined.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setReels(list);
      setActiveIndex(0);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          (isAr ? 'تعذر تحميل مقاطع Reels.' : 'Failed to load Reels.')
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReels();
  }, [mode, currentUser?.id]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || reels.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.index);
            if (!Number.isNaN(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      { root, threshold: 0.6 }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [reels]);

  useEffect(() => {
    const activeReel = reels[activeIndex];
    if (activeReel && !viewedIdsRef.current.has(activeReel.id)) {
      viewedIdsRef.current.add(activeReel.id);
      apiFetch<{ viewsCount: number }>(`/api/posts/${activeReel.id}/view`, {
        method: 'POST',
      })
        .then((res) => {
          if (typeof res?.viewsCount === 'number') {
            setReels((prev) =>
              prev.map((r) =>
                r.id === activeReel.id ? { ...r, viewsCount: res.viewsCount } : r
              )
            );
          }
        })
        .catch(() => {});
    }

    reels.forEach((reel, idx) => {
      const videoEl = videoRefs.current[reel.id];
      if (!videoEl) return;
      videoEl.muted = muted;
      if (idx === activeIndex && !pausedMap[reel.id]) {
        videoEl.play().catch(() => {});
      } else {
        videoEl.pause();
      }
    });
  }, [activeIndex, muted, pausedMap, reels]);

  const scrollToIndex = (nextIdx: number) => {
    const bounded = Math.max(0, Math.min(reels.length - 1, nextIdx));
    const el = slideRefs.current[bounded];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const togglePlay = (reelId: number) => {
    const videoEl = videoRefs.current[reelId];
    if (!videoEl) return;
    if (videoEl.paused) {
      setPausedMap((prev) => ({ ...prev, [reelId]: false }));
      videoEl.play().catch(() => {});
    } else {
      setPausedMap((prev) => ({ ...prev, [reelId]: true }));
      videoEl.pause();
    }
  };

  const handleReact = async (reel: HatPost) => {
    if (!currentUser) return onRequireAuth();
    const isLiked = reel.userReaction === 'like';
    setReels((prev) =>
      prev.map((r) =>
        r.id === reel.id
          ? {
              ...r,
              userReaction: isLiked ? null : 'like',
              reactionCount: Math.max(0, r.reactionCount + (isLiked ? -1 : 1)),
            }
          : r
      )
    );
    try {
      await apiFetch(`/api/posts/${reel.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ reaction: 'like' }),
      });
    } catch {
      loadReels();
    }
  };

  const handleBookmark = async (reel: HatPost) => {
    if (!currentUser) return onRequireAuth();
    setReels((prev) =>
      prev.map((r) => (r.id === reel.id ? { ...r, isBookmarked: !r.isBookmarked } : r))
    );
    try {
      await apiFetch(`/api/posts/${reel.id}/bookmark`, { method: 'POST' });
    } catch {
      loadReels();
    }
  };

  const handleFollow = async (authorId: number) => {
    if (!currentUser) return onRequireAuth();
    setReels((prev) =>
      prev.map((r) =>
        r.authorId === authorId
          ? { ...r, isFollowingAuthor: !r.isFollowingAuthor }
          : r
      )
    );
    try {
      await apiFetch(`/api/users/${authorId}/follow`, { method: 'POST' });
    } catch {
      loadReels();
    }
  };

  const handleShare = async (reel: HatPost) => {
    const url = `${window.location.origin}/?reel=${reel.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `HATK Reel · @${reel.author.username}`,
          text: reel.content.slice(0, 100),
          url,
        });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(reel.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {}
  };

  const openComments = async (reel: HatPost) => {
    setCommentReel(reel);
    setComments(reel.commentsPreview || []);
    setLoadingComments(true);
    try {
      const res = await apiFetch<{ comments?: HatComment[] }>(
        `/api/posts/${reel.id}/comments`
      );
      setComments(res?.comments || []);
    } catch {} finally {
      setLoadingComments(false);
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!commentReel || !commentText.trim()) return;
    setSubmittingComment(true);
    try {
      const res = await apiFetch<{ comment: HatComment }>(
        `/api/posts/${commentReel.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ content: commentText.trim() }),
        }
      );
      setComments((prev) => [res.comment, ...prev]);
      setReels((prev) =>
        prev.map((r) =>
          r.id === commentReel.id ? { ...r, commentCount: r.commentCount + 1 } : r
        )
      );
      setCommentText('');
    } finally {
      setSubmittingComment(false);
    }
  };

  const activeTotal = useMemo(() => reels.length, [reels.length]);

  if (loading && reels.length === 0) {
    return (
      <div className="max-w-[440px] mx-auto">
        <LoadingSkeleton rows={2} />
      </div>
    );
  }

  return (
    <div className="relative max-w-[460px] mx-auto">
      {errorMsg && (
        <div className="mb-3">
          <ErrorBanner
            message={errorMsg}
            onRetry={loadReels}
            retryLabel={isAr ? 'إعادة المحاولة' : 'Retry'}
          />
        </div>
      )}

      {reels.length === 0 ? (
        <EmptyState
          icon={Clapperboard}
          title={
            isAr
              ? 'لا توجد فيديوهات Reels قصيرة بعد'
              : 'No short video Reels yet'
          }
          description={
            isAr
              ? 'قسم Reels يعرض مقاطع الفيديو العمودية حتى دقيقتين فقط. ارفع أول فيديو لك الآن.'
              : 'Reels strictly displays vertical short videos (≤ 120s). Publish your first video Reel now.'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {mode === 'following' && (
                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={() => setMode('foryou')}
                >
                  {isAr ? 'عرض الكل' : 'Explore All'}
                </ActionButton>
              )}
              <ActionButton size="sm" onClick={onCreateReel}>
                <Plus className="w-4 h-4" />
                {isAr ? 'إنشاء Reel' : 'Create Reel'}
              </ActionButton>
            </div>
          }
        />
      ) : (
        <div className="relative">
          {/* Desktop Prev / Next Vertical Reel Arrows */}
          <div className="hidden md:flex flex-col gap-2 absolute -end-14 top-1/2 -translate-y-1/2 z-20">
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex === 0}
              aria-label="Previous reel"
              className="w-10 h-10 rounded-full bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/10 flex items-center justify-center text-[#0B0C10] dark:text-white shadow-sm disabled:opacity-35"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex >= reels.length - 1}
              aria-label="Next reel"
              className="w-10 h-10 rounded-full bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/10 flex items-center justify-center text-[#0B0C10] dark:text-white shadow-sm disabled:opacity-35"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>

          {/* TikTok-style Full-Height Vertical Snap Reels Container */}
          <div
            ref={containerRef}
            className="h-[calc(100dvh-9.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] lg:h-[calc(100vh-5.5rem)] min-h-[460px] snap-y snap-mandatory overflow-y-scroll no-scrollbar rounded-3xl bg-[#050507] border border-white/10 shadow-2xl"
          >
            {reels.map((reel, idx) => {
              const primaryMedia = reel.mediaUrls[0];
              const isPaused = Boolean(pausedMap[reel.id]);

              return (
                <div
                  key={reel.id}
                  ref={(el) => {
                    slideRefs.current[idx] = el;
                  }}
                  data-index={idx}
                  className="relative w-full h-full snap-start snap-always shrink-0 overflow-hidden bg-[#050507] select-none"
                >
                  {/* Vertical Video Player */}
                  <button
                    type="button"
                    onClick={() => togglePlay(reel.id)}
                    aria-label={isPaused ? 'Play video' : 'Pause video'}
                    className="w-full h-full block relative focus:outline-none"
                  >
                    <video
                      ref={(el) => {
                        videoRefs.current[reel.id] = el;
                      }}
                      src={resolveMediaUrl(primaryMedia)}
                      loop
                      playsInline
                      muted={muted}
                      onLoadedMetadata={(e) => {
                        if (e.currentTarget.duration > 120) {
                          e.currentTarget.currentTime = 0;
                        }
                      }}
                      onTimeUpdate={(e) => {
                        if (e.currentTarget.currentTime >= 120) {
                          e.currentTarget.currentTime = 0;
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                    {isPaused && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                        <div className="w-16 h-16 rounded-full bg-[#050507]/75 border border-white/20 backdrop-blur-md text-white flex items-center justify-center">
                          <Play className="w-7 h-7 fill-current ms-0.5" />
                        </div>
                      </div>
                    )}
                  </button>

                  {/* Top & Bottom Contrast Scrims */}
                  <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/95 via-black/55 to-transparent pointer-events-none" />

                  {/* TikTok Top Overlay Header: HATK + Following/Reels + Add Reel */}
                  <div className="absolute top-3.5 inset-x-4 flex items-center justify-between gap-2 z-10">
                    <HatkWordmark size="sm" className="drop-shadow" />

                    <div className="flex items-center gap-4 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setMode('following')}
                        className={`relative pb-1 transition-colors ${
                          mode === 'following' ? 'text-white' : 'text-white/60 hover:text-white'
                        }`}
                      >
                        {isAr ? 'أتابعه' : 'Following'}
                        {mode === 'following' && (
                          <span className="absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-[#E11D48]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('foryou')}
                        className={`relative pb-1 transition-colors ${
                          mode === 'foryou' ? 'text-white' : 'text-white/60 hover:text-white'
                        }`}
                      >
                        {isAr ? 'ريلز' : 'Reels'}
                        {mode === 'foryou' && (
                          <span className="absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-[#E11D48]" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        className="w-8 h-8 rounded-full bg-black/50 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/75"
                      >
                        {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#E11D48]" />}
                      </button>
                      <button
                        type="button"
                        onClick={onCreateReel}
                        aria-label={isAr ? 'إضافة Reel' : 'Add Reel'}
                        className="w-8 h-8 rounded-full bg-[#E11D48] text-white flex items-center justify-center shadow-md shadow-[#E11D48]/40"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Right / End Action Rail */}
                  <div className="absolute end-3 bottom-5 z-10 flex flex-col items-center gap-3.5">
                    {/* Author Avatar + Crimson Plus */}
                    <div className="relative mb-1">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(reel.author.id)}
                        className="rounded-full p-0.5 bg-[#E11D48] block"
                      >
                        <MediaAvatar
                          src={reel.author.avatarUrl}
                          name={reel.author.displayName}
                          size="md"
                        />
                      </button>
                      {currentUser?.id !== reel.authorId && !reel.isFollowingAuthor && (
                        <button
                          type="button"
                          onClick={() => handleFollow(reel.authorId)}
                          aria-label={isAr ? 'متابعة' : 'Follow'}
                          className="absolute -bottom-1.5 start-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#E11D48] text-white flex items-center justify-center shadow-md border border-white"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Like */}
                    <button
                      type="button"
                      onClick={() => handleReact(reel)}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-white active:scale-90 transition-transform"
                    >
                      <div
                        className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center ${
                          reel.userReaction === 'like'
                            ? 'bg-[#E11D48] text-white shadow-md shadow-[#E11D48]/40'
                            : 'bg-black/50 text-white'
                        }`}
                      >
                        <Heart
                          className={`w-5 h-5 ${
                            reel.userReaction === 'like' ? 'fill-current' : ''
                          }`}
                        />
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums drop-shadow">
                        {reel.reactionCount}
                      </span>
                    </button>

                    {/* Comments */}
                    <button
                      type="button"
                      onClick={() => openComments(reel)}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-white active:scale-90 transition-transform"
                    >
                      <div className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center">
                        <MessageCircle className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums drop-shadow">
                        {reel.commentCount}
                      </span>
                    </button>

                    {/* Bookmark */}
                    <button
                      type="button"
                      onClick={() => handleBookmark(reel)}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-white active:scale-90 transition-transform"
                    >
                      <div
                        className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center ${
                          reel.isBookmarked
                            ? 'bg-[#E11D48] text-white'
                            : 'bg-black/50 text-white'
                        }`}
                      >
                        <Bookmark
                          className={`w-5 h-5 ${reel.isBookmarked ? 'fill-current' : ''}`}
                        />
                      </div>
                    </button>

                    {/* Repost / Quote */}
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) return onRequireAuth();
                        onQuotePost(reel);
                      }}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-white active:scale-90 transition-transform"
                    >
                      <div className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center">
                        <Repeat2 className="w-5 h-5" />
                      </div>
                    </button>

                    {/* Share */}
                    <button
                      type="button"
                      onClick={() => handleShare(reel)}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-white active:scale-90 transition-transform"
                    >
                      <div className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center">
                        {copiedId === reel.id ? (
                          <Check className="w-5 h-5 text-emerald-400" />
                        ) : (
                          <Share2 className="w-5 h-5" />
                        )}
                      </div>
                    </button>

                    {/* Audio / Play control disc */}
                    <button
                      type="button"
                      onClick={() => togglePlay(reel.id)}
                      aria-label={isPaused ? 'Play' : 'Pause'}
                      className="w-9 h-9 rounded-full bg-[#111216] border border-[#E11D48]/60 flex items-center justify-center text-white"
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Bottom Caption, Author & Audio Bar */}
                  <div className="absolute bottom-5 start-4 end-16 z-10 text-white space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(reel.author.id)}
                        className="font-display font-bold text-sm flex items-center gap-1.5 hover:underline"
                      >
                        <span>@{reel.author.username}</span>
                        <VerifiedBadge verified={reel.author.isVerified} />
                      </button>

                      {currentUser?.id !== reel.authorId && (
                        <button
                          type="button"
                          onClick={() => handleFollow(reel.authorId)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                            reel.isFollowingAuthor
                              ? 'bg-white/20 text-white border border-white/30'
                              : 'bg-[#E11D48] text-white shadow-sm shadow-[#E11D48]/40'
                          }`}
                        >
                          {reel.isFollowingAuthor
                            ? isAr
                              ? 'تتابعه'
                              : 'Following'
                            : isAr
                            ? 'متابعة'
                            : 'Follow'}
                        </button>
                      )}
                    </div>

                    {reel.content && (
                      <p className="text-xs sm:text-sm text-white/95 leading-relaxed line-clamp-3">
                        {reel.content}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 border border-white/15 text-slate-200 tabular-nums">
                        <Eye className="w-3 h-3 text-[#E11D48]" />
                        {reel.viewsCount || 0}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 border border-white/15 text-slate-200 tabular-nums">
                        {idx + 1}/{activeTotal}
                      </span>
                      {reel.locationTag && (
                        <span className="inline-flex items-center gap-1 text-slate-200">
                          <MapPin className="w-3 h-3 text-[#E11D48]" />
                          {reel.locationTag}
                        </span>
                      )}
                      {reel.hashtags?.slice(0, 3).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => onSelectHashtag(tag)}
                          className="px-2 py-0.5 rounded-md bg-white/10 text-slate-100 font-semibold hover:bg-[#E11D48]"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-200">
                      <Disc className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
                      <span className="truncate">
                        {isAr ? 'HATK - الصوت الأصلي' : 'HATK · Original Audio'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Reel Comments Bottom Sheet */}
      <BottomSheetDialog
        open={Boolean(commentReel)}
        onClose={() => setCommentReel(null)}
        title={
          commentReel
            ? `${isAr ? 'التعليقات' : 'Comments'} (${commentReel.commentCount})`
            : ''
        }
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-4 space-y-4">
          <form onSubmit={submitComment} className="flex items-center gap-2">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={
                isAr ? 'أضف تعليقاً على هذا الريل...' : 'Add a comment...'
              }
              className="flex-1 min-h-[42px] bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#E11D48]"
            />
            <ActionButton
              type="submit"
              size="sm"
              disabled={submittingComment || !commentText.trim()}
            >
              <Send className="w-4 h-4" />
            </ActionButton>
          </form>

          {loadingComments && comments.length === 0 ? (
            <LoadingSkeleton rows={2} />
          ) : comments.length === 0 ? (
            <p className="text-center text-xs text-slate-500 py-6">
              {isAr ? 'كن أول من يعلّق على هذا الريل.' : 'Be the first to comment.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-900/[0.06] dark:divide-white/10">
              {comments.map((c) => (
                <div key={c.id} className="py-3 flex items-start gap-3">
                  <MediaAvatar
                    src={c.author?.avatarUrl}
                    name={c.author?.displayName || 'HATK'}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#0B0C10] dark:text-[#F5F7FA]">
                      @{c.author?.username || 'member'}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                      {c.content}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheetDialog>
    </div>
  );
};
