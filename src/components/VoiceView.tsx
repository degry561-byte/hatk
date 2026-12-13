import React, { useMemo, useState } from 'react';
import {
  BarChart2,
  Hash,
  ImagePlus,
  MessageCircle,
  MessageSquareText,
  Plus,
  Send,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { compressImageFile } from '../lib/mediaUtils';
import { FeedMode, HatPost, HatUser, Language } from '../types/hat';
import { MediaAvatar } from './MediaAvatar';
import { PostCard } from './PostCard';
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface VoiceViewProps {
  posts: HatPost[];
  trendingTags: Array<{ tag: string; count: number }>;
  currentUser: HatUser | null;
  lang: Language;
  feedMode: FeedMode;
  activeHashtag: string;
  loading: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  errorMsg: string;
  onChangeFeedMode: (mode: FeedMode) => void;
  onSelectHashtag: (tag: string) => void;
  onRefresh: () => void;
  onLoadMore?: () => void;
  onOpenProfile: (userId: number) => void;
  onQuotePost: (post: HatPost) => void;
  onCreateVoicePost: (type: 'text' | 'poll') => void;
  onRequireAuth: () => void;
}

export const VoiceView: React.FC<VoiceViewProps> = ({
  posts,
  trendingTags,
  currentUser,
  lang,
  feedMode,
  activeHashtag,
  loading,
  hasMore = false,
  loadingMore = false,
  errorMsg,
  onChangeFeedMode,
  onSelectHashtag,
  onRefresh,
  onLoadMore,
  onOpenProfile,
  onQuotePost,
  onCreateVoicePost,
  onRequireAuth,
}) => {
  const isAr = lang === 'ar';
  const [voiceFilter, setVoiceFilter] = useState<'all' | 'opinions' | 'polls' | 'hashtags'>('all');
  const [quickText, setQuickText] = useState('');
  const [quickMediaUrl, setQuickMediaUrl] = useState('');
  const [quickError, setQuickError] = useState('');
  const [postingQuick, setPostingQuick] = useState(false);

  const voicePosts = useMemo(() => {
    const base = posts.filter(
      (p) => p.postType === 'text' || p.postType === 'poll'
    );
    if (voiceFilter === 'opinions') {
      return base.filter((p) => p.postType === 'text');
    }
    if (voiceFilter === 'polls') {
      return base.filter((p) => p.postType === 'poll');
    }
    if (voiceFilter === 'hashtags') {
      return base.filter((p) => (p.hashtags && p.hashtags.length > 0) || p.content.includes('#'));
    }
    return base;
  }, [posts, voiceFilter]);

  const activePollsCount = useMemo(
    () => posts.filter((p) => p.postType === 'poll').length,
    [posts]
  );

  const handleQuickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1400, 0.82);
    if (dataUrl) setQuickMediaUrl(dataUrl);
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    const content = quickText.trim();
    if (!content && !quickMediaUrl) return;
    setPostingQuick(true);
    setQuickError('');
    try {
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content,
          postType: 'text',
          mediaUrls: quickMediaUrl ? [quickMediaUrl] : [],
        }),
      });
      setQuickText('');
      setQuickMediaUrl('');
      onRefresh();
    } catch (err: any) {
      setQuickError(err?.message || (isAr ? 'تعذر نشر الرأي.' : 'Failed to publish opinion.'));
    } finally {
      setPostingQuick(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 w-full min-w-0">
      {/* Main Voice (رأي) Timeline */}
      <div className="min-w-0 w-full xl:col-span-8 space-y-4">
        {/* Inline X-style Quick Opinion Composer */}
        <SurfaceCard className="p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/25 text-[#E11D48] flex items-center justify-center shrink-0">
                <MessageSquareText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display font-bold text-lg text-[#0B0C10] dark:text-[#F5F7FA] truncate">
                  {isAr ? 'رأي · الآراء والنقاشات' : 'Voice · Opinions & Discussions'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isAr
                    ? 'النصوص السريعة، الوسوم، المواضيع المتداولة، واستطلاعات الرأي'
                    : 'Opinions, hashtags, live discussions, and interactive polls'}
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleQuickSubmit} className="space-y-3">
            <div className="flex items-start gap-2.5">
              <MediaAvatar
                src={currentUser?.avatarUrl}
                name={currentUser?.displayName || 'HATK'}
                size="sm"
                crimsonRing={Boolean(currentUser)}
              />
              <textarea
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                onFocus={() => {
                  if (!currentUser) onRequireAuth();
                }}
                rows={2}
                maxLength={1000}
                placeholder={
                  isAr
                    ? 'ماذا يدور في بالك؟ شارك رأيك أو #وسماً...'
                    : "What's on your mind? Share an opinion or #tag..."
                }
                className="flex-1 bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/[0.08] rounded-2xl px-3.5 py-2.5 text-sm text-[#0B0C10] dark:text-[#F5F7FA] placeholder:text-slate-400 focus:outline-none focus:border-[#E11D48] resize-none"
              />
            </div>

            {quickMediaUrl && (
              <div className="relative inline-block">
                <img
                  src={quickMediaUrl}
                  alt="Attachment"
                  className="h-28 rounded-xl object-cover border border-white/10"
                />
                <button
                  type="button"
                  onClick={() => setQuickMediaUrl('')}
                  className="absolute top-1.5 end-1.5 w-7 h-7 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-[#E11D48]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {quickError && <ErrorBanner message={quickError} />}

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5">
                <label className="min-h-[38px] px-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 cursor-pointer border border-slate-900/[0.06] dark:border-white/[0.08]">
                  <ImagePlus className="w-4 h-4 text-[#E11D48]" />
                  <span className="hidden sm:inline">{isAr ? 'صورة' : 'Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleQuickImage}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) return onRequireAuth();
                    onCreateVoicePost('poll');
                  }}
                  className="min-h-[38px] px-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 border border-slate-900/[0.06] dark:border-white/[0.08]"
                >
                  <BarChart2 className="w-4 h-4 text-slate-400" />
                  <span>{isAr ? 'استطلاع' : 'Poll'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuickText((prev) =>
                      prev ? `${prev}${prev.endsWith(' ') ? '' : ' '}#` : '#'
                    )
                  }
                  className="min-h-[38px] px-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 border border-slate-900/[0.06] dark:border-white/[0.08]"
                >
                  <Hash className="w-3.5 h-3.5 text-[#E11D48]" />
                  <span>{isAr ? 'وسم' : 'Tag'}</span>
                </button>
              </div>

              <ActionButton
                type="submit"
                size="sm"
                disabled={postingQuick || (!quickText.trim() && !quickMediaUrl)}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{postingQuick ? (isAr ? 'نشر...' : 'Posting...') : isAr ? 'إرسال' : 'Post'}</span>
              </ActionButton>
            </div>
          </form>

          {/* Voice Content Type Filter + Feed Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.06]">
            <SegmentedTabs
              value={voiceFilter}
              onChange={(id) => setVoiceFilter(id as any)}
              items={[
                { id: 'all', label: isAr ? 'الكل' : 'All' },
                { id: 'opinions', label: isAr ? 'آراء' : 'Opinions', icon: MessageCircle },
                { id: 'polls', label: isAr ? 'استطلاعات' : 'Polls', icon: BarChart2 },
                { id: 'hashtags', label: isAr ? 'وسوم' : 'Tags', icon: Hash },
              ]}
            />

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.06] dark:border-white/[0.08]">
              {[
                { id: 'latest', label: isAr ? 'الأحدث' : 'Latest' },
                { id: 'foryou', label: isAr ? 'الأكثر تفاعلاً' : 'Top' },
                { id: 'following', label: isAr ? 'المتابَعون' : 'Following' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeFeedMode(m.id as FeedMode)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    feedMode === m.id
                      ? 'bg-white dark:bg-[#16181F] text-[#E11D48] shadow-xs'
                      : 'text-slate-500 hover:text-[#0B0C10] dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile / Inline Hashtag Quick Bar */}
          {trendingTags.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              {activeHashtag && (
                <button
                  type="button"
                  onClick={() => onSelectHashtag('')}
                  className="min-h-[32px] px-3 rounded-lg bg-[#E11D48] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  #{activeHashtag} · {isAr ? 'إلغاء' : 'Clear'}
                </button>
              )}
              {trendingTags.slice(0, 8).map((item) => {
                const selected = activeHashtag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => onSelectHashtag(selected ? '' : item.tag)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      selected
                        ? 'border-[#E11D48] bg-[#E11D48]/15 text-[#E11D48]'
                        : 'border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F6F7FA] dark:bg-[#0C0D12] text-slate-600 dark:text-slate-300 hover:border-[#E11D48]/40'
                    }`}
                  >
                    #{item.tag}
                  </button>
                );
              })}
            </div>
          )}
        </SurfaceCard>

        {errorMsg && (
          <ErrorBanner
            message={errorMsg}
            onRetry={onRefresh}
            retryLabel={isAr ? 'إعادة المحاولة' : 'Retry'}
          />
        )}

        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : voicePosts.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title={isAr ? 'لا توجد نقاشات مطابقة بعد' : 'No Voice discussions match yet'}
            description={
              isAr
                ? 'ابدأ بكتابة رأيك أو إنشاء استطلاع في الأعلى ليظهر هنا.'
                : 'Share an opinion above or create an interactive poll to start the conversation.'
            }
            action={
              <ActionButton
                size="sm"
                onClick={() => {
                  if (!currentUser) return onRequireAuth();
                  onCreateVoicePost(voiceFilter === 'polls' ? 'poll' : 'text');
                }}
              >
                <Plus className="w-4 h-4" />
                {voiceFilter === 'polls'
                  ? isAr
                    ? 'إنشاء استطلاع'
                    : 'Create Poll'
                  : isAr
                  ? 'نشر رأي جديد'
                  : 'Start Discussion'}
              </ActionButton>
            }
          />
        ) : (
          <div className="space-y-4">
            {voicePosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                lang={lang}
                onRefresh={onRefresh}
                onOpenProfile={onOpenProfile}
                onSelectHashtag={onSelectHashtag}
                onQuotePost={onQuotePost}
                onRequireAuth={onRequireAuth}
              />
            ))}
            {hasMore && onLoadMore && (
              <div className="flex justify-center pt-2">
                <ActionButton
                  variant="secondary"
                  size="sm"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                >
                  {loadingMore
                    ? isAr
                      ? 'جارٍ التحميل...'
                      : 'Loading...'
                    : isAr
                    ? 'تحميل المزيد'
                    : 'Load More'}
                </ActionButton>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Right Discussion & Hashtag Rail */}
      <aside className="hidden xl:block xl:col-span-4 space-y-5">
        <SurfaceCard className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#E11D48]" />
              {isAr ? 'الوسوم المتداولة' : 'Trending Hashtags'}
            </h2>
            {activeHashtag && (
              <button
                type="button"
                onClick={() => onSelectHashtag('')}
                className="text-xs font-semibold text-[#E11D48] hover:underline"
              >
                {isAr ? 'عرض الكل' : 'Reset'}
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
            {trendingTags.slice(0, 8).map((item) => (
              <button
                key={item.tag}
                type="button"
                onClick={() => onSelectHashtag(activeHashtag === item.tag ? '' : item.tag)}
                className={`w-full py-2.5 flex items-center justify-between text-start transition-colors ${
                  activeHashtag === item.tag
                    ? 'text-[#E11D48] font-semibold'
                    : 'hover:text-[#E11D48]'
                }`}
              >
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  <Hash className="w-3.5 h-3.5 text-[#E11D48]" />
                  {item.tag}
                </span>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {item.count}
                </span>
              </button>
            ))}
          </div>
        </SurfaceCard>

        <SurfaceCard className="p-5 space-y-3">
          <h2 className="font-display font-bold text-base flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-[#E11D48]" />
            {isAr ? 'نبض الاستطلاعات' : 'Active Polls'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAr
              ? `يوجد حالياً ${activePollsCount} استطلاع رأي نشط في مجتمع HATK.`
              : `${activePollsCount} interactive community polls currently open for voting.`}
          </p>
          <ActionButton
            size="sm"
            variant="secondary"
            className="w-full"
            onClick={() => setVoiceFilter('polls')}
          >
            {isAr ? 'تصفية الاستطلاعات فقط' : 'View Polls Only'}
          </ActionButton>
        </SurfaceCard>
      </aside>
    </div>
  );
};
