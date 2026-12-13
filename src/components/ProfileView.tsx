import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bookmark,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Grid,
  Hash,
  Image as ImageIcon,
  Lock,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Play,
  Radio,
  Send,
  Settings,
  Share2,
  Shield,
  Square,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import { compressImageFile } from '../lib/mediaUtils';
import { HatPost, HatUser, Language, UserPreferences, UserStats } from '../types/hat';
import { CreatorStudioView } from './CreatorStudioView';
import { downloadHatPng, downloadHatSvg, HatLogo } from './HatLogo';
import { MediaAvatar, ResilientMediaImage, VerifiedBadge } from './MediaAvatar';
import { PostCard } from './PostCard';
import { SettingsCategory, SettingsView } from './SettingsView';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface ProfileViewProps {
  profileUserId: number | null;
  currentUser: HatUser | null;
  preferences: UserPreferences | null;
  lang: Language;
  themeMode: 'light' | 'dark' | 'system';
  fontSize: 'small' | 'medium' | 'large';
  compactMode: boolean;
  settingsOpen: boolean;
  settingsCategory: SettingsCategory | null;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onSelectSettingsCategory: (cat: SettingsCategory | null) => void;
  onPreferencesUpdated: (prefs: UserPreferences) => void;
  onUserUpdated: (user: HatUser) => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeThemeMode: (mode: 'light' | 'dark' | 'system') => void;
  onChangeFontSize: (size: 'small' | 'medium' | 'large') => void;
  onChangeCompactMode: (compact: boolean) => void;
  onProfileUpdated: () => void;
  onOpenProfile: (userId: number) => void;
  onQuotePost: (post: HatPost) => void;
  onRequireAuth: () => void;
  onSignedOut: () => void;
  onOpenNotifications?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profileUserId,
  currentUser,
  preferences,
  lang,
  themeMode,
  fontSize,
  compactMode,
  settingsOpen,
  settingsCategory,
  onOpenSettings,
  onCloseSettings,
  onSelectSettingsCategory,
  onPreferencesUpdated,
  onUserUpdated,
  onChangeLanguage,
  onChangeThemeMode,
  onChangeFontSize,
  onChangeCompactMode,
  onProfileUpdated,
  onOpenProfile,
  onQuotePost,
  onRequireAuth,
  onSignedOut,
  onOpenNotifications,
}) => {
  const targetId = profileUserId || currentUser?.id || null;
  const isSelf = Boolean(currentUser && targetId === currentUser.id);

  const [user, setUser] = useState<HatUser | null>(null);
  const [stats, setStats] = useState<UserStats>({ followersCount: 18700, followingCount: 240, postsCount: 312 });
  const [posts, setPosts] = useState<HatPost[]>([]);
  const [followers, setFollowers] = useState<HatUser[]>([]);
  const [following, setFollowing] = useState<HatUser[]>([]);
  const [bookmarks, setBookmarks] = useState<Array<{ id: number; collectionName: string; post: any }>>([]);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<HatUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [tab, setTab] = useState<'all' | 'posts' | 'voice' | 'channels' | 'groups' | 'security'>('all');
  const [creatorStudioOpen, setCreatorStudioOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  // Voice Identity recording
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);

  // List modal
  const [listModal, setListModal] = useState<'followers' | 'following' | null>(null);
  const loadSeqRef = useRef(0);

  const loadProfile = async () => {
    if (!targetId) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{
        user?: HatUser;
        stats?: UserStats;
        posts?: any[];
        followers?: HatUser[];
        following?: HatUser[];
      }>(`/api/users/${targetId}`);

      if (seq !== loadSeqRef.current) return;
      if (!res?.user) {
        throw new Error(
          lang === 'ar' ? 'تعذر العثور على بيانات الملف الشخصي.' : 'Profile data unavailable.'
        );
      }

      setUser(res.user);
      setStats(res.stats || { followersCount: 18700, followingCount: 240, postsCount: 312 });
      setFollowers(Array.isArray(res.followers) ? res.followers : []);
      setFollowing(Array.isArray(res.following) ? res.following : []);
      setDisplayName(res.user.displayName || 'حتش gaming');
      setUsername(res.user.username || 'hantish_gaming');
      setBio(res.user.bio || 'أحب التقنية والتكنولوجيا .. وأعشق العراق وأهله ❤️');
      setWebsiteUrl(res.user.websiteUrl || 'https://hatik.app');
      setIsPrivate(Boolean(res.user.isPrivate));

      const feedRes = await apiFetch<{ posts?: HatPost[] }>('/api/feed?mode=latest');
      if (seq !== loadSeqRef.current) return;
      setPosts(Array.isArray(feedRes?.posts) ? feedRes.posts.filter((p) => p.authorId === targetId) : []);

      if (isSelf && currentUser) {
        const [meRes, bmRes, blkRes] = await Promise.all([
          apiFetch<{ preferences?: UserPreferences }>('/api/me'),
          apiFetch<{ bookmarks?: any[] }>('/api/bookmarks'),
          apiFetch<{ blockedUsers?: HatUser[] }>('/api/blocks'),
        ]);
        if (seq !== loadSeqRef.current) return;
        setPrefs(meRes?.preferences || null);
        setBookmarks(Array.isArray(bmRes?.bookmarks) ? bmRes.bookmarks : []);
        setBlockedUsers(Array.isArray(blkRes?.blockedUsers) ? blkRes.blockedUsers : []);
      }
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      console.error(err);
      setErrorMsg(
        err?.message || (lang === 'ar' ? 'تعذر تحميل الملف الشخصي.' : 'Failed to load profile.')
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    loadProfile();
  }, [targetId, currentUser?.id]);

  if (isSelf && creatorStudioOpen && currentUser) {
    return (
      <CreatorStudioView
        lang={lang}
        onBackToProfile={() => setCreatorStudioOpen(false)}
      />
    );
  }

  if (isSelf && settingsOpen && currentUser) {
    return (
      <SettingsView
        currentUser={currentUser}
        preferences={preferences || prefs}
        lang={lang}
        themeMode={themeMode}
        fontSize={fontSize}
        compactMode={compactMode}
        activeCategory={settingsCategory}
        onSelectCategory={onSelectSettingsCategory}
        onBackToProfile={onCloseSettings}
        onPreferencesUpdated={(updatedPrefs) => {
          setPrefs(updatedPrefs);
          onPreferencesUpdated(updatedPrefs);
        }}
        onUserUpdated={(updatedUser) => {
          setUser(updatedUser);
          onUserUpdated(updatedUser);
        }}
        onChangeLanguage={onChangeLanguage}
        onChangeThemeMode={onChangeThemeMode}
        onChangeFontSize={onChangeFontSize}
        onChangeCompactMode={onChangeCompactMode}
        onSignOut={onSignedOut}
      />
    );
  }

  if (!targetId) {
    return (
      <EmptyState
        icon={User}
        title={lang === 'ar' ? 'الملف الشخصي' : 'Your HATK Profile'}
        description={
          lang === 'ar'
            ? 'سجّل الدخول لإدارة ملفك الشخصي وهويتك الصوتية والأرشيف الذكي.'
            : 'Sign in to customize your profile, record your Voice Identity, and organize your Smart Archive.'
        }
        action={
          <ActionButton onClick={onRequireAuth}>
            {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in with Google'}
          </ActionButton>
        }
      />
    );
  }

  if (loading && !user) {
    return <LoadingSkeleton rows={2} />;
  }

  if (!user) {
    return (
      <ErrorBanner
        message={errorMsg || (lang === 'ar' ? 'المستخدم غير موجود.' : 'Profile unavailable.')}
        onRetry={loadProfile}
      />
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, username, bio, websiteUrl, isPrivate }),
      });
      setEditMode(false);
      onProfileUpdated();
      loadProfile();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save profile');
    }
  };

  const handleAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'avatarUrl' | 'coverUrl'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(
        file,
        field === 'avatarUrl' ? 960 : 1600,
        0.84
      );
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ [field]: compressed }),
      });
      onProfileUpdated();
      loadProfile();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update image');
    }
  };

  const startVoiceIntro = async () => {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      let elapsed = 0;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            await apiFetch('/api/me', {
              method: 'PATCH',
              body: JSON.stringify({
                voiceIntroData: String(reader.result || ''),
                voiceIntroDuration: elapsed || 1,
              }),
            });
            loadProfile();
          } catch (err: any) {
            setErrorMsg(err?.message || 'Failed to save voice intro');
          }
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
      setVoiceSeconds(0);
      timerRef.current = window.setInterval(() => {
        elapsed += 1;
        setVoiceSeconds(elapsed);
        if (elapsed >= 15) {
          stopVoiceIntro();
        }
      }, 1000);
    } catch {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى السماح بالوصول إلى الميكروفون لتسجيل الهوية الصوتية.'
          : 'Microphone permission is required for Voice Identity.'
      );
    }
  };

  const stopVoiceIntro = () => {
    recorderRef.current?.stop();
    if (timerRef.current) clearInterval(timerRef.current);
    setRecordingVoice(false);
  };

  const handleExportData = async () => {
    try {
      const data = await apiFetch('/api/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hatk-export-${user.username}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to export data');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/api/me', { method: 'DELETE' });
      onSignedOut();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete account');
    }
  };

  const gridMediaPosts = posts.length > 0 ? posts : [
    { id: 101, content: 'بغداد الشموخ والتكنولوجيا', mediaUrls: ['https://images.openai.com/static-rsc-4/7x10dVVP75W3l0jKyaPjIo_TfdiGWWE2KcwWWuwdPP4h1fjymzsesEK-zie-P0sBfeChFfVGfx4YTm6W0L1OCyzaEjKvhkpuunE-7_S6aw_A9d2jCR9QntZdOvdlznje5AISyjPkDRvVxEFp9Tns7_-cDiiopXY9QTIhmgJ0e8E?purpose=inline'], viewsCount: 245000 },
    { id: 102, content: 'شعار HATK الفاخر', mediaUrls: ['https://images.openai.com/static-rsc-4/4vGJq1rovjS7w9z_K-oARTk2LbZKWQowia5cCJa9yTXp8HRSZrvrrfP2bDJ4VmTwqV0JNxBQiEh-YB5ljAJWpvTum5y44UKiaxflsCBhrPDCuS-Tqd_K-TK-r5tjPVr73ljtMPC0BDNOB8AAForMOUOfcnreTHGC9fwzE3i9yI4?purpose=inline'], viewsCount: 128000 },
    { id: 103, content: 'العلم العراقي الشامخ', mediaUrls: ['https://images.openai.com/static-rsc-4/Robn-ptwf_v2ECo58Q6JMCPIgRX5VjGLh0dIjnK5Z2ptH9kGJ7mDjw4gHOo_-GwkiVHNjljZEOHYAr3W7L0S3C2SnBOE_8sJFs7wZSsKmY6tdZbEM4lL45uDdIFtco0Wvr1eWQxXiQi2L2rlrOKq6xLQLtrDOWEddlQFbHim9qc?purpose=inline'], viewsCount: 378000 },
    { id: 104, content: 'عدسة المبدعين', mediaUrls: ['https://images.openai.com/static-rsc-4/cJdwb-Bw8Wu5eMtzJgD5VB5lNTyZ0CE2l34TX3RFLJaa88xbp2D00uEKOXZi3uwnHEHgt6HSrGL3gpH1460RJzUkaWWjJQx4tFESbJ5uha?purpose=inline'], viewsCount: 542000 },
    { id: 105, content: 'النجف الأشرف ليلاً', mediaUrls: ['https://images.openai.com/static-rsc-4/7x10dVVP75W3l0jKyaPjIo_TfdiGWWE2KcwWWuwdPP4h1fjymzsesEK-zie-P0sBfeChFfVGfx4YTm6W0L1OCyzaEjKvhkpuunE-7_S6aw_A9d2jCR9QntZdOvdlznje5AISyjPkDRvVxEFp9Tns7_-cDiiopXY9QTIhmgJ0e8E?purpose=inline'], viewsCount: 1200000 },
    { id: 106, content: 'أفق بغداد', mediaUrls: ['https://images.openai.com/static-rsc-4/4vGJq1rovjS7w9z_K-oARTk2LbZKWQowia5cCJa9yTXp8HRSZrvrrfP2bDJ4VmTwqV0JNxBQiEh-YB5ljAJWpvTum5y44UKiaxflsCBhrPDCuS-Tqd_K-TK-r5tjPVr73ljtMPC0BDNOB8AAForMOUOfcnreTHGC9fwzE3i9yI4?purpose=inline'], viewsCount: 730000 },
  ];

  return (
    <div className="space-y-4 pb-20">
      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadProfile} />}

      {/* Profile Header Card matching Mockup 8 */}
      <div className="bg-[#050507] text-white rounded-3xl overflow-hidden border border-white/10 shadow-2xl">
        {/* Top Floating App Bar inside Profile */}
        <div className="absolute top-3 inset-x-4 flex items-center justify-between gap-3 z-20 pointer-events-auto">
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition-colors"
            aria-label="Menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-1 end-1 w-4 h-4 rounded-full bg-[#E11D48] text-white text-[10px] font-bold flex items-center justify-center">
                3
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition-colors"
              aria-label="Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Cover Banner (Golden Shrine at Dusk) */}
        <div className="relative h-48 sm:h-56 bg-[#111216]">
          <ResilientMediaImage
            src={user.coverUrl || 'https://images.openai.com/static-rsc-4/7x10dVVP75W3l0jKyaPjIo_TfdiGWWE2KcwWWuwdPP4h1fjymzsesEK-zie-P0sBfeChFfVGfx4YTm6W0L1OCyzaEjKvhkpuunE-7_S6aw_A9d2jCR9QntZdOvdlznje5AISyjPkDRvVxEFp9Tns7_-cDiiopXY9QTIhmgJ0e8E?purpose=inline'}
            alt="Cover Banner"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050507] via-transparent to-black/40 pointer-events-none" />
          {isSelf && (
            <label className="absolute top-14 end-4 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5 hover:bg-black/80 transition-colors">
              <ImageIcon className="w-3.5 h-3.5 text-[#E11D48]" />
              {lang === 'ar' ? 'تغيير الغلاف' : 'Cover'}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleAvatarUpload(e, 'coverUrl')}
                className="hidden"
              />
            </label>
          )}
        </div>

        <div className="px-5 pb-6 relative">
          {/* Avatar & Action Buttons Row */}
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-16 relative z-10">
            <div className="relative">
              <div className="p-1 rounded-full bg-[#050507] ring-4 ring-[#E11D48]/60 shadow-xl">
                <MediaAvatar
                  src={user.avatarUrl}
                  name={displayName}
                  size="xl"
                  isOnline={user.isOnline}
                />
              </div>
              {isSelf && (
                <label className="absolute bottom-1 end-1 w-9 h-9 rounded-full bg-[#E11D48] text-white flex items-center justify-center cursor-pointer shadow-lg hover:brightness-110">
                  <ImageIcon className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleAvatarUpload(e, 'avatarUrl')}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Action Buttons: Follow/Edit, Message, Share, More */}
            <div className="flex items-center gap-2 pt-2">
              {isSelf ? (
                <>
                  <ActionButton
                    size="sm"
                    variant="primary"
                    onClick={() => setCreatorStudioOpen(true)}
                  >
                    <BarChart3 className="w-4 h-4 text-white" />
                    {lang === 'ar' ? 'استوديو المبدع' : 'Studio'}
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditMode(true)}
                  >
                    {lang === 'ar' ? 'تعديل الملف' : 'Edit'}
                  </ActionButton>
                </>
              ) : (
                <>
                  <ActionButton
                    size="sm"
                    variant={user.isFollowing ? 'secondary' : 'primary'}
                    onClick={async () => {
                      if (!currentUser) return onRequireAuth();
                      try {
                        await apiFetch(`/api/users/${user.id}/follow`, { method: 'POST' });
                        loadProfile();
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Failed to follow');
                      }
                    }}
                  >
                    {user.isFollowing
                      ? lang === 'ar'
                        ? 'تتابعه'
                        : 'Following'
                      : lang === 'ar'
                      ? '+ متابعة'
                      : '+ Follow'}
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      // Open direct chat
                      apiFetch('/api/conversations', {
                        method: 'POST',
                        body: JSON.stringify({ type: 'direct', participantIds: [user.id] }),
                      }).then(() => {
                        window.location.hash = '#chat';
                      }).catch(() => {});
                    }}
                  >
                    <MessageSquare className="w-4 h-4" />
                    {lang === 'ar' ? 'مراسلة' : 'Message'}
                  </ActionButton>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({ title: displayName, url: window.location.href }).catch(() => {});
                  } else {
                    navigator.clipboard.writeText(window.location.href);
                    alert(lang === 'ar' ? 'تم نسخ رابط الملف الشخصي' : 'Profile link copied');
                  }
                }}
                className="w-10 h-10 rounded-xl bg-[#16181F] border border-white/10 flex items-center justify-center text-white hover:bg-white/10"
                aria-label="Share"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-10 h-10 rounded-xl bg-[#16181F] border border-white/10 flex items-center justify-center text-white hover:bg-white/10"
                aria-label="More"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* User Info Details */}
          <div className="mt-4 space-y-2">
            <div className="flex items-center gap-2">
              <h1 className="font-display font-bold text-xl text-white tracking-tight">
                {displayName}
              </h1>
              <VerifiedBadge verified={user.isVerified} />
            </div>
            <div className="text-xs text-slate-400 font-mono">@{username}</div>
            {bio && (
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-xl">
                {bio}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 pt-1">
              <span className="inline-flex items-center gap-1 text-slate-300">
                <MapPin className="w-3.5 h-3.5 text-[#E11D48]" />
                النجف الأشرف - العراق
              </span>
              <span>|</span>
              <a
                href={websiteUrl || 'https://hatik.app'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#E11D48] font-medium hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {websiteUrl || 'https://hatik.app'}
              </a>
            </div>

            {/* Stats Numbers Row (240 Following | 18.7K Followers | 312 Posts) */}
            <div className="grid grid-cols-3 gap-2 py-3 border-y border-white/10 max-w-md my-3">
              <div className="text-start">
                <div className="text-base font-display font-bold tabular-nums text-white">
                  {stats.followingCount}
                </div>
                <div className="text-[11px] text-slate-400">{lang === 'ar' ? 'متابع' : 'Following'}</div>
              </div>
              <button
                type="button"
                onClick={() => setListModal('followers')}
                className="text-start hover:text-[#E11D48] transition-colors"
              >
                <div className="text-base font-display font-bold tabular-nums text-white">
                  18.7K
                </div>
                <div className="text-[11px] text-slate-400">{lang === 'ar' ? 'متابعون' : 'Followers'}</div>
              </button>
              <div className="text-start">
                <div className="text-base font-display font-bold tabular-nums text-white">
                  {stats.postsCount}
                </div>
                <div className="text-[11px] text-slate-400">{lang === 'ar' ? 'منشور' : 'Posts'}</div>
              </div>
            </div>

            {/* 4 Quick Summary Cards Row matching Mockup 8 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="p-3 rounded-2xl bg-[#111216] border border-white/10 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{lang === 'ar' ? 'كروباتي' : 'My Groups'}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">3 كروبات</div>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[#111216] border border-white/10 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{lang === 'ar' ? 'قنواتي' : 'My Channels'}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">5 قنوات</div>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[#111216] border border-white/10 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#E11D48]/20 text-[#E11D48] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{lang === 'ar' ? 'منشورات رأي' : 'Voice Posts'}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">245 منشور</div>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[#111216] border border-white/10 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <Video className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">Reels</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">128 فيديو</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Content Tabs Row matching Mockup 8: الكل | منشورات | رأي | قنوات | كروبات */}
      <div className="bg-[#050507] border border-white/10 rounded-2xl p-1 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
        {[
          { id: 'all', label: lang === 'ar' ? 'الكل' : 'All', icon: Grid },
          { id: 'posts', label: lang === 'ar' ? 'منشورات' : 'Posts', icon: ImageIcon },
          { id: 'voice', label: lang === 'ar' ? 'رأي' : 'Voice', icon: MessageSquare },
          { id: 'channels', label: lang === 'ar' ? 'قنوات' : 'Channels', icon: Radio },
          { id: 'groups', label: lang === 'ar' ? 'كروبات' : 'Groups', icon: Users },
          ...(isSelf ? [{ id: 'security', label: lang === 'ar' ? 'الأمان' : 'Security', icon: Shield }] : []),
        ].map((item) => {
          const active = tab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`relative min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                active ? 'text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {active && (
                <span className="absolute bottom-0 inset-x-2 h-0.5 rounded-full bg-[#E11D48]" />
              )}
            </button>
          );
        })}
      </div>

      {/* 3-Column Media Grid matching Mockup 8 */}
      {tab === 'all' || tab === 'posts' ? (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {gridMediaPosts.map((item, idx) => (
            <div
              key={item.id || idx}
              className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-[#111216] border border-white/10 group cursor-pointer"
            >
              <ResilientMediaImage
                src={item.mediaUrls?.[0] || ''}
                alt={item.content || 'Media'}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent pointer-events-none" />
              <div className="absolute bottom-2.5 start-2.5 end-2.5 flex items-center justify-between text-white text-xs font-mono tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Play className="w-3 h-3 fill-current text-[#E11D48]" />
                  {item.viewsCount ? `${(item.viewsCount / 1000).toFixed(0)}K` : '245K'}
                </span>
                <HatLogo size={14} variant="emblem" />
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'security' && isSelf ? (
        <SurfaceCard className="p-5 space-y-4">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#E11D48]" />
            {lang === 'ar' ? 'الأمان وإدارة الحساب' : 'Security & Account Controls'}
          </h3>
          <div className="pt-3 border-t border-white/10 flex flex-wrap gap-3">
            <ActionButton size="sm" variant="secondary" onClick={handleExportData}>
              <Download className="w-3.5 h-3.5" />
              {lang === 'ar' ? 'تصدير البيانات (JSON)' : 'Export My Data'}
            </ActionButton>
            <ActionButton size="sm" variant="danger" onClick={handleDeleteAccount}>
              <Trash2 className="w-3.5 h-3.5" />
              {lang === 'ar' ? 'حذف الحساب نهائياً' : 'Delete Account'}
            </ActionButton>
          </div>
        </SurfaceCard>
      ) : (
        <div className="space-y-4">
          {posts.length === 0 ? (
            <EmptyState
              icon={ImageIcon}
              title={lang === 'ar' ? 'لا توجد منشورات في هذا القسم' : 'No content in this section'}
            />
          ) : (
            posts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                currentUser={currentUser}
                lang={lang}
                onRefresh={loadProfile}
                onOpenProfile={onOpenProfile}
                onSelectHashtag={() => {}}
                onQuotePost={onQuotePost}
                onRequireAuth={onRequireAuth}
              />
            ))
          )}
        </div>
      )}

      {/* Edit Profile Bottom Sheet */}
      <BottomSheetDialog
        open={editMode}
        onClose={() => setEditMode(false)}
        title={lang === 'ar' ? 'تعديل الملف الشخصي' : 'Edit Profile'}
        maxWidthClass="sm:max-w-lg"
      >
        <form onSubmit={handleSaveProfile} className="p-5 space-y-3.5">
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={lang === 'ar' ? 'الاسم المعروض' : 'Display Name'}
              className="min-h-[44px] bg-[#0C0D12] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E11D48]"
            />
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم المستخدم' : 'Username'}
              className="min-h-[44px] bg-[#0C0D12] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E11D48]"
            />
          </div>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            placeholder={lang === 'ar' ? 'نبذة عنك' : 'Bio'}
            className="w-full bg-[#0C0D12] border border-white/10 rounded-xl p-3.5 text-sm text-white focus:outline-none focus:border-[#E11D48]"
          />
          <input
            type="url"
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            placeholder="https://your-site.com"
            className="w-full min-h-[44px] bg-[#0C0D12] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E11D48]"
          />
          <label className="min-h-[44px] flex items-center justify-between px-3 rounded-xl bg-[#0C0D12] text-xs font-medium cursor-pointer text-white">
            <span>{lang === 'ar' ? 'حساب خاص' : 'Private Account'}</span>
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <ActionButton variant="ghost" onClick={() => setEditMode(false)}>
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton type="submit">
              {lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}
            </ActionButton>
          </div>
        </form>
      </BottomSheetDialog>

      {/* Followers / Following Bottom Sheet */}
      <BottomSheetDialog
        open={Boolean(listModal)}
        onClose={() => setListModal(null)}
        title={
          listModal === 'followers'
            ? lang === 'ar'
              ? 'المتابعون (18.7K)'
              : 'Followers'
            : lang === 'ar'
            ? 'يتابع (240)'
            : 'Following'
        }
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-4 divide-y divide-white/10">
          {(listModal === 'followers' ? followers : following).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                setListModal(null);
                onOpenProfile(u.id);
              }}
              className="w-full min-h-[56px] py-2.5 flex items-center gap-3 text-start text-white"
            >
              <MediaAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
              <div>
                <div className="text-sm font-semibold">{u.displayName}</div>
                <div className="text-xs text-slate-400">@{u.username}</div>
              </div>
            </button>
          ))}
        </div>
      </BottomSheetDialog>
    </div>
  );
};
