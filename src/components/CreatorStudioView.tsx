import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Eye,
  Heart,
  MessageCircle,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { CreatorStudioAnalytics, Language } from '../types/hat';
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SurfaceCard,
} from './ui/HatPrimitives';

interface CreatorStudioViewProps {
  lang: Language;
  onBackToProfile: () => void;
}

export const CreatorStudioView: React.FC<CreatorStudioViewProps> = ({
  lang,
  onBackToProfile,
}) => {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const [data, setData] = useState<CreatorStudioAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadAnalytics = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<CreatorStudioAnalytics>('/api/creator-studio');
      setData(res);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          (isAr ? 'تعذر تحميل تحليلات استوديو المبدع.' : 'Failed to load Creator Studio analytics.')
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  const maxDailyViews = Math.max(
    1,
    ...(data?.weeklySeries.map((d) => d.views) || [1])
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <SurfaceCard className="p-4 sm:p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToProfile}
            aria-label={isAr ? 'العودة للملف الشخصي' : 'Back to profile'}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#F4F5FA] dark:bg-[#111426] flex items-center justify-center text-[#111426] dark:text-[#F4F5FA] hover:text-[#725CFF] transition-colors shrink-0"
          >
            <BackIcon className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-lg sm:text-xl text-[#111426] dark:text-[#F4F5FA] truncate">
              {isAr ? 'استوديو المبدع والتحليلات' : 'HATK Creator Studio'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {isAr
                ? 'أداء المنشورات، نمو المتابعين، ومعدلات التفاعل الحقيقية'
                : 'Real-time post reach, follower growth, and audience engagement metrics'}
            </p>
          </div>
        </div>
        <ActionButton size="sm" variant="secondary" onClick={loadAnalytics}>
          {isAr ? 'تحديث' : 'Refresh'}
        </ActionButton>
      </SurfaceCard>

      {errorMsg && (
        <ErrorBanner
          message={errorMsg}
          onRetry={loadAnalytics}
          retryLabel={isAr ? 'إعادة المحاولة' : 'Retry'}
        />
      )}

      {loading && !data ? (
        <LoadingSkeleton rows={3} />
      ) : !data ? null : (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <SurfaceCard className="p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'إجمالي المشاهدات' : 'Total Views'}</span>
                <Eye className="w-4 h-4 text-[#725CFF]" />
              </div>
              <div className="font-display font-bold text-2xl tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {data.summary.totalViews.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {data.summary.weeklyViews} {isAr ? 'آخر 7 أيام' : 'last 7d'} ·{' '}
                {data.summary.monthlyViews} {isAr ? 'آخر 30 يوم' : '30d'}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'معدل التفاعل' : 'Engagement Rate'}</span>
                <TrendingUp className="w-4 h-4 text-[#29D3C2]" />
              </div>
              <div className="font-display font-bold text-2xl tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {data.summary.engagementRate}%
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {data.summary.totalReactions} {isAr ? 'تفاعل' : 'reactions'} ·{' '}
                {data.summary.totalComments} {isAr ? 'تعليق' : 'comments'}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'نمو المتابعين' : 'Followers Growth'}</span>
                <UserPlus className="w-4 h-4 text-[#725CFF]" />
              </div>
              <div className="font-display font-bold text-2xl tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {data.summary.followersCount.toLocaleString()}
              </div>
              <div className="text-[11px] text-[#29D3C2] font-medium tabular-nums">
                +{data.summary.weeklyNewFollowers} {isAr ? 'هذا الأسبوع' : 'this week'} · +
                {data.summary.monthlyNewFollowers} {isAr ? 'شهرياً' : '30d'}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'المنشورات المنشورة' : 'Published Posts'}</span>
                <BarChart3 className="w-4 h-4 text-[#29D3C2]" />
              </div>
              <div className="font-display font-bold text-2xl tabular-nums text-[#111426] dark:text-[#F4F5FA]">
                {data.summary.totalPosts}
              </div>
              <div className="text-[11px] text-slate-500">
                {isAr ? 'عبر الرئيسية وصوت وريلز' : 'Across Home, Voice & Reels'}
              </div>
            </SurfaceCard>
          </div>

          {/* 7-Day Views & Followers Trend */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                {isAr ? 'أداء آخر 7 أيام' : '7-Day Reach & Follower Activity'}
              </h2>
              <div className="flex items-center gap-4 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#725CFF]" />
                  {isAr ? 'المشاهدات' : 'Views'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#29D3C2]" />
                  {isAr ? 'متابعون جدد' : 'New Followers'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2 items-end h-40 pt-4 border-b border-[#111426]/[0.07] dark:border-white/[0.08] pb-2">
              {data.weeklySeries.map((day) => {
                const viewHeightPct = Math.max(8, Math.round((day.views / maxDailyViews) * 100));
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">
                      {day.views}
                    </span>
                    <div className="w-full max-w-[34px] flex items-end justify-center gap-1 h-24">
                      <div
                        className="flex-1 rounded-t-md bg-[#725CFF] transition-all duration-300"
                        style={{ height: `${day.views === 0 ? 4 : viewHeightPct}%` }}
                        title={`${day.date}: ${day.views} views`}
                      />
                      {day.newFollowers > 0 && (
                        <div
                          className="w-2 rounded-t-md bg-[#29D3C2]"
                          style={{ height: `${Math.min(100, day.newFollowers * 20)}%` }}
                          title={`+${day.newFollowers} followers`}
                        />
                      )}
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400">
                      {day.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </SurfaceCard>

          {/* Content Breakdown & Top Content */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 w-full min-w-0">
            <SurfaceCard className="min-w-0 w-full lg:col-span-5 p-5 space-y-3">
              <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                {isAr ? 'التوزيع حسب نوع المحتوى' : 'Performance by Format'}
              </h2>
              <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                {data.breakdownByType.map((row) => (
                  <div key={row.type} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-semibold text-[#111426] dark:text-[#F4F5FA]">
                        {row.type}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {row.count} {isAr ? 'منشور' : 'posts'}
                      </div>
                    </div>
                    <div className="text-end tabular-nums text-xs space-y-0.5">
                      <div className="font-semibold text-[#725CFF] font-mono">
                        {row.views} {isAr ? 'مشاهدة' : 'views'}
                      </div>
                      <div className="text-slate-500 font-mono">
                        {row.engagements} {isAr ? 'تفاعل' : 'engagements'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard className="min-w-0 w-full lg:col-span-7 p-5 space-y-3">
              <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                {isAr ? 'أفضل المنشورات أداءً' : 'Top Performing Content'}
              </h2>
              {data.topPosts.length === 0 ? (
                <EmptyState
                  icon={BarChart3}
                  title={isAr ? 'لا توجد منشورات بعد' : 'No published content yet'}
                  description={
                    isAr
                      ? 'ابدأ بنشر الصور أو الريلز أو الآراء لعرض إحصاءاتها هنا.'
                      : 'Publish photos, Voice opinions, or Reels to track performance here.'
                  }
                />
              ) : (
                <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                  {data.topPosts.map((post) => (
                    <div key={post.id} className="py-3 flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs text-slate-500">
                          {post.isShortVideo || post.postType === 'moment'
                            ? 'Reel'
                            : post.postType === 'text' || post.postType === 'poll'
                            ? 'Voice'
                            : 'Home Media'}{' '}
                          · {new Date(post.createdAt).toLocaleDateString()}
                        </div>
                        <p className="text-sm text-[#111426] dark:text-[#F4F5FA] line-clamp-2">
                          {post.content || (isAr ? 'منشور وسائط' : 'Media post')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-500 shrink-0 pt-1">
                        <span className="inline-flex items-center gap-1 text-[#725CFF] font-semibold">
                          <Eye className="w-3.5 h-3.5" />
                          {post.viewsCount || 0}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Heart className="w-3.5 h-3.5" />
                          {post.reactionCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle className="w-3.5 h-3.5" />
                          {post.commentCount}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
        </>
      )}
    </div>
  );
};
