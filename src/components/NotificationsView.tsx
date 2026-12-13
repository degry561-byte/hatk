import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { HatNotification, HatUser, Language } from '../types/hat';
import { MediaAvatar } from './MediaAvatar';
import { formatRelativeTime } from './PostCard';
import {
  ActionButton,
  EmptyState,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface NotificationsViewProps {
  currentUser: HatUser | null;
  notifications: HatNotification[];
  lang: Language;
  onRefresh: () => void;
  onRequireAuth: () => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUser,
  notifications,
  lang,
  onRefresh,
  onRequireAuth,
}) => {
  const [category, setCategory] = useState<'all' | 'unread' | 'social' | 'messages'>('all');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (category === 'unread') return !n.isRead;
      if (category === 'social') {
        return ['like', 'spark', 'insight', 'comment', 'follow', 'reply'].includes(n.type);
      }
      if (category === 'messages') {
        return ['message', 'space', 'call'].includes(n.type);
      }
      return true;
    });
  }, [notifications, category]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  if (!currentUser) {
    return (
      <EmptyState
        icon={Bell}
        title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
        description={
          lang === 'ar'
            ? 'سجّل الدخول لمتابعة التفاعلات والمتابعات والرسائل الجديدة.'
            : 'Sign in to view your replies, reactions, new followers, and live alerts.'
        }
        action={
          <ActionButton onClick={onRequireAuth}>
            {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in with Google'}
          </ActionButton>
        }
      />
    );
  }

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-[#111426]/[0.07] dark:border-white/[0.08] space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
            {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
          </h2>
          {unreadCount > 0 && (
            <ActionButton
              size="sm"
              variant="ghost"
              onClick={async () => {
                await apiFetch('/api/notifications/read-all', { method: 'POST' });
                onRefresh();
              }}
            >
              <CheckCheck className="w-4 h-4 text-[#725CFF]" />
              <span className="text-[#725CFF]">
                {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
              </span>
            </ActionButton>
          )}
        </div>

        <SegmentedTabs
          value={category}
          onChange={(id) => setCategory(id as any)}
          items={[
            { id: 'all', label: lang === 'ar' ? 'الكل' : 'All', count: notifications.length },
            { id: 'unread', label: lang === 'ar' ? 'غير مقروء' : 'Unread', count: unreadCount },
            { id: 'social', label: lang === 'ar' ? 'التفاعلات' : 'Activity' },
            { id: 'messages', label: lang === 'ar' ? 'الرسائل' : 'Messages' },
          ]}
        />
      </div>

      <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.06]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {lang === 'ar' ? 'لا توجد إشعارات في هذا التصنيف.' : 'You are all caught up.'}
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-center justify-between gap-3 transition-colors ${
                !n.isRead ? 'bg-[#725CFF]/[0.05]' : ''
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <MediaAvatar
                  src={n.actor?.avatarUrl}
                  name={n.actor?.displayName || 'HAT'}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm text-[#111426] dark:text-[#F4F5FA] leading-snug">
                    {n.message}
                  </p>
                  <span className="text-xs text-slate-400 tabular-nums mt-0.5 inline-block">
                    {formatRelativeTime(n.createdAt, lang)}
                  </span>
                </div>
              </div>
              {!n.isRead && (
                <span className="text-[11px] font-semibold text-[#725CFF] shrink-0">
                  {lang === 'ar' ? 'جديد' : 'New'}
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </SurfaceCard>
  );
};
