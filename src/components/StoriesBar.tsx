import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Film,
  ImagePlus,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import {
  compressImageFile,
  isVideoMediaUrl,
  readFileAsDataUrl,
  readVideoDuration,
} from '../lib/mediaUtils';
import { HatStory, HatUser, Language } from '../types/hat';
import { MediaAvatar, ResilientMediaImage, VerifiedBadge } from './MediaAvatar';
import { ActionButton, BottomSheetDialog, ErrorBanner } from './ui/HatPrimitives';

interface StoriesBarProps {
  stories: HatStory[];
  currentUser: HatUser | null;
  lang: Language;
  onRefresh: () => void;
  onRequireAuth: () => void;
  onOpenProfile?: (userId: number) => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentUser,
  lang,
  onRefresh,
  onRequireAuth,
  onOpenProfile,
}) => {
  const isAr = lang === 'ar';
  const [activeStory, setActiveStory] = useState<HatStory | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'text'>('photo');
  const [textOverlay, setTextOverlay] = useState('');
  const [caption, setCaption] = useState('');
  const [audience, setAudience] = useState<'public' | 'close_friends'>('public');
  const [replyText, setReplyText] = useState('');
  const [replyNotice, setReplyNotice] = useState('');
  const [storyError, setStoryError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const openStory = async (story: HatStory) => {
    setActiveStory(story);
    setReplyText('');
    setReplyNotice('');
    setViewersOpen(false);
    if (currentUser) {
      try {
        await apiFetch(`/api/stories/${story.id}/view`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
      } catch {
        // non-blocking view tracking
      }
    }
  };

  const handleReactStory = async (reaction: string) => {
    if (!activeStory) return;
    if (!currentUser) return onRequireAuth();
    try {
      await apiFetch(`/api/stories/${activeStory.id}/view`, {
        method: 'POST',
        body: JSON.stringify({ reaction }),
      });
      setReplyNotice(isAr ? `تم إرسال تفاعل ${reaction}` : `Sent ${reaction}`);
      setTimeout(() => setReplyNotice(''), 2000);
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleSendStoryReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStory) return;
    if (!currentUser) return onRequireAuth();
    const trimmed = replyText.trim();
    if (!trimmed) {
      await handleReactStory('❤️');
      return;
    }
    try {
      await apiFetch(`/api/stories/${activeStory.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: trimmed }),
      });
      setReplyText('');
      setReplyNotice(
        isAr ? 'تم إرسال ردك إلى الرسائل الخاصة' : 'Reply sent to Direct Messages'
      );
      setTimeout(() => setReplyNotice(''), 2500);
      onRefresh();
    } catch (err: any) {
      setReplyNotice(err?.message || (isAr ? 'تعذر إرسال الرد' : 'Failed to send reply'));
    }
  };

  const handleDeleteStory = async (storyId: number) => {
    if (!currentUser) return onRequireAuth();
    setDeletingId(storyId);
    try {
      await apiFetch(`/api/stories/${storyId}`, { method: 'DELETE' });
      setActiveStory(null);
      setViewersOpen(false);
      onRefresh();
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStoryError('');

    if (file.type.startsWith('video/')) {
      const duration = await readVideoDuration(file);
      if (duration !== null && duration > 60) {
        setStoryError(
          isAr
            ? `مدة فيديو القصة ${Math.round(duration)} ثانية. الحد الأقصى للقصص 60 ثانية.`
            : `Story videos are limited to 60 seconds (selected: ${Math.round(duration)}s).`
        );
        return;
      }
      const dataUrl = await readFileAsDataUrl(file);
      setMediaUrl(dataUrl);
      setMediaType('video');
    } else {
      const compressed = await compressImageFile(file, 1440, 0.82);
      setMediaUrl(compressed);
      setMediaType('photo');
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    setStoryError('');
    if (!mediaUrl && !textOverlay.trim() && !caption.trim()) {
      setStoryError(
        isAr
          ? 'اختر صورة أو فيديو أو أضف نصاً للقصة.'
          : 'Attach a photo/video or enter story text.'
      );
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl,
          mediaType: mediaUrl ? mediaType : 'text',
          textOverlay,
          caption,
          audience,
          isFeatured: true,
        }),
      });
      setCreateOpen(false);
      setMediaUrl('');
      setMediaType('photo');
      setTextOverlay('');
      setCaption('');
      onRefresh();
    } catch (err: any) {
      setStoryError(err?.message || (isAr ? 'تعذر نشر القصة.' : 'Failed to publish story.'));
    } finally {
      setSubmitting(false);
    }
  };

  const activeIsOwner = Boolean(currentUser && activeStory?.authorId === currentUser.id);
  const activeIsVideo = Boolean(
    activeStory && (activeStory.mediaType === 'video' || isVideoMediaUrl(activeStory.mediaUrl))
  );

  return (
    <>
      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-0.5">
        {/* Add Story Action */}
        <button
          type="button"
          onClick={() => {
            if (!currentUser) return onRequireAuth();
            setStoryError('');
            setCreateOpen(true);
          }}
          className="shrink-0 w-[72px] flex flex-col items-center gap-1.5 group active:scale-[0.96] transition-transform"
        >
          <div className="relative w-16 h-16 rounded-full border-2 border-dashed border-[#E11D48]/55 bg-[#E11D48]/[0.08] dark:bg-[#E11D48]/15 flex items-center justify-center text-[#E11D48] group-hover:bg-[#E11D48]/20 transition-colors">
            <Plus className="w-6 h-6" />
          </div>
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full text-center">
            {isAr ? 'قصتي' : 'Your Story'}
          </span>
        </button>

        {stories.map((story) => {
          const isVid = story.mediaType === 'video' || isVideoMediaUrl(story.mediaUrl);
          return (
            <button
              key={story.id}
              type="button"
              onClick={() => openStory(story)}
              className="shrink-0 w-[72px] flex flex-col items-center gap-1.5 group active:scale-[0.96] transition-transform"
            >
              <div className="relative w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-[#E11D48] via-[#FF2A4D] to-[#CBD5E1]">
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#050507] p-[2px]">
                  {story.mediaUrl ? (
                    isVid ? (
                      <div className="relative w-full h-full rounded-full overflow-hidden bg-[#050507]">
                        <video
                          src={resolveMediaUrl(story.mediaUrl)}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <Film className="w-4 h-4 text-white" />
                        </div>
                      </div>
                    ) : (
                      <ResilientMediaImage
                        src={story.mediaUrl}
                        alt={story.author.displayName}
                        className="w-full h-full rounded-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    )
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#111216] text-white text-[10px] p-1.5 flex items-center justify-center text-center font-medium leading-tight">
                      {story.textOverlay || story.caption}
                    </div>
                  )}
                </div>
              </div>
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate w-full text-center">
                {story.author.displayName.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Full-Screen Story Viewer */}
      {activeStory && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveStory(null);
          }}
          className="fixed inset-0 z-50 bg-[#050507]/95 backdrop-blur-md flex items-center justify-center sm:p-4"
        >
          <div className="relative w-full h-full sm:h-auto sm:max-w-sm sm:aspect-[9/16] sm:rounded-3xl overflow-hidden bg-[#050507] sm:border sm:border-white/15 flex flex-col justify-between pt-safe pb-safe">
            {activeStory.mediaUrl ? (
              activeIsVideo ? (
                <video
                  src={resolveMediaUrl(activeStory.mediaUrl)}
                  autoPlay
                  loop
                  playsInline
                  controls
                  className="absolute inset-0 w-full h-full object-cover bg-black"
                />
              ) : (
                <ResilientMediaImage
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || 'Story'}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#9F1239] via-[#1A0910] to-[#050507]" />
            )}

            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/65 pointer-events-none" />

            {/* Top Progress + Author Bar */}
            <div className="relative z-10 p-4 space-y-3 text-white">
              <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                <div className="h-full w-full bg-white rounded-full" />
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenProfile) {
                      setActiveStory(null);
                      onOpenProfile(activeStory.author.id);
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-start"
                >
                  <MediaAvatar
                    src={activeStory.author.avatarUrl}
                    name={activeStory.author.displayName}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold flex items-center gap-1 truncate">
                      <span className="truncate">{activeStory.author.displayName}</span>
                      <VerifiedBadge verified={activeStory.author.isVerified} />
                    </div>
                    <div className="text-[11px] text-white/75">
                      {activeStory.audience === 'close_friends'
                        ? isAr
                          ? 'الأصدقاء المقربون'
                          : 'Close Friends'
                        : isAr
                        ? 'قصة 24 ساعة'
                        : '24h Story'}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeIsOwner && (
                    <button
                      type="button"
                      onClick={() => handleDeleteStory(activeStory.id)}
                      disabled={deletingId === activeStory.id}
                      aria-label={isAr ? 'حذف القصة' : 'Delete story'}
                      className="min-w-[44px] min-h-[44px] rounded-full bg-rose-500/80 hover:bg-rose-500 flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveStory(null)}
                    aria-label="Close story"
                    className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 flex items-center justify-center hover:bg-white/25 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Overlay Text */}
            {activeStory.textOverlay && (
              <div className="relative z-10 px-6 text-center pointer-events-none">
                <span className="inline-block bg-black/50 backdrop-blur-md text-white px-4 py-2.5 rounded-2xl text-base font-semibold">
                  {activeStory.textOverlay}
                </span>
              </div>
            )}

            {/* Bottom Controls */}
            <div className="relative z-10 p-4 space-y-3 text-white">
              {activeStory.caption && (
                <p className="text-sm text-white/95 leading-relaxed">{activeStory.caption}</p>
              )}

              {replyNotice && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-400 bg-black/65 backdrop-blur-md px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{replyNotice}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-white/85">
                {activeIsOwner ? (
                  <button
                    type="button"
                    onClick={() => setViewersOpen(true)}
                    className="min-h-[36px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 inline-flex items-center gap-1.5 tabular-nums font-medium transition-colors"
                  >
                    <Eye className="w-4 h-4 text-[#E11D48]" />
                    <span>
                      {activeStory.viewCount} {isAr ? 'مشاهدة · عرض القائمة' : 'views · View list'}
                    </span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Eye className="w-4 h-4" />
                    {activeStory.viewCount} {isAr ? 'مشاهدة' : 'views'}
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  {['❤️', '✨', '🔥'].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleReactStory(emoji)}
                      className="min-w-[40px] min-h-[40px] rounded-full bg-white/15 hover:bg-white/30 active:scale-95 flex items-center justify-center transition-all"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSendStoryReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={isAr ? 'أرسل رداً إلى رسائل الكاتب...' : 'Reply via Direct Message...'}
                  className="flex-1 min-h-[44px] bg-white/15 border border-white/20 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-white/60 focus:outline-none focus:border-[#E11D48]"
                />
                <button
                  type="submit"
                  aria-label="Send story reply"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-gradient-to-r from-[#EF4444] to-[#E11D48] flex items-center justify-center active:scale-95 transition-all"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Story Viewers List Sheet (Author Only) */}
      <BottomSheetDialog
        open={viewersOpen && Boolean(activeStory)}
        onClose={() => setViewersOpen(false)}
        title={isAr ? 'مشاهدو القصة' : 'Story Viewers'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-4">
          {!activeStory?.viewers || activeStory.viewers.length === 0 ? (
            <div className="py-8 text-center space-y-2 text-slate-500">
              <Users className="w-7 h-7 mx-auto opacity-60" />
              <p className="text-xs">
                {isAr ? 'لا توجد مشاهدات مسجلة حتى الآن.' : 'No viewers recorded yet.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/10">
              {activeStory.viewers.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    if (onOpenProfile) {
                      setViewersOpen(false);
                      setActiveStory(null);
                      onOpenProfile(v.id);
                    }
                  }}
                  className="w-full min-h-[54px] py-2.5 flex items-center justify-between gap-3 text-start"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MediaAvatar src={v.avatarUrl} name={v.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{v.displayName}</div>
                      <div className="text-xs text-slate-500 truncate">@{v.username}</div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 shrink-0 flex items-center gap-2">
                    {v.reaction && <span className="text-base">{v.reaction}</span>}
                    <span className="tabular-nums font-mono">
                      {new Date(v.viewedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </BottomSheetDialog>

      {/* Create Story Bottom Sheet */}
      <BottomSheetDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isAr ? 'نشر قصة (24 ساعة)' : 'Publish 24h Story'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateStory} className="p-5 space-y-4">
          {storyError && <ErrorBanner message={storyError} />}

          <label className="block border border-dashed border-[#E11D48]/45 bg-[#E11D48]/[0.05] rounded-2xl p-4 text-center cursor-pointer hover:bg-[#E11D48]/[0.1] transition-colors">
            {mediaUrl ? (
              mediaType === 'video' || isVideoMediaUrl(mediaUrl) ? (
                <video
                  src={mediaUrl}
                  controls
                  playsInline
                  className="w-full h-44 object-cover rounded-xl bg-black"
                />
              ) : (
                <img
                  src={mediaUrl}
                  alt="Story preview"
                  className="w-full h-44 object-cover rounded-xl"
                />
              )
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <ImagePlus className="w-6 h-6 text-[#E11D48]" />
                <span className="font-semibold">
                  {isAr
                    ? 'اختر صورة أو فيديو للقصة (≤ 60 ثانية)'
                    : 'Upload story photo or video (≤ 60s)'}
                </span>
              </div>
            )}
            <input
              type="file"
              accept="image/*,video/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>

          {mediaUrl && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setMediaUrl('');
                  setMediaType('photo');
                }}
                className="text-xs font-semibold text-rose-500 hover:underline"
              >
                {isAr ? 'إزالة الوسائط' : 'Remove media'}
              </button>
            </div>
          )}

          <input
            type="text"
            value={textOverlay}
            onChange={(e) => setTextOverlay(e.target.value)}
            placeholder={isAr ? 'نص بارز على القصة' : 'Text overlay sticker'}
            className="w-full min-h-[44px] bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#E11D48]"
          />

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={isAr ? 'وصف مختصر' : 'Caption'}
            className="w-full min-h-[44px] bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#E11D48]"
          />

          <div className="grid grid-cols-2 gap-2">
            {(['public', 'close_friends'] as const).map((aud) => (
              <button
                key={aud}
                type="button"
                onClick={() => setAudience(aud)}
                className={`min-h-[42px] rounded-xl text-xs font-semibold border transition-colors ${
                  audience === aud
                    ? 'border-[#E11D48] bg-[#E11D48]/12 text-[#E11D48]'
                    : 'border-slate-900/[0.08] dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                {aud === 'public'
                  ? isAr
                    ? 'عام للجميع'
                    : 'Public Followers'
                  : isAr
                  ? 'الأصدقاء المقربون'
                  : 'Close Friends'}
              </button>
            ))}
          </div>

          <ActionButton
            type="submit"
            disabled={submitting}
            className="w-full"
          >
            <Sparkles className="w-4 h-4" />
            {submitting
              ? isAr
                ? 'جارٍ النشر...'
                : 'Publishing...'
              : isAr
              ? 'نشر القصة'
              : 'Publish Story'}
          </ActionButton>
        </form>
      </BottomSheetDialog>
    </>
  );
};
