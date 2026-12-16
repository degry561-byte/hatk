import React, { useEffect, useRef, useState } from 'react';
import {
  AtSign,
  BarChart2,
  CalendarClock,
  Camera,
  ChevronDown,
  Clapperboard,
  Clock,
  FileText,
  Globe,
  Hash,
  Image as ImageIcon,
  LocateFixed,
  MapPin,
  Megaphone,
  MessageSquare,
  Music,
  PlusCircle,
  Send,
  Smile,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  compressImageFile,
  isVideoMediaUrl,
  readFileAsDataUrl,
  readVideoDuration,
} from '../lib/mediaUtils';
import { ComposerPostType, HatChannel, HatPost, HatUser, Language } from '../types/hat';
import { CameraCaptureModal } from './CameraCaptureModal';
import { HatkWordmark } from './HatLogo';
import { MediaAvatar, VerifiedBadge } from './MediaAvatar';
import { ErrorBanner } from './ui/HatPrimitives';

interface ComposerModalProps {
  open: boolean;
  lang: Language;
  currentUser?: HatUser | null;
  quotePost?: HatPost | null;
  defaultType?: ComposerPostType;
  initialOpenCamera?: boolean;
  onClose: () => void;
  onPublished: () => void;
}

const MAX_REEL_DURATION_SEC = 120;
const QUICK_EMOJIS = ['🔥', '❤️', '👏', '✨', '🚀', '😂', '😍', '💯', '🎬', '📸', '🎵', '💬'];
const QUICK_TAGS = ['#HATK', '#Tech', '#Design', '#Community'];

interface ToggleRowProps {
  enabled: boolean;
  onToggle: () => void;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
}

const ComposerToggleRow: React.FC<ToggleRowProps> = ({
  enabled,
  onToggle,
  icon: Icon,
  title,
  subtitle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={enabled}
    onClick={onToggle}
    className="w-full min-h-[54px] px-4 py-2.5 rounded-2xl bg-[#13141A] border border-white/[0.08] hover:border-white/[0.15] flex items-center justify-between gap-3 transition-colors text-start"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
          enabled
            ? 'bg-[#E11D48]/15 border-[#E11D48]/40 text-[#E11D48]'
            : 'bg-white/[0.05] border-white/[0.08] text-slate-300'
        }`}
      >
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <div className="text-xs sm:text-sm font-bold text-white truncate">{title}</div>
        {subtitle && (
          <div className="text-[11px] text-slate-400 truncate">{subtitle}</div>
        )}
      </div>
    </div>

    <span
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
        enabled ? 'bg-[#E11D48] shadow-[0_0_12px_rgba(225,29,72,0.45)]' : 'bg-[#2A2C36]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
          enabled ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'
        }`}
      />
    </span>
  </button>
);

