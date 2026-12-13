import React, { useEffect, useState } from 'react';
import {
  AtSign,
  BarChart2,
  CalendarClock,
  Clapperboard,
  Clock,
  Film,
  Hash,
  ImagePlus,
  Images,
  MapPin,
  MessageSquareText,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  compressImageFile,
  isVideoMediaUrl,
  readFileAsDataUrl,
  readVideoDuration,
} from '../lib/mediaUtils';
import { ComposerPostType, HatPost, Language } from '../types/hat';
import { ActionButton, BottomSheetDialog, ErrorBanner, SegmentedTabs } from './ui/HatPrimitives';

interface ComposerModalProps {
  open: boolean;
  lang: Language;
  quotePost?: HatPost | null;
  defaultType?: ComposerPostType;
  onClose: () => void;
  onPublished: () => void;
}

const QUICK_TAGS = ['#HATK', '#Tech', '#Design', '#Community'];
const MAX_REEL_DURATION_SEC = 120;

export const ComposerModal: React.FC<ComposerModalProps> = ({
  open,
  lang,
  quotePost,
  defaultType = 'text',
  onClose,
  onPublished,
}) => {
  const isAr = lang === 'ar';
  const [content, setContent] = useState('');
  const [postType, setPostType] = useState<ComposerPostType>(defaultType);
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [locationTag, setLocationTag] = useState('');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [expiresInMinutes, setExpiresInMinutes] = useState(0);
  const [scheduledFor, setScheduledFor] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setPostType(defaultType);
      setError('');
    }
  }, [open, defaultType]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const maxCount = postType === 'album' ? 6 : postType === 'photo' ? 1 : postType === 'video' || postType === 'moment' ? 1 : 4;
    const files = Array.from(e.target.files || []).slice(0, maxCount);
    e.target.value = '';
    setError('');

    for (const file of files) {
      if (file.type.startsWith('video/')) {
        const dur = await readVideoDuration(file);
        if (postType === 'moment' && dur !== null && dur > MAX_REEL_DURATION_SEC) {
          setError(
            isAr
              ? `مقطع الفيديو أطول من الحد المسموح للريلز (${Math.round(dur)} ثانية). الحد الأقصى الصارم هو 120 ثانية (دقيقتان).`
              : `This video is ${Math.round(dur)}s long. Reels have a strict maximum duration of 120 seconds (2 minutes). Use Regular Video for longer clips.`
          );
          continue;
        }
        setVideoDurationSec(dur !== null ? Math.round(dur) : null);
      }

      let dataUrl = '';
      if (file.type.startsWith('image/')) {
        dataUrl = await compressImageFile(file, 1600, 0.82);
      } else {
        dataUrl = await readFileAsDataUrl(file);
      }
      if (dataUrl) {
        if (postType === 'photo' || postType === 'video' || postType === 'moment') {
          setMediaUrls([dataUrl]);
        } else {
          setMediaUrls((prev) => [...prev, dataUrl].slice(0, 6));
        }
      }
    }
  };

  const insertToken = (token: string) => {
    setContent((prev) => {
      if (!prev) return `${token} `;
      const sep = prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' ';
      return `${prev}${sep}${token} `;
    });
  };

  const removeMedia = (idx: number) => {
    setMediaUrls((prev) => prev.filter((_, i) => i !== idx));
    if (mediaUrls.length <= 1) {
      setVideoDurationSec(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanedOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (postType === 'poll' && (!pollQuestion.trim() || cleanedOptions.length < 2)) {
      setError(
        isAr
          ? 'يرجى كتابة سؤال الاستطلاع وإضافة خيارين على الأقل.'
          : 'Please enter a poll question and at least two options.'
      );
      return;
    }

    if (
      postType === 'moment' &&
      videoDurationSec !== null &&
      videoDurationSec > MAX_REEL_DURATION_SEC
    ) {
      setError(
        isAr
          ? 'تجاوز الريل الحد الأقصى المسموح به وهو 120 ثانية.'
          : 'Reels cannot exceed the strict 120-second duration limit.'
      );
      return;
    }

    if (
      (postType === 'photo' || postType === 'album' || postType === 'video' || postType === 'moment') &&
      mediaUrls.length === 0
    ) {
      setError(
        isAr
          ? 'يرجى إرفاق ملف الصورة أو الفيديو المطلوب قبل النشر.'
          : 'Please attach the required photo or video before publishing.'
      );
      return;
    }

    if (!content.trim() && mediaUrls.length === 0 && !quotePost && postType !== 'poll') {
      setError(
        isAr
          ? 'اكتب نصاً أو أرفق صورة أو فيديو قبل النشر.'
          : 'Write something or attach a photo or video before publishing.'
      );
      return;
    }

    const resolvedPostType: HatPost['postType'] =
      postType === 'album' || (postType === 'photo' && mediaUrls.length > 1)
        ? 'album'
        : postType;

    setSubmitting(true);
    try {
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: quotePost
            ? `${content}\n\nQuoting @${quotePost.author.username}: "${quotePost.content.slice(0, 120)}"`
            : content,
          postType: resolvedPostType,
          mediaUrls,
          locationTag,
          pollQuestion: postType === 'poll' ? pollQuestion : '',
          pollOptions: postType === 'poll' ? cleanedOptions : [],
          isShortVideo: postType === 'moment',
          durationSeconds: videoDurationSec,
          quotePostId: quotePost?.id ?? null,
          expiresInMinutes,
          scheduledFor: scheduledFor || null,
        }),
      });
      setContent('');
      setMediaUrls([]);
      setVideoDurationSec(null);
      setLocationTag('');
      setPollQuestion('');
      setPollOptions(['', '']);
      setExpiresInMinutes(0);
      setScheduledFor('');
      setPostType('text');
      onPublished();
      onClose();
    } catch (err: any) {
      setError(
        err?.message ||
          (isAr ? 'تعذر نشر المحتوى. حاول مجدداً.' : 'Unable to publish post. Please try again.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isVideoUrl = (url: string) => isVideoMediaUrl(url);

  const acceptAttr =
    postType === 'photo' || postType === 'album'
      ? 'image/*'
      : postType === 'video' || postType === 'moment'
      ? 'video/*'
      : 'image/*,video/*';

  return (
    <BottomSheetDialog
      open={open}
      onClose={onClose}
      title={isAr ? 'إنشاء محتوى على HATK' : 'Create on HATK'}
      maxWidthClass="sm:max-w-xl"
    >
      <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
        {error && <ErrorBanner message={error} />}

        <SegmentedTabs
          value={postType}
          onChange={(id) => {
            setPostType(id as ComposerPostType);
            setError('');
          }}
          items={[
            { id: 'text', label: isAr ? 'نص' : 'Text', icon: MessageSquareText },
            { id: 'photo', label: isAr ? 'صورة' : 'Photo', icon: ImagePlus },
            { id: 'album', label: isAr ? 'ألبوم' : 'Album', icon: Images },
            { id: 'video', label: isAr ? 'فيديو' : 'Video', icon: Film },
            { id: 'moment', label: isAr ? 'ريل 120ث' : 'Reel ≤120s', icon: Clapperboard },
            { id: 'poll', label: isAr ? 'استطلاع' : 'Poll', icon: BarChart2 },
          ]}
        />

        <div className="space-y-2">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={4}
            placeholder={
              postType === 'moment'
                ? isAr
                  ? 'أضف وصفاً للريل (الحد الأقصى للفيديو 120 ثانية) مع #وسوم...'
                  : 'Write a caption for your Reel (max 120s video) with #hashtags...'
                : isAr
                ? 'اكتب ما تفكر فيه، أضف #وسوم أو @إشارات...'
                : 'Write your thoughts, add #hashtags, or @mention someone...'
            }
            className="w-full bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-2xl p-3.5 text-sm text-[#0B0C10] dark:text-[#F5F7FA] placeholder:text-slate-400 focus:outline-none focus:border-[#E11D48] transition-colors resize-none"
          />

          {/* Quick hashtag & mention insert bar */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => insertToken('#')}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <Hash className="w-3.5 h-3.5 text-[#E11D48]" />
                {isAr ? 'وسم' : 'Tag'}
              </button>
              <button
                type="button"
                onClick={() => insertToken('@')}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <AtSign className="w-3.5 h-3.5 text-slate-400" />
                {isAr ? 'إشارة' : 'Mention'}
              </button>
              {QUICK_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => insertToken(tag)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#F6F7FA] dark:bg-[#0C0D12] hover:text-[#E11D48] text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0 transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
              {content.length}/1000
            </span>
          </div>
        </div>

        {quotePost && (
          <div className="p-3.5 rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F6F7FA] dark:bg-[#0C0D12] text-xs space-y-1">
            <div className="font-semibold text-[#E11D48]">
              {isAr ? 'اقتباس من' : 'Quoting'} @{quotePost.author.username}
            </div>
            <p className="text-slate-600 dark:text-slate-300 line-clamp-2">
              {quotePost.content}
            </p>
          </div>
        )}

        {(postType === 'photo' ||
          postType === 'album' ||
          postType === 'video' ||
          postType === 'moment') && (
          <div className="space-y-3">
            <label className="flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-2xl border border-dashed border-[#E11D48]/45 bg-[#E11D48]/[0.05] hover:bg-[#E11D48]/[0.1] text-xs font-semibold text-[#E11D48] cursor-pointer transition-colors">
              <Upload className="w-4 h-4 shrink-0" />
              <span>
                {postType === 'moment'
                  ? isAr
                    ? 'اختر فيديو قصير للريل (الحد الأقصى الصارم 120 ثانية)'
                    : 'Choose short vertical video for Reel (strict max 120 seconds)'
                  : postType === 'video'
                  ? isAr
                    ? 'اختر فيديو عادي للمنشور'
                    : 'Choose regular video post'
                  : postType === 'album'
                  ? isAr
                    ? 'اختر صور الألبوم (حتى 6 صور)'
                    : 'Choose album photos (up to 6)'
                  : isAr
                  ? 'اختر صورة للمنشور'
                  : 'Choose photo'}
              </span>
              <input
                type="file"
                accept={acceptAttr}
                multiple={postType === 'album'}
                onChange={handleFileSelect}
                className="sr-only"
              />
            </label>

            {videoDurationSec !== null && (postType === 'moment' || postType === 'video') && (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between px-1">
                <span>
                  {isAr ? 'مدة الفيديو المحدد:' : 'Selected video duration:'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#E11D48]">
                  {videoDurationSec}s{postType === 'moment' ? ' / 120s' : ''}
                </span>
              </div>
            )}

            {mediaUrls.length > 0 && (
              <div
                className={`grid gap-2.5 ${
                  mediaUrls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {mediaUrls.map((u, idx) => (
                  <div
                    key={idx}
                    className="relative rounded-xl overflow-hidden border border-slate-900/[0.08] dark:border-white/[0.1] bg-[#F6F7FA] dark:bg-[#0C0D12]"
                  >
                    {isVideoUrl(u) ? (
                      <video
                        src={u}
                        controls
                        className="w-full h-40 object-cover bg-black"
                      />
                    ) : (
                      <img
                        src={u}
                        alt={`Upload preview ${idx + 1}`}
                        className="w-full h-40 object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => removeMedia(idx)}
                      aria-label={isAr ? 'إزالة الوسائط' : 'Remove media'}
                      className="absolute top-2 end-2 w-8 h-8 rounded-full bg-[#050507]/80 text-white flex items-center justify-center hover:bg-[#E11D48] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {postType === 'poll' && (
          <div className="space-y-2.5 border border-slate-900/[0.08] dark:border-white/[0.1] rounded-2xl p-3.5 bg-[#F6F7FA]/50 dark:bg-[#0C0D12]/60">
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder={isAr ? 'سؤال الاستطلاع' : 'Poll question'}
              className="w-full min-h-[42px] bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-xl px-3.5 py-2 text-sm text-[#0B0C10] dark:text-[#F5F7FA] focus:outline-none focus:border-[#E11D48]"
            />
            {pollOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const copy = [...pollOptions];
                    copy[idx] = e.target.value;
                    setPollOptions(copy);
                  }}
                  placeholder={`${isAr ? 'الخيار' : 'Option'} ${idx + 1}`}
                  className="flex-1 min-h-[40px] bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-xl px-3.5 py-2 text-sm text-[#0B0C10] dark:text-[#F5F7FA] focus:outline-none focus:border-[#E11D48]"
                />
                {pollOptions.length > 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label={isAr ? 'حذف الخيار' : 'Remove option'}
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
            {pollOptions.length < 4 && (
              <button
                type="button"
                onClick={() => setPollOptions([...pollOptions, ''])}
                className="min-h-[36px] px-2 text-xs text-[#E11D48] font-semibold hover:underline"
              >
                + {isAr ? 'إضافة خيار' : 'Add option'}
              </button>
            )}
          </div>
        )}

        {/* Location, Temporary Auto-Expire & Future Scheduling */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <label className="min-h-[42px] flex items-center gap-2 bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-xl px-3 py-2">
            <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={locationTag}
              onChange={(e) => setLocationTag(e.target.value)}
              placeholder={isAr ? 'الموقع' : 'Location'}
              className="w-full bg-transparent text-[#0B0C10] dark:text-[#F5F7FA] placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          <label className="min-h-[42px] flex items-center gap-2 bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-xl px-3 py-2">
            <Clock className="w-4 h-4 text-[#E11D48] shrink-0" />
            <select
              value={expiresInMinutes}
              onChange={(e) => setExpiresInMinutes(Number(e.target.value))}
              className="w-full bg-transparent text-[#0B0C10] dark:text-[#F5F7FA] focus:outline-none"
            >
              <option value={0}>{isAr ? 'دائم' : 'Permanent'}</option>
              <option value={60}>{isAr ? 'يختفي خلال ساعة' : 'Temporary · 1h'}</option>
              <option value={1440}>
                {isAr ? 'يختفي خلال 24 ساعة' : 'Temporary · 24h'}
              </option>
            </select>
          </label>

          <label className="min-h-[42px] flex items-center gap-2 bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-xl px-3 py-2">
            <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              title={isAr ? 'جدولة النشر مستقبلاً' : 'Future Publish Schedule'}
              className="w-full bg-transparent text-[#0B0C10] dark:text-[#F5F7FA] focus:outline-none text-[11px]"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#111426]/[0.06] dark:border-[#F4F5FA]/[0.06]">
          <ActionButton variant="secondary" onClick={onClose}>
            {isAr ? 'إلغاء' : 'Cancel'}
          </ActionButton>
          <ActionButton type="submit" disabled={submitting}>
            {submitting
              ? isAr
                ? 'جارٍ النشر...'
                : 'Publishing...'
              : isAr
              ? 'نشر الآن'
              : 'Publish'}
          </ActionButton>
        </div>
      </form>
    </BottomSheetDialog>
  );
};