export const ComposerModal: React.FC<ComposerModalProps> = ({
  open,
  lang,
  currentUser,
  quotePost,
  defaultType = 'text',
  initialOpenCamera = false,
  onClose,
  onPublished,
}) => {
  const isAr = lang === 'ar';
  const [content, setContent] = useState('');
  const [postType, setPostType] = useState<ComposerPostType>(defaultType);
  const [audience, setAudience] = useState<'public' | 'followers' | 'temp24h'>('public');
  const [audienceMenuOpen, setAudienceMenuOpen] = useState(false);

  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [locationTag, setLocationTag] = useState('');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [expiresInMinutes, setExpiresInMinutes] = useState(0);
  const [scheduledFor, setScheduledFor] = useState('');

  // Feature toggles matching mockup
  const [addToStory, setAddToStory] = useState(false);
  const [geoLocationEnabled, setGeoLocationEnabled] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [shareToChannels, setShareToChannels] = useState(false);

  // Owned channels for cross-posting
  const [ownedChannels, setOwnedChannels] = useState<HatChannel[]>([]);
  const [selectedChannelIds, setSelectedChannelIds] = useState<number[]>([]);

  // Sub-panels
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [filePanelOpen, setFilePanelOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const reelInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setPostType(defaultType);
      setError('');
      setEmojiOpen(false);
      setAudienceMenuOpen(false);
      if (initialOpenCamera) {
        setCameraOpen(true);
      }
      if (currentUser) {
        apiFetch<{ channels?: HatChannel[] }>('/api/channels')
          .then((res) => {
            const mine = (res?.channels || []).filter((c) => c.ownerId === currentUser.id);
            setOwnedChannels(mine);
            if (mine.length > 0 && selectedChannelIds.length === 0) {
              setSelectedChannelIds([mine[0].id]);
            }
          })
          .catch(() => {});
      }
    }
  }, [open, defaultType, initialOpenCamera, currentUser?.id]);

  useEffect(() => {
    if (audience === 'temp24h' && expiresInMinutes === 0) {
      setExpiresInMinutes(1440);
    } else if (audience !== 'temp24h' && expiresInMinutes === 1440) {
      setExpiresInMinutes(0);
    }
  }, [audience]);

  if (!open) return null;

  const handleFilesSelected = async (
    filesList: FileList | null,
    targetType: ComposerPostType
  ) => {
    const maxCount = targetType === 'album' || targetType === 'photo' ? 6 : 1;
    const files = Array.from(filesList || []).slice(0, maxCount);
    setError('');
    if (files.length === 0) return;

    const collected: string[] = [];
    for (const file of files) {
      if (file.type.startsWith('video/')) {
        const dur = await readVideoDuration(file);
        if (targetType === 'moment' && dur !== null && dur > MAX_REEL_DURATION_SEC) {
          setError(
            isAr
              ? `مقطع الفيديو أطول من الحد المسموح للريلز (${Math.round(dur)} ثانية). الحد الأقصى الصارم هو 120 ثانية (دقيقتان).`
              : `This video is ${Math.round(dur)}s long. Reels have a strict max duration of 120s.`
          );
          continue;
        }
        setVideoDurationSec(dur !== null ? Math.round(dur) : null);
        const dataUrl = await readFileAsDataUrl(file);
        if (dataUrl) collected.push(dataUrl);
      } else if (file.type.startsWith('image/')) {
        const dataUrl = await compressImageFile(file, 1600, 0.84);
        if (dataUrl) collected.push(dataUrl);
      } else {
        const dataUrl = await readFileAsDataUrl(file);
        if (dataUrl) collected.push(dataUrl);
      }
    }

    if (collected.length > 0) {
      if (targetType === 'video' || targetType === 'moment') {
        setPostType(targetType);
        setMediaUrls([collected[0]]);
      } else {
        setMediaUrls((prev) => {
          const merged = [...prev, ...collected].slice(0, 6);
          setPostType(merged.length > 1 ? 'album' : 'photo');
          return merged;
        });
      }
    }
  };

  const handleAudioSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl) {
      setAudioPreviewUrl(dataUrl);
      if (postType === 'text') setPostType('text');
    }
  };

  const handleCameraCaptured = async (result: {
    dataUrl: string;
    kind: 'photo' | 'video';
    durationSec?: number;
  }) => {
    setError('');
    if (result.kind === 'photo') {
      setMediaUrls((prev) => {
        const merged = [...prev, result.dataUrl].slice(0, 6);
        setPostType(merged.length > 1 ? 'album' : 'photo');
        return merged;
      });
    } else {
      const dur = result.durationSec ?? null;
      setVideoDurationSec(dur);
      setMediaUrls([result.dataUrl]);
      setPostType(dur !== null && dur <= MAX_REEL_DURATION_SEC ? 'moment' : 'video');
    }
  };

  const handleDetectGpsLocation = () => {
    if (!navigator.geolocation) {
      setGeoLocationEnabled(true);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const coords = `${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`;
        setLocationTag(isAr ? `موقعي (${coords})` : `Location (${coords})`);
        setGeoLocationEnabled(true);
      },
      () => {
        setLocatingGps(false);
        setGeoLocationEnabled(true);
      },
      { timeout: 6000 }
    );
  };

  const insertToken = (token: string) => {
    setContent((prev) => {
      if (!prev) return `${token}`;
      const sep = prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' ';
      return `${prev}${sep}${token}`;
    });
  };

  const removeMedia = (idx: number) => {
    const remaining = mediaUrls.filter((_, i) => i !== idx);
    setMediaUrls(remaining);
    if (remaining.length === 0) {
      setVideoDurationSec(null);
      if (postType === 'photo' || postType === 'album' || postType === 'video' || postType === 'moment') {
        setPostType('text');
      }
    } else if (remaining.length === 1 && postType === 'album') {
      setPostType('photo');
    }
  };

  const resetComposer = () => {
    setContent('');
    setMediaUrls([]);
    setAudioPreviewUrl('');
    setVideoDurationSec(null);
    setLocationTag('');
    setPollQuestion('');
    setPollOptions(['', '']);
    setExpiresInMinutes(0);
    setScheduledFor('');
    setAudience('public');
    setAddToStory(false);
    setGeoLocationEnabled(false);
    setAllowComments(true);
    setShareToChannels(false);
    setFilePanelOpen(false);
    setEmojiOpen(false);
    setPostType('text');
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

    const allAttachedMedia = audioPreviewUrl
      ? [...mediaUrls, audioPreviewUrl].slice(0, 6)
      : mediaUrls;

    if (
      (postType === 'photo' || postType === 'album' || postType === 'video' || postType === 'moment') &&
      allAttachedMedia.length === 0
    ) {
      setError(
        isAr
          ? 'يرجى اختيار صورة أو فيديو أو الالتقاط بالكاميرا قبل النشر.'
          : 'Please attach or capture a photo or video before publishing.'
      );
      return;
    }

    if (!content.trim() && allAttachedMedia.length === 0 && !quotePost && postType !== 'poll') {
      setError(
        isAr
          ? 'اكتب شيئاً أو أرفق صورة أو فيديو أو استطلاع قبل النشر.'
          : 'Write something or attach media before publishing.'
      );
      return;
    }

    const resolvedPostType: HatPost['postType'] =
      postType === 'album' || (postType === 'photo' && mediaUrls.length > 1)
        ? 'album'
        : postType;

    setSubmitting(true);
    try {
      const finalContent = quotePost
        ? `${content}\n\nQuoting @${quotePost.author.username}: "${quotePost.content.slice(0, 120)}"`
        : content;

      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: finalContent,
          postType: resolvedPostType,
          mediaUrls: allAttachedMedia,
          locationTag: geoLocationEnabled ? locationTag : '',
          pollQuestion: postType === 'poll' ? pollQuestion : '',
          pollOptions: postType === 'poll' ? cleanedOptions : [],
          isShortVideo: postType === 'moment',
          durationSeconds: videoDurationSec,
          quotePostId: quotePost?.id ?? null,
          expiresInMinutes,
          scheduledFor: scheduledFor || null,
          audience,
          allowComments,
        }),
      });

      // If "Add to my Story" toggle is active, also publish to 24h Story
      if (addToStory) {
        const firstMedia = mediaUrls[0] || '';
        const storyMediaType: 'photo' | 'video' | 'text' = firstMedia
          ? isVideoMediaUrl(firstMedia)
            ? 'video'
            : 'photo'
          : 'text';
        try {
          await apiFetch('/api/stories', {
            method: 'POST',
            body: JSON.stringify({
              mediaUrl: firstMedia,
              mediaType: storyMediaType,
              caption: content.trim().slice(0, 240),
              textOverlay: !firstMedia ? content.trim().slice(0, 100) : '',
              audience: 'public',
            }),
          });
        } catch {
          // Story bonus should not fail primary post confirmation
        }
      }

      // If "Share to Channels" toggle is active, broadcast to selected owned channels
      if (shareToChannels && selectedChannelIds.length > 0 && content.trim()) {
        for (const chId of selectedChannelIds) {
          try {
            await apiFetch(`/api/channels/${chId}/posts`, {
              method: 'POST',
              body: JSON.stringify({
                content: content.trim(),
                mediaUrl: mediaUrls[0] || '',
              }),
            });
          } catch {
            // ignore per-channel failure
          }
        }
      }

      resetComposer();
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

  const audienceLabel =
    audience === 'public'
      ? isAr
        ? 'العامة'
        : 'Public'
      : audience === 'followers'
      ? isAr
        ? 'المتابعون'
        : 'Followers'
      : isAr
      ? 'مؤقت 24س'
      : '24h Only';

  const quickActions = [
    {
      id: 'photo',
      label: isAr ? 'صور' : 'Photos',
      icon: ImageIcon,
      active: postType === 'photo' || postType === 'album',
      onClick: () => imageInputRef.current?.click(),
    },
    {
      id: 'video',
      label: isAr ? 'فيديو' : 'Video',
      icon: Video,
      active: postType === 'video',
      onClick: () => videoInputRef.current?.click(),
    },
    {
      id: 'moment',
      label: 'Reels',
      icon: Clapperboard,
      active: postType === 'moment',
      onClick: () => {
        setPostType('moment');
        if (mediaUrls.length === 0) reelInputRef.current?.click();
      },
    },
    {
      id: 'camera',
      label: isAr ? 'كاميرا' : 'Camera',
      icon: Camera,
      active: cameraOpen,
      onClick: () => setCameraOpen(true),
    },
    {
      id: 'music',
      label: isAr ? 'موسيقى' : 'Music',
      icon: Music,
      active: Boolean(audioPreviewUrl),
      onClick: () => audioInputRef.current?.click(),
    },
    {
      id: 'poll',
      label: isAr ? 'استطلاع رأي' : 'Poll',
      icon: BarChart2,
      active: postType === 'poll',
      onClick: () => setPostType(postType === 'poll' ? 'text' : 'poll'),
    },
    {
      id: 'location',
      label: isAr ? 'موقع' : 'Location',
      icon: MapPin,
      active: geoLocationEnabled,
      onClick: () => setGeoLocationEnabled((prev) => !prev),
    },
    {
      id: 'file',
      label: isAr ? 'ملف' : 'File',
      icon: FileText,
      active: filePanelOpen || Boolean(scheduledFor) || expiresInMinutes > 0,
      onClick: () => setFilePanelOpen((prev) => !prev),
    },
  ];

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center sm:p-4">
        <form
          onSubmit={handleSubmit}
          className="relative w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-lg bg-[#050507] text-white sm:rounded-3xl sm:border sm:border-white/10 flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Obsidian & Crimson Atmospheric Backdrop */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-44 opacity-65"
            style={{
              background:
                'radial-gradient(ellipse at 50% 105%, rgba(225,29,72,0.5) 0%, rgba(159,18,57,0.16) 45%, transparent 75%)',
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 400 800"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-30"
            preserveAspectRatio="none"
          >
            <path d="M-40,110 Q180,25 440,120" fill="none" stroke="rgba(225,29,72,0.4)" strokeWidth="2" />
            <path d="M-40,740 Q200,660 440,750" fill="none" stroke="rgba(225,29,72,0.5)" strokeWidth="2" />
          </svg>

          {/* Top Bar: Cancel | HATK | Publish */}
          <div className="relative z-10 px-4 pt-safe py-3.5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-bold text-white transition-colors"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>

            <HatkWordmark size="md" />

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[38px] px-4 rounded-full bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-xs font-bold flex items-center gap-1.5 shadow-[0_4px_18px_rgba(225,29,72,0.45)] hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? isAr
                    ? 'جارٍ النشر...'
                    : 'Posting...'
                  : isAr
                  ? 'نشر'
                  : 'Publish'}
              </span>
            </button>
          </div>

          {/* Scrollable Composer Body */}
          <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {error && <ErrorBanner message={error} />}

            {/* User Avatar + Display Name + Audience Selector */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MediaAvatar
                  src={currentUser?.avatarUrl}
                  name={currentUser?.displayName || 'HATK'}
                  size="md"
                  crimsonRing
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-display font-bold text-white truncate">
                    <span className="truncate">{currentUser?.displayName || 'HATK User'}</span>
                    <VerifiedBadge verified={currentUser?.isVerified} />
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                  {currentUser?.username && (
                    <div className="text-[11px] text-slate-400 truncate">@{currentUser.username}</div>
                  )}
                </div>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAudienceMenuOpen((prev) => !prev)}
                  className="min-h-[34px] px-3 rounded-full bg-[#13141A] border border-white/[0.12] hover:border-white/25 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
                >
                  {audience === 'public' ? (
                    <Globe className="w-3.5 h-3.5 text-slate-200" />
                  ) : audience === 'followers' ? (
                    <Users className="w-3.5 h-3.5 text-[#E11D48]" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-[#E11D48]" />
                  )}
                  <span>{audienceLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {audienceMenuOpen && (
                  <div className="absolute end-0 mt-1.5 w-44 rounded-2xl bg-[#13141A] border border-white/15 shadow-2xl p-1.5 z-20 space-y-1 text-xs">
                    {[
                      { id: 'public' as const, label: isAr ? 'العامة (للجميع)' : 'Public', icon: Globe },
                      {
                        id: 'followers' as const,
                        label: isAr ? 'المتابعون فقط' : 'Followers Only',
                        icon: Users,
                      },
                      {
                        id: 'temp24h' as const,
                        label: isAr ? 'منشور مؤقت (24س)' : 'Temporary (24h)',
                        icon: Clock,
                      },
                    ].map((opt) => {
                      const OptIcon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setAudience(opt.id);
                            setAudienceMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-xl flex items-center gap-2 text-start ${
                            audience === opt.id
                              ? 'bg-[#E11D48]/20 text-[#E11D48] font-bold'
                              : 'text-slate-200 hover:bg-white/[0.06]'
                          }`}
                        >
                          <OptIcon className="w-3.5 h-3.5" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Dark Rounded Textarea Container */}
            <div className="rounded-3xl bg-[#13141A] border border-white/[0.08] focus-within:border-[#E11D48]/60 p-4 space-y-3 transition-colors">
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value.slice(0, 2000))}
                maxLength={2000}
                rows={4}
                placeholder={
                  postType === 'moment'
                    ? isAr
                      ? 'أضف وصفاً للريل (الحد الأقصى 120 ثانية)...'
                      : 'Write a caption for your Reel (max 120s)...'
                    : isAr
                    ? 'ماذا تريد أن تشارك؟ ...'
                    : 'What do you want to share? ...'
                }
                className="w-full bg-transparent text-sm sm:text-base text-white placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
              />

              {emojiOpen && (
                <div className="pt-2 border-t border-white/[0.06] space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => insertToken(em)}
                        className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-base transition-colors"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => insertToken('#')}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1"
                    >
                      <Hash className="w-3 h-3 text-[#E11D48]" />
                      {isAr ? 'هاشتاغ' : 'Tag'}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertToken('@')}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1"
                    >
                      <AtSign className="w-3 h-3 text-slate-400" />
                      {isAr ? 'إشارة' : 'Mention'}
                    </button>
                    {QUICK_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => insertToken(`${tag} `)}
                        className="px-2 py-1 rounded-lg bg-white/[0.05] text-[11px] text-slate-400 hover:text-white"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setEmojiOpen((prev) => !prev)}
                  className={`p-1.5 rounded-full transition-colors ${
                    emojiOpen ? 'text-[#E11D48] bg-[#E11D48]/15' : 'text-slate-300 hover:text-white'
                  }`}
                  aria-label={isAr ? 'إدراج إيموجي ووسوم' : 'Insert emoji and tags'}
                >
                  <Smile className="w-5 h-5" />
                </button>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {content.length}/2000
                </span>
              </div>
            </div>

            {quotePost && (
              <div className="p-3 rounded-2xl border border-white/[0.08] bg-[#13141A] text-xs space-y-1">
                <div className="font-semibold text-[#E11D48]">
                  {isAr ? 'اقتباس من' : 'Quoting'} @{quotePost.author.username}
                </div>
                <p className="text-slate-300 line-clamp-2">{quotePost.content}</p>
              </div>
            )}

            {/* 4x2 Quick Action Grid */}
            <div className="grid grid-cols-4 gap-2.5">
              {quickActions.map((tile) => {
                const TileIcon = tile.icon;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={tile.onClick}
                    className={`min-h-[78px] rounded-2xl border px-2 py-3 flex flex-col items-center justify-center gap-2 transition-all active:scale-95 ${
                      tile.active
                        ? 'bg-[#1A0D13] border-[#E11D48] shadow-[0_0_16px_rgba(225,29,72,0.35)] text-white'
                        : 'bg-[#13141A] border-white/[0.08] hover:border-white/[0.16] text-slate-100'
                    }`}
                  >
                    <TileIcon
                      className={`w-6 h-6 ${tile.active ? 'text-white' : 'text-slate-100'}`}
                    />
                    <span className="text-[11px] font-bold tracking-tight truncate max-w-full">
                      {tile.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Hidden Native File Inputs */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                handleFilesSelected(e.target.files, 'album');
                e.target.value = '';
              }}
              className="sr-only"
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              onChange={(e) => {
                handleFilesSelected(e.target.files, 'video');
                e.target.value = '';
              }}
              className="sr-only"
            />
            <input
              ref={reelInputRef}
              type="file"
              accept="video/*"
              onChange={(e) => {
                handleFilesSelected(e.target.files, 'moment');
                e.target.value = '';
              }}
              className="sr-only"
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              onChange={handleAudioSelected}
              className="sr-only"
            />
            <input
              ref={docInputRef}
              type="file"
              accept="application/pdf,image/*,video/*"
              onChange={(e) => {
                handleFilesSelected(e.target.files, 'photo');
                e.target.value = '';
              }}
              className="sr-only"
            />

            {/* Media & Audio Previews */}
            {(mediaUrls.length > 0 || audioPreviewUrl) && (
              <div className="space-y-2.5">
                {videoDurationSec !== null && (postType === 'moment' || postType === 'video') && (
                  <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                    <span>{isAr ? 'مدة الفيديو:' : 'Video duration:'}</span>
                    <span className="font-mono font-bold text-[#E11D48]">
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
                        className="relative rounded-2xl overflow-hidden border border-white/10 bg-black"
                      >
                        {isVideoMediaUrl(u) ? (
                          <video src={u} controls className="w-full h-44 object-cover bg-black" />
                        ) : u.startsWith('data:application/pdf') ? (
                          <div className="h-28 flex items-center justify-center gap-2 text-xs font-semibold text-slate-200 bg-[#13141A]">
                            <FileText className="w-5 h-5 text-[#E11D48]" />
                            <span>{isAr ? 'ملف PDF مرفق' : 'Attached PDF'}</span>
                          </div>
                        ) : (
                          <img
                            src={u}
                            alt={`Preview ${idx + 1}`}
                            className="w-full h-44 object-cover"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => removeMedia(idx)}
                          aria-label={isAr ? 'إزالة الوسائط' : 'Remove media'}
                          className="absolute top-2 end-2 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-[#E11D48] transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {audioPreviewUrl && (
                  <div className="p-3 rounded-2xl bg-[#13141A] border border-white/10 flex items-center gap-3">
                    <Music className="w-5 h-5 text-[#E11D48] shrink-0" />
                    <audio src={audioPreviewUrl} controls className="w-full h-8" />
                    <button
                      type="button"
                      onClick={() => setAudioPreviewUrl('')}
                      className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Poll Builder */}
            {postType === 'poll' && (
              <div className="space-y-2.5 rounded-2xl border border-[#E11D48]/35 bg-[#13141A] p-3.5">
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={isAr ? 'اكتب سؤال الاستطلاع...' : 'Poll question...'}
                  className="w-full min-h-[42px] bg-[#0B0C10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E11D48]"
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
                      className="flex-1 min-h-[40px] bg-[#0B0C10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E11D48]"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="w-10 h-10 rounded-xl bg-white/[0.06] flex items-center justify-center text-slate-300 hover:text-rose-400"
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
                    className="text-xs font-bold text-[#E11D48] hover:underline"
                  >
                    + {isAr ? 'إضافة خيار جديد' : 'Add option'}
                  </button>
                )}
              </div>
            )}

            {/* Expanded File / Schedule Drawer */}
            {filePanelOpen && (
              <div className="rounded-2xl border border-white/10 bg-[#13141A] p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-200">
                    {isAr ? 'إرفاق ملف وجدولة النشر' : 'Attach File & Scheduling'}
                  </span>
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-[#E11D48]/15 text-[#E11D48] font-bold"
                  >
                    {isAr ? 'إرفاق PDF / صورة' : 'Attach PDF / File'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="min-h-[40px] flex items-center gap-2 bg-[#0B0C10] border border-white/10 rounded-xl px-3">
                    <Clock className="w-4 h-4 text-[#E11D48] shrink-0" />
                    <select
                      value={expiresInMinutes}
                      onChange={(e) => setExpiresInMinutes(Number(e.target.value))}
                      className="w-full bg-transparent text-white focus:outline-none"
                    >
                      <option value={0} className="bg-[#0B0C10]">
                        {isAr ? 'دائم' : 'Permanent'}
                      </option>
                      <option value={60} className="bg-[#0B0C10]">
                        {isAr ? 'يختفي خلال ساعة' : 'Expires in 1h'}
                      </option>
                      <option value={1440} className="bg-[#0B0C10]">
                        {isAr ? 'يختفي خلال 24 ساعة' : 'Expires in 24h'}
                      </option>
                    </select>
                  </label>
                  <label className="min-h-[40px] flex items-center gap-2 bg-[#0B0C10] border border-white/10 rounded-xl px-3">
                    <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="datetime-local"
                      value={scheduledFor}
                      onChange={(e) => setScheduledFor(e.target.value)}
                      className="w-full bg-transparent text-white focus:outline-none text-[11px]"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Expanded Geo Location Input */}
            {geoLocationEnabled && (
              <div className="rounded-2xl border border-[#E11D48]/30 bg-[#13141A] p-3 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#E11D48] shrink-0" />
                <input
                  type="text"
                  value={locationTag}
                  onChange={(e) => setLocationTag(e.target.value)}
                  placeholder={isAr ? 'اكتب اسم المدينة أو الموقع...' : 'Enter city or place name...'}
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleDetectGpsLocation}
                  disabled={locatingGps}
                  className="px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-[11px] font-semibold text-slate-200 flex items-center gap-1 shrink-0"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-[#E11D48]" />
                  {locatingGps
                    ? isAr
                      ? 'تحديد...'
                      : 'Locating...'
                    : isAr
                    ? 'تلقائي'
                    : 'Auto'}
                </button>
              </div>
            )}

            {/* Expanded Channel Picker when Share to Channels is ON */}
            {shareToChannels && (
              <div className="rounded-2xl border border-white/10 bg-[#13141A] p-3 text-xs space-y-2">
                {ownedChannels.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {ownedChannels.map((ch) => {
                      const active = selectedChannelIds.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() =>
                            setSelectedChannelIds((prev) =>
                              prev.includes(ch.id)
                                ? prev.filter((id) => id !== ch.id)
                                : [...prev, ch.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                            active
                              ? 'bg-[#E11D48]/20 border-[#E11D48] text-white'
                              : 'bg-white/[0.05] border-white/10 text-slate-300'
                          }`}
                        >
                          {ch.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-slate-400">
                    {isAr
                      ? 'لا تملك قناة بث خاصة بك بعد. أنشئ قناة من قسم الدردشة للنشر فيها مباشرة.'
                      : 'You do not own a channel yet. Create one in Chat to cross-post.'}
                  </div>
                )}
              </div>
            )}

            {/* 4 Interactive Toggle Bars */}
            <div className="space-y-2.5 pt-1 pb-2">
              <ComposerToggleRow
                enabled={addToStory}
                onToggle={() => setAddToStory((prev) => !prev)}
                icon={PlusCircle}
                title={isAr ? 'إضافة إلى قصتي' : 'Add to my Story'}
              />
              <ComposerToggleRow
                enabled={geoLocationEnabled}
                onToggle={() => setGeoLocationEnabled((prev) => !prev)}
                icon={MapPin}
                title={isAr ? 'الموقع الجغرافي' : 'Geographic Location'}
                subtitle={isAr ? 'مشاركة موقعك (اختياري)' : 'Share your location (optional)'}
              />
              <ComposerToggleRow
                enabled={allowComments}
                onToggle={() => setAllowComments((prev) => !prev)}
                icon={MessageSquare}
                title={isAr ? 'السماح بالتعليقات' : 'Allow Comments'}
                subtitle={isAr ? 'يمكن للجميع التعليق' : 'Everyone can reply'}
              />
              <ComposerToggleRow
                enabled={shareToChannels}
                onToggle={() => setShareToChannels((prev) => !prev)}
                icon={Megaphone}
                title={isAr ? 'مشاركة على القنوات' : 'Share to Channels'}
                subtitle={isAr ? 'نشر في القنوات التي تتابعها' : 'Cross-post to your channels'}
              />
            </div>
          </div>
        </form>
      </div>

      {/* Live Camera Capture Overlay */}
      <CameraCaptureModal
        open={cameraOpen}
        lang={lang}
        initialMode={postType === 'moment' || postType === 'video' ? 'video' : 'photo'}
        maxVideoSeconds={postType === 'moment' ? MAX_REEL_DURATION_SEC : 300}
        onClose={() => setCameraOpen(false)}
        onCaptured={handleCameraCaptured}
      />
    </>
  );
};
