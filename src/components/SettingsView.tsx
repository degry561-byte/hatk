import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  HardDrive,
  HelpCircle,
  History,
  Info,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  Phone,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  UserX,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { getOrCreateDeviceIdentity } from '../lib/crypto';
import {
  ExtendedUserSettings,
  HatUser,
  Language,
  UserPreferences,
} from '../types/hat';
import { HatLogo } from './HatLogo';
import { MediaAvatar } from './MediaAvatar';
import {
  ActionButton,
  BottomSheetDialog,
  ErrorBanner,
  LoadingSkeleton,
  SurfaceCard,
} from './ui/HatPrimitives';

export type SettingsCategory =
  | 'account'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'content'
  | 'messages'
  | 'storage'
  | 'support';

interface SettingsViewProps {
  currentUser: HatUser;
  preferences: UserPreferences | null;
  lang: Language;
  themeMode: 'light' | 'dark' | 'system';
  fontSize: 'small' | 'medium' | 'large';
  compactMode: boolean;
  activeCategory: SettingsCategory | null;
  onSelectCategory: (cat: SettingsCategory | null) => void;
  onBackToProfile: () => void;
  onPreferencesUpdated: (prefs: UserPreferences) => void;
  onUserUpdated: (user: HatUser) => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeThemeMode: (mode: 'light' | 'dark' | 'system') => void;
  onChangeFontSize: (size: 'small' | 'medium' | 'large') => void;
  onChangeCompactMode: (compact: boolean) => void;
  onSignOut: () => void;
}

interface ActivityPayload {
  activitySummary: {
    postsCount: number;
    commentsCount: number;
    likesGivenCount: number;
    bookmarksCount: number;
    storiesCount: number;
  };
  archivedStories: Array<{
    id: number;
    caption: string;
    textOverlay: string;
    mediaUrl: string;
    expiresAt: string;
    createdAt: string;
  }>;
  hiddenPosts: Array<{ id: number; content: string; createdAt: string }>;
  restrictedUsers: HatUser[];
  securityLogs: Array<{
    id: number;
    action: string;
    details: string;
    createdAt: string;
  }>;
}

const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = ({ label, description, checked, onChange, disabled }) => (
  <label className="min-h-[52px] py-3 flex items-center justify-between gap-4 cursor-pointer">
    <div className="min-w-0">
      <div className="text-sm font-medium text-[#111426] dark:text-[#F4F5FA]">
        {label}
      </div>
      {description && (
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
          {description}
        </div>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[#725CFF]' : 'bg-slate-300 dark:bg-white/20'
      } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
    >
      <span
        className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'ltr:translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </label>
);

const SelectRow: React.FC<{
  label: string;
  description?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (val: string) => void;
}> = ({ label, description, value, options, onChange }) => (
  <div className="min-h-[52px] py-3 flex flex-wrap items-center justify-between gap-3">
    <div className="min-w-0 flex-1">
      <div className="text-sm font-medium text-[#111426] dark:text-[#F4F5FA]">
        {label}
      </div>
      {description && (
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {description}
        </div>
      )}
    </div>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-[40px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  preferences,
  lang,
  themeMode,
  fontSize,
  compactMode,
  activeCategory,
  onSelectCategory,
  onBackToProfile,
  onPreferencesUpdated,
  onUserUpdated,
  onChangeLanguage,
  onChangeThemeMode,
  onChangeFontSize,
  onChangeCompactMode,
  onSignOut,
}) => {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const ForwardChevron = isAr ? ChevronLeft : ChevronRight;

  const [prefs, setPrefs] = useState<UserPreferences>(
    preferences || {
      notInterestedPostIds: [],
      notifyLikes: true,
      notifyComments: true,
      notifyMessages: true,
      notifySpaces: true,
      showOnlineStatus: true,
      twoFactorEnabled: false,
      extendedSettings: {},
    }
  );
  const ext: ExtendedUserSettings = prefs.extendedSettings || {};

  const [searchTerm, setSearchTerm] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Account editing states
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio);
  const [websiteUrl, setWebsiteUrl] = useState(currentUser.websiteUrl);
  const [phoneNumber, setPhoneNumber] = useState(currentUser.phoneNumber || '');
  const [savingAccount, setSavingAccount] = useState(false);
  const [verificationNote, setVerificationNote] = useState('');

  // Dynamic data for privacy, content, storage
  const [blockedUsers, setBlockedUsers] = useState<HatUser[]>([]);
  const [allUsers, setAllUsers] = useState<HatUser[]>([]);
  const [bookmarks, setBookmarks] = useState<
    Array<{ id: number; collectionName: string; post: any }>
  >([]);
  const [activity, setActivity] = useState<ActivityPayload | null>(null);
  const [loadingSubData, setLoadingSubData] = useState(false);
  const [deviceFingerprint, setDeviceFingerprint] = useState(
    currentUser.identityFingerprint || ''
  );
  const [storageStats, setStorageStats] = useState<{
    usedMb: string;
    cacheCount: number;
  }>({ usedMb: '0.0', cacheCount: 0 });

  // Confirmation & Legal/Support dialogs
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [confirmDeactivateOpen, setConfirmDeactivateOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [confirmPasswordResetOpen, setConfirmPasswordResetOpen] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmClearCacheOpen, setConfirmClearCacheOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<
    null | 'guidelines' | 'privacy' | 'terms' | 'about' | 'help'
  >(null);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportType, setSupportType] = useState<'problem' | 'support'>('support');

  useEffect(() => {
    if (preferences) setPrefs(preferences);
  }, [preferences]);

  useEffect(() => {
    setDisplayName(currentUser.displayName);
    setUsername(currentUser.username);
    setBio(currentUser.bio);
    setWebsiteUrl(currentUser.websiteUrl);
    setPhoneNumber(currentUser.phoneNumber || '');
  }, [currentUser]);

  const notifySaved = (msg: string) => {
    setErrorMessage('');
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(''), 2600);
  };

  const updatePreferences = async (
    patch: Partial<UserPreferences>,
    extPatch?: Partial<ExtendedUserSettings>
  ) => {
    setErrorMessage('');
    const nextPrefs: UserPreferences = {
      ...prefs,
      ...patch,
      extendedSettings: extPatch
        ? { ...(prefs.extendedSettings || {}), ...extPatch }
        : prefs.extendedSettings,
    };
    setPrefs(nextPrefs);
    try {
      const res = await apiFetch<{ preferences: UserPreferences }>(
        '/api/me/preferences',
        {
          method: 'PATCH',
          body: JSON.stringify({
            ...patch,
            ...(extPatch ? { extendedSettings: extPatch } : {}),
          }),
        }
      );
      if (res?.preferences) {
        setPrefs(res.preferences);
        onPreferencesUpdated(res.preferences);
      }
      notifySaved(isAr ? 'تم حفظ التفضيلات تلقائياً' : 'Preference saved');
    } catch (err: any) {
      setErrorMessage(
        err?.message || (isAr ? 'تعذر حفظ الإعدادات.' : 'Failed to save setting.')
      );
    }
  };

  const loadStorageStats = async () => {
    let usedBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        usedBytes += (localStorage.getItem(k) || '').length * 2;
      }
    } catch {
      // ignore
    }
    let cacheCount = 0;
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        cacheCount = keys.length;
      }
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') {
          usedBytes = Math.max(usedBytes, est.usage);
        }
      }
    } catch {
      // ignore
    }
    setStorageStats({
      usedMb: (usedBytes / (1024 * 1024)).toFixed(2),
      cacheCount,
    });
  };

  const loadCategoryDetails = async (cat: SettingsCategory | null) => {
    if (!cat) return;
    setErrorMessage('');
    if (cat === 'privacy' || cat === 'content') {
      setLoadingSubData(true);
      try {
        const [actRes, blkRes, bmRes, usrRes] = await Promise.all([
          apiFetch<ActivityPayload>('/api/me/activity'),
          apiFetch<{ blockedUsers?: HatUser[] }>('/api/blocks'),
          apiFetch<{ bookmarks?: any[] }>('/api/bookmarks'),
          apiFetch<{ users?: HatUser[] }>('/api/users'),
        ]);
        setActivity(actRes);
        setBlockedUsers(blkRes?.blockedUsers || []);
        setBookmarks(bmRes?.bookmarks || []);
        setAllUsers((usrRes?.users || []).filter((u) => u.id !== currentUser.id));
      } catch (err: any) {
        setErrorMessage(err?.message || 'Failed to load details');
      } finally {
        setLoadingSubData(false);
      }
    }
    if (cat === 'privacy') {
      getOrCreateDeviceIdentity()
        .then((id) => setDeviceFingerprint(id.fingerprint))
        .catch(() => {});
    }
    if (cat === 'storage') {
      loadStorageStats();
    }
  };

  useEffect(() => {
    loadCategoryDetails(activeCategory);
  }, [activeCategory]);

  const categories = useMemo(
    () => [
      {
        id: 'account' as SettingsCategory,
        title: isAr ? 'الحساب' : 'Account',
        subtitle: isAr
          ? 'الملف الشخصي، اسم المستخدم، الهاتف، كلمة المرور، التوثيق'
          : 'Edit profile, username, email, phone, password, verification',
        icon: User,
        accent: 'text-[#725CFF] bg-[#725CFF]/12',
        keywords: 'profile username email phone password verify deactivate delete',
      },
      {
        id: 'privacy' as SettingsCategory,
        title: isAr ? 'الخصوصية والأمان' : 'Privacy & Security',
        subtitle: isAr
          ? 'حساب خاص، المحظورون، المصادقة الثنائية، الجلسات، التشفير'
          : 'Private account, blocked & restricted, 2FA, devices, secret chats',
        icon: Shield,
        accent: 'text-[#29D3C2] bg-[#29D3C2]/15',
        keywords: 'private visibility block restrict 2fa activity devices sessions secret e2ee',
      },
      {
        id: 'notifications' as SettingsCategory,
        title: isAr ? 'الإشعارات' : 'Notifications',
        subtitle: isAr
          ? 'الإشعارات الفورية، التفاعلات، الرسائل، المكالمات، الأصوات'
          : 'Push alerts, likes, comments, followers, messages, calls, sounds',
        icon: Bell,
        accent: 'text-[#725CFF] bg-[#725CFF]/12',
        keywords: 'push likes comments followers messages calls stories channels sounds',
      },
      {
        id: 'appearance' as SettingsCategory,
        title: isAr ? 'المظهر' : 'Appearance',
        subtitle: isAr
          ? 'الوضع الفاتح والداكن، اللغة العربية والإنجليزية، حجم الخط'
          : 'Light, dark, system default, language, font size, display',
        icon: Palette,
        accent: 'text-[#29D3C2] bg-[#29D3C2]/15',
        keywords: 'light dark system theme language arabic english font size display',
      },
      {
        id: 'content' as SettingsCategory,
        title: isAr ? 'المحتوى والنشاط' : 'Content & Activity',
        subtitle: isAr
          ? 'المنشورات المحفوظة، أرشيف القصص، السجل، المحتوى المخفي'
          : 'Saved posts, archived stories, activity, search history, hidden content',
        icon: Activity,
        accent: 'text-[#725CFF] bg-[#725CFF]/12',
        keywords: 'saved bookmarks stories archive activity search history hidden filter',
      },
      {
        id: 'messages' as SettingsCategory,
        title: isAr ? 'الرسائل والمكالمات' : 'Messages & Calls',
        subtitle: isAr
          ? 'خصوصية الرسائل، إشعارات القراءة، حالة الاتصال، المكالمات'
          : 'Message privacy, read receipts, online status, last seen, calls',
        icon: MessageSquare,
        accent: 'text-[#29D3C2] bg-[#29D3C2]/15',
        keywords: 'messages privacy read receipts online last seen contact calls audio video',
      },
      {
        id: 'storage' as SettingsCategory,
        title: isAr ? 'البيانات والتخزين' : 'Data & Storage',
        subtitle: isAr
          ? 'استهلاك البيانات، التنزيل التلقائي، الذاكرة المؤقتة، التصدير'
          : 'Data usage, auto-download, storage, cache, download prefs, export',
        icon: Database,
        accent: 'text-[#725CFF] bg-[#725CFF]/12',
        keywords: 'data saver download storage cache export json',
      },
      {
        id: 'support' as SettingsCategory,
        title: isAr ? 'المساعدة والدعم' : 'Help & Support',
        subtitle: isAr
          ? 'مركز المساعدة، الإبلاغ عن مشكلة، السياسات، حول هات'
          : 'Help center, report problem, support, guidelines, privacy, terms, version',
        icon: HelpCircle,
        accent: 'text-[#29D3C2] bg-[#29D3C2]/15',
        keywords: 'help report support guidelines privacy terms about version',
      },
    ],
    [isAr]
  );

  const filteredCategories = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.includes(q)
    );
  }, [categories, searchTerm]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAccount(true);
    setErrorMessage('');
    try {
      const res = await apiFetch<{ user: HatUser }>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          username,
          bio,
          websiteUrl,
          phoneNumber,
        }),
      });
      if (res?.user) {
        onUserUpdated(res.user);
      }
      notifySaved(isAr ? 'تم تحديث بيانات الحساب' : 'Account information saved');
    } catch (err: any) {
      setErrorMessage(
        err?.message || (isAr ? 'تعذر تحديث الحساب.' : 'Failed to update account.')
      );
    } finally {
      setSavingAccount(false);
    }
  };

  const handlePasswordReset = async () => {
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        }),
      });
      setConfirmPasswordResetOpen(false);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      notifySaved(
        isAr ? 'تم تحديث كلمة المرور بنجاح' : 'Password updated successfully'
      );
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          (isAr ? 'تعذر تحديث كلمة المرور.' : 'Failed to update password.')
      );
    }
  };

  const handleExportData = async () => {
    try {
      const data = await apiFetch('/api/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hat-export-${currentUser.username}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notifySaved(isAr ? 'تم تصدير بياناتك بنجاح' : 'Account data exported');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Export failed');
    }
  };

  const handleClearCache = async () => {
    setConfirmClearCacheOpen(false);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      await loadStorageStats();
      notifySaved(isAr ? 'تم مسح الذاكرة المؤقتة للتطبيق' : 'Application cache cleared');
    } catch {
      setErrorMessage(isAr ? 'تعذر مسح الذاكرة المؤقتة' : 'Unable to clear cache');
    }
  };

  const activeCategoryMeta = categories.find((c) => c.id === activeCategory);

  return (
    <div className="space-y-4">
      {/* Top Navigation Bar: Back to Profile or Back to Categories */}
      <SurfaceCard className="p-3.5 sm:p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() =>
              activeCategory ? onSelectCategory(null) : onBackToProfile()
            }
            aria-label={isAr ? 'رجوع' : 'Back'}
            className="min-w-[42px] min-h-[42px] rounded-xl bg-[#F4F5FA] dark:bg-[#111426] hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-[#111426] dark:text-[#F4F5FA] transition-colors shrink-0"
          >
            <BackIcon className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base sm:text-lg text-[#111426] dark:text-[#F4F5FA] truncate">
              {activeCategoryMeta
                ? activeCategoryMeta.title
                : isAr
                ? 'الإعدادات'
                : 'Settings'}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {activeCategoryMeta
                ? activeCategoryMeta.subtitle
                : `@${currentUser.username} · ${
                    isAr ? 'إدارة الحساب والخصوصية والتفضيلات' : 'Account, privacy & app preferences'
                  }`}
            </p>
          </div>
        </div>
      </SurfaceCard>

      {statusMessage && (
        <div
          role="status"
          className="rounded-2xl border border-[#29D3C2]/40 bg-[#29D3C2]/10 px-4 py-3 flex items-center gap-2 text-xs sm:text-sm font-medium text-[#111426] dark:text-[#29D3C2]"
        >
          <Check className="w-4 h-4 text-[#29D3C2] shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && <ErrorBanner message={errorMessage} />}

      {/* ==================== MAIN SETTINGS CATEGORIES SCREEN ==================== */}
      {!activeCategory && (
        <div className="space-y-4">
          {/* Quick Search inside Settings */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isAr ? 'ابحث في الإعدادات...' : 'Search settings...'}
              className="w-full min-h-[44px] bg-white dark:bg-[#181C32] border border-[#111426]/[0.08] dark:border-white/10 rounded-2xl ps-10 pe-4 py-2 text-sm text-[#111426] dark:text-[#F4F5FA] placeholder:text-slate-400 focus:outline-none focus:border-[#725CFF]"
            />
          </div>

          <SurfaceCard className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {filteredCategories.map((cat) => {
              const Icon = cat.icon;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory(cat.id)}
                  className="w-full min-h-[68px] px-4 py-3.5 flex items-center justify-between gap-3 text-start hover:bg-[#F4F5FA]/70 dark:hover:bg-white/[0.03] transition-colors active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${cat.accent}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA]">
                        {cat.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {cat.subtitle}
                      </div>
                    </div>
                  </div>
                  <ForwardChevron className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </SurfaceCard>

          {/* Bottom Log Out Button */}
          <SurfaceCard className="p-2">
            <button
              type="button"
              onClick={() => setConfirmLogoutOpen(true)}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              {isAr ? 'تسجيل الخروج' : 'Log Out'}
            </button>
          </SurfaceCard>
        </div>
      )}

      {/* ==================== 1. ACCOUNT CATEGORY ==================== */}
      {activeCategory === 'account' && (
        <div className="space-y-4">
          <SurfaceCard className="p-5">
            <form onSubmit={handleSaveAccount} className="space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-[#111426]/[0.06] dark:border-white/[0.08]">
                <MediaAvatar
                  src={currentUser.avatarUrl}
                  name={currentUser.displayName}
                  size="md"
                />
                <div>
                  <div className="font-display font-bold text-sm">
                    {isAr ? 'المعلومات الشخصية والملف' : 'Edit Profile & Personal Information'}
                  </div>
                  <div className="text-xs text-slate-500">@{currentUser.username}</div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-medium text-slate-500">
                  <span>{isAr ? 'الاسم المعروض' : 'Display Name'}</span>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium text-slate-500">
                  <span>{isAr ? 'اسم المستخدم' : 'Username'}</span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
                  />
                </label>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-medium text-slate-500">
                  <span>{isAr ? 'البريد الإلكتروني' : 'Email Address'}</span>
                  <input
                    type="email"
                    value={currentUser.email || ''}
                    readOnly
                    className="w-full min-h-[44px] bg-slate-100 dark:bg-[#111426]/60 border border-[#111426]/[0.06] dark:border-white/[0.06] rounded-xl px-3.5 text-sm text-slate-500 cursor-not-allowed"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium text-slate-500">
                  <span>{isAr ? 'رقم الهاتف' : 'Phone Number'}</span>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+971 50 000 0000"
                      className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl ps-9 pe-3.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
                    />
                  </div>
                </label>
              </div>

              <label className="block space-y-1 text-xs font-medium text-slate-500">
                <span>{isAr ? 'الرابط الخارجي' : 'Website URL'}</span>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-500">
                <span>{isAr ? 'النبذة الشخصية' : 'Bio'}</span>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
                />
              </label>

              <div className="flex justify-end">
                <ActionButton type="submit" disabled={savingAccount}>
                  {savingAccount
                    ? isAr
                      ? 'جارٍ الحفظ...'
                      : 'Saving...'
                    : isAr
                    ? 'حفظ التغييرات'
                    : 'Save Account Details'}
                </ActionButton>
              </div>
            </form>
          </SurfaceCard>

          <SurfaceCard className="p-5 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
            <div className="pb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#725CFF]" />
                  {isAr ? 'تغيير كلمة المرور' : 'Change Password'}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAr
                    ? 'إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني'
                    : 'Send a secure password reset link to your account email'}
                </p>
              </div>
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={() => setConfirmPasswordResetOpen(true)}
              >
                {isAr ? 'إرسال الرابط' : 'Reset Password'}
              </ActionButton>
            </div>

            <div className="pt-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <BadgeCheck className="w-4 h-4 text-[#29D3C2]" />
                    {isAr ? 'توثيق الحساب' : 'Account Verification'}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {currentUser.isVerified
                      ? isAr
                        ? 'حسابك موثق بالشارة الرسمية على منصة HATK'
                        : 'Your account carries the verified HATK badge'
                      : isAr
                      ? 'قدّم طلباً لمراجعة وتوثيق حسابك الرسمي'
                      : 'Submit your account for official HATK verification review'}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    currentUser.isVerified ? 'text-[#29D3C2]' : 'text-slate-400'
                  }`}
                >
                  {currentUser.isVerified
                    ? isAr
                      ? 'موثق'
                      : 'Verified'
                    : isAr
                    ? 'قياسي'
                    : 'Standard'}
                </span>
              </div>
              {!currentUser.isVerified && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={verificationNote}
                    onChange={(e) => setVerificationNote(e.target.value)}
                    placeholder={
                      isAr ? 'رابط أو ملاحظة للتوثيق (اختياري)' : 'Portfolio link or note (optional)'
                    }
                    className="flex-1 min-h-[40px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 text-xs"
                  />
                  <ActionButton
                    size="sm"
                    onClick={async () => {
                      await apiFetch('/api/me/verification-request', {
                        method: 'POST',
                        body: JSON.stringify({ note: verificationNote }),
                      });
                      setVerificationNote('');
                      notifySaved(
                        isAr
                          ? 'تم إرسال طلب التوثيق للمراجعة'
                          : 'Verification request submitted'
                      );
                    }}
                  >
                    {isAr ? 'طلب التوثيق' : 'Request'}
                  </ActionButton>
                </div>
              )}
            </div>
          </SurfaceCard>

          {/* Deactivate & Separate Delete Account Section */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">
                  {isAr ? 'تعطيل الحساب مؤقتاً' : 'Deactivate Account'}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAr
                    ? 'إخفاء ملفك مؤقتاً حتى تعيد تسجيل الدخول لاحقاً'
                    : 'Temporarily pause your account until you sign back in'}
                </p>
              </div>
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={() => setConfirmDeactivateOpen(true)}
              >
                {isAr ? 'تعطيل مؤقت' : 'Deactivate'}
              </ActionButton>
            </div>

            <div className="pt-4 border-t border-[#111426]/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                  {isAr ? 'حذف الحساب نهائياً' : 'Delete Account'}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAr
                    ? 'إجراء نهائي لا يمكن التراجع عنه — يحذف جميع منشوراتك ورسائلك'
                    : 'Permanently remove your profile, posts, and encrypted data'}
                </p>
              </div>
              <ActionButton
                size="sm"
                variant="danger"
                onClick={() => {
                  setDeleteConfirmText('');
                  setConfirmDeleteOpen(true);
                }}
              >
                <Trash2 className="w-4 h-4" />
                {isAr ? 'حذف نهائي' : 'Delete Account'}
              </ActionButton>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* ==================== 2. PRIVACY & SECURITY CATEGORY ==================== */}
      {activeCategory === 'privacy' && (
        <div className="space-y-4">
          <SurfaceCard className="px-5 py-2 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
            <ToggleRow
              label={isAr ? 'حساب خاص' : 'Private Account'}
              description={
                isAr
                  ? 'يتمكن المتابعون المعتمدون فقط من رؤية منشوراتك'
                  : 'Only approved followers can view your posts and moments'
              }
              checked={Boolean(currentUser.isPrivate)}
              onChange={async (next) => {
                const res = await apiFetch<{ user: HatUser }>('/api/me', {
                  method: 'PATCH',
                  body: JSON.stringify({ isPrivate: next }),
                });
                if (res?.user) onUserUpdated(res.user);
                notifySaved(isAr ? 'تم تحديث خصوصية الحساب' : 'Account privacy updated');
              }}
            />

            <SelectRow
              label={isAr ? 'ظهور الملف الشخصي' : 'Profile Visibility'}
              description={
                isAr
                  ? 'تحديد من يمكنه استعراض معلومات ملفك الشخصي'
                  : 'Control who can discover and view your profile details'
              }
              value={ext.profileVisibility || 'everyone'}
              options={[
                { value: 'everyone', label: isAr ? 'الجميع' : 'Everyone' },
                { value: 'followers', label: isAr ? 'المتابعون فقط' : 'Followers' },
                { value: 'only_me', label: isAr ? 'أنا فقط' : 'Only Me' },
              ]}
              onChange={(val) =>
                updatePreferences({}, { profileVisibility: val as any })
              }
            />

            <ToggleRow
              label={isAr ? 'المصادقة الثنائية (2FA)' : 'Two-Factor Authentication'}
              description={
                isAr
                  ? 'طبقة حماية إضافية عند تسجيل الدخول من أجهزة جديدة'
                  : 'Require extra verification when signing in on new devices'
              }
              checked={prefs.twoFactorEnabled}
              onChange={(next) => updatePreferences({ twoFactorEnabled: next })}
            />
          </SurfaceCard>

          {/* Secret Chat E2EE Security */}
          <SurfaceCard className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-[#29D3C2]" />
                <h3 className="font-display font-bold text-sm">
                  {isAr ? 'أمان المحادثات السرية (E2EE)' : 'Secret Chat Security'}
                </h3>
              </div>
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const identity = await getOrCreateDeviceIdentity();
                  setDeviceFingerprint(identity.fingerprint);
                  await apiFetch('/api/me', {
                    method: 'PATCH',
                    body: JSON.stringify({
                      publicKeyJwk: identity.publicKeyJwk,
                      identityFingerprint: identity.fingerprint,
                    }),
                  });
                  notifySaved(
                    isAr
                      ? 'تمت مزامنة مفتاح التشفير للجهاز'
                      : 'Device encryption key verified & synced'
                  );
                }}
              >
                {isAr ? 'مزامنة المفتاح' : 'Verify Key'}
              </ActionButton>
            </div>
            <div className="p-3 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] font-mono text-xs text-[#29D3C2] break-all">
              {deviceFingerprint || 'ECDH P-256 · AES-GCM 256'}
            </div>
          </SurfaceCard>

          {loadingSubData ? (
            <LoadingSkeleton rows={2} />
          ) : (
            <>
              {/* Blocked Accounts */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <UserX className="w-4 h-4 text-rose-500" />
                  <h3 className="font-display font-bold text-sm">
                    {isAr ? 'الحسابات المحظورة' : 'Blocked Accounts'} ({blockedUsers.length})
                  </h3>
                </div>
                {blockedUsers.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'لا توجد حسابات محظورة حالياً.' : 'No blocked accounts.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {blockedUsers.map((bu) => (
                      <div key={bu.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <MediaAvatar src={bu.avatarUrl} name={bu.displayName} size="xs" />
                          <span className="text-xs font-semibold">@{bu.username}</span>
                        </div>
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await apiFetch(`/api/users/${bu.id}/block`, { method: 'POST' });
                            loadCategoryDetails('privacy');
                          }}
                        >
                          {isAr ? 'إلغاء الحظر' : 'Unblock'}
                        </ActionButton>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {/* Restricted Accounts */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserMinus className="w-4 h-4 text-amber-500" />
                    <h3 className="font-display font-bold text-sm">
                      {isAr ? 'الحسابات المقيّدة' : 'Restricted Accounts'} (
                      {activity?.restrictedUsers.length || 0})
                    </h3>
                  </div>
                  {allUsers.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        if (!id) return;
                        const currentIds = ext.restrictedUserIds || [];
                        if (!currentIds.includes(id)) {
                          updatePreferences({}, { restrictedUserIds: [...currentIds, id] }).then(
                            () => loadCategoryDetails('privacy')
                          );
                        }
                        e.target.value = '';
                      }}
                      className="min-h-[36px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-2.5 text-xs"
                    >
                      <option value="">
                        {isAr ? '+ تقييد حساب...' : '+ Restrict user...'}
                      </option>
                      {allUsers
                        .filter((u) => !(ext.restrictedUserIds || []).includes(u.id))
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            @{u.username}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
                {!activity?.restrictedUsers.length ? (
                  <p className="text-xs text-slate-500">
                    {isAr
                      ? 'لا توجد حسابات مقيّدة.'
                      : 'No restricted accounts. Restricting limits interactions without blocking.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {activity.restrictedUsers.map((ru) => (
                      <div key={ru.id} className="py-2.5 flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold">@{ru.username}</span>
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const next = (ext.restrictedUserIds || []).filter(
                              (id) => id !== ru.id
                            );
                            updatePreferences({}, { restrictedUserIds: next }).then(() =>
                              loadCategoryDetails('privacy')
                            );
                          }}
                        >
                          {isAr ? 'إزالة التقييد' : 'Unrestrict'}
                        </ActionButton>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {/* Active Devices & Session Management */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Laptop className="w-4 h-4 text-[#725CFF]" />
                    <h3 className="font-display font-bold text-sm">
                      {isAr ? 'الأجهزة النشطة وإدارة الجلسات' : 'Active Devices & Sessions'}
                    </h3>
                  </div>
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const currentSessionId =
                        localStorage.getItem('hat_session_id') || 'web-current';
                      const res = await apiFetch<{ preferences: UserPreferences }>(
                        '/api/me/sessions/revoke-others',
                        {
                          method: 'POST',
                          body: JSON.stringify({ currentSessionId }),
                        }
                      );
                      if (res?.preferences) {
                        setPrefs(res.preferences);
                        onPreferencesUpdated(res.preferences);
                      }
                      loadCategoryDetails('privacy');
                      notifySaved(
                        isAr ? 'تم إنهاء الجلسات الأخرى' : 'Other active sessions revoked'
                      );
                    }}
                  >
                    {isAr ? 'إنهاء الجلسات الأخرى' : 'Revoke Other Sessions'}
                  </ActionButton>
                </div>

                <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                  {(ext.sessions && ext.sessions.length > 0
                    ? ext.sessions
                    : [
                        {
                          id: 'current',
                          device: navigator.userAgent.includes('Android')
                            ? 'Android Device'
                            : 'Current Browser',
                          platform: navigator.platform || 'Web',
                          lastActiveAt: new Date().toISOString(),
                        },
                      ]
                  ).map((sess, idx) => (
                    <div key={sess.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Smartphone className="w-4 h-4 text-[#29D3C2]" />
                        <div>
                          <div className="text-xs font-semibold">
                            {sess.device} {idx === 0 ? (isAr ? '· الحالي' : '· Current') : ''}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {sess.platform} · {new Date(sess.lastActiveAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </SurfaceCard>

              {/* Login Activity */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#725CFF]" />
                  <h3 className="font-display font-bold text-sm">
                    {isAr ? 'سجل نشاط تسجيل الدخول والأمان' : 'Login & Security Activity'}
                  </h3>
                </div>
                {!activity?.securityLogs.length ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'لا توجد أحداث أمنية مسجلة بعد.' : 'No security events logged yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {activity.securityLogs.slice(0, 8).map((log) => (
                      <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-mono font-semibold text-[#725CFF]">
                            {log.action}
                          </div>
                          <div className="text-slate-500 mt-0.5">{log.details}</div>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {new Date(log.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* ==================== 3. NOTIFICATIONS CATEGORY ==================== */}
      {activeCategory === 'notifications' && (
        <SurfaceCard className="px-5 py-2 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
          <ToggleRow
            label={isAr ? 'الإشعارات الفورية (Push)' : 'Push Notifications'}
            description={
              isAr
                ? 'استلام تنبيهات فورية على جهازك حتى في الخلفية'
                : 'Receive real-time alerts on this device'
            }
            checked={ext.pushNotifications ?? true}
            onChange={async (next) => {
              if (next && 'Notification' in window && Notification.permission === 'default') {
                await Notification.requestPermission().catch(() => {});
              }
              updatePreferences({}, { pushNotifications: next });
            }}
          />
          <ToggleRow
            label={isAr ? 'الإعجابات والتفاعلات' : 'Likes and Reactions'}
            checked={prefs.notifyLikes}
            onChange={(next) => updatePreferences({ notifyLikes: next })}
          />
          <ToggleRow
            label={isAr ? 'التعليقات والردود' : 'Comments and Replies'}
            checked={prefs.notifyComments}
            onChange={(next) => updatePreferences({ notifyComments: next })}
          />
          <ToggleRow
            label={isAr ? 'المتابعون الجدد' : 'New Followers'}
            checked={ext.notifyFollowers ?? true}
            onChange={(next) => updatePreferences({}, { notifyFollowers: next })}
          />
          <ToggleRow
            label={isAr ? 'الرسائل المباشرة' : 'Direct Messages'}
            checked={prefs.notifyMessages}
            onChange={(next) => updatePreferences({ notifyMessages: next })}
          />
          <ToggleRow
            label={isAr ? 'المكالمات الصوتية والمرئية' : 'Calls'}
            checked={ext.notifyCalls ?? true}
            onChange={(next) => updatePreferences({}, { notifyCalls: next })}
          />
          <ToggleRow
            label={isAr ? 'القصص واللحظات' : 'Stories'}
            checked={ext.notifyStories ?? true}
            onChange={(next) => updatePreferences({}, { notifyStories: next })}
          />
          <ToggleRow
            label={isAr ? 'القنوات والمجتمعات والمساحات' : 'Channels and Communities'}
            checked={prefs.notifySpaces && (ext.notifyCommunities ?? true)}
            onChange={(next) =>
              updatePreferences({ notifySpaces: next }, { notifyCommunities: next })
            }
          />
          <ToggleRow
            label={isAr ? 'أصوات الإشعارات' : 'Notification Sounds'}
            checked={ext.notificationSounds ?? true}
            onChange={(next) => updatePreferences({}, { notificationSounds: next })}
          />
        </SurfaceCard>
      )}

      {/* ==================== 4. APPEARANCE CATEGORY ==================== */}
      {activeCategory === 'appearance' && (
        <div className="space-y-4">
          <SurfaceCard className="p-5 space-y-4">
            <div>
              <div className="text-sm font-semibold mb-2.5">
                {isAr ? 'سمة التطبيق' : 'Theme Mode'}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { id: 'light', label: isAr ? 'فاتح' : 'Light Mode', icon: Sun },
                  { id: 'dark', label: isAr ? 'داكن' : 'Dark Mode', icon: Moon },
                  { id: 'system', label: isAr ? 'النظام' : 'System', icon: Monitor },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = themeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChangeThemeMode(opt.id as 'light' | 'dark' | 'system');
                        updatePreferences({}, { themePreference: opt.id as any });
                      }}
                      className={`min-h-[64px] p-3 rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-all ${
                        active
                          ? 'border-[#725CFF] bg-[#725CFF]/10 text-[#725CFF]'
                          : 'border-[#111426]/[0.08] dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-[#111426]/[0.06] dark:border-white/[0.08] divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
              <SelectRow
                label={isAr ? 'لغة التطبيق' : 'App Language'}
                description={
                  isAr ? 'تبديل الواجهة بين العربية (RTL) والإنجليزية' : 'Switch interface between English and Arabic RTL'
                }
                value={lang}
                options={[
                  { value: 'en', label: 'English (LTR)' },
                  { value: 'ar', label: 'العربية (RTL)' },
                ]}
                onChange={(val) => {
                  onChangeLanguage(val as Language);
                  updatePreferences({}, { languagePreference: val as Language });
                }}
              />

              <SelectRow
                label={isAr ? 'حجم الخط' : 'Font Size'}
                description={isAr ? 'تعديل حجم النصوص في جميع الشاشات' : 'Adjust global typography scale'}
                value={fontSize}
                options={[
                  { value: 'small', label: isAr ? 'صغير' : 'Small' },
                  { value: 'medium', label: isAr ? 'متوسط' : 'Medium' },
                  { value: 'large', label: isAr ? 'كبير' : 'Large' },
                ]}
                onChange={(val) => {
                  const nextSize = val as 'small' | 'medium' | 'large';
                  onChangeFontSize(nextSize);
                  updatePreferences({}, { fontSize: nextSize });
                }}
              />

              <ToggleRow
                label={isAr ? 'تفضيلات العرض المدمج' : 'Compact Display Density'}
                description={
                  isAr
                    ? 'تقليل المسافات لعرض محتوى أكثر في الشاشة'
                    : 'Tighter spacing to fit more posts and cards on screen'
                }
                checked={compactMode}
                onChange={(next) => {
                  onChangeCompactMode(next);
                  updatePreferences({}, { compactMode: next });
                }}
              />
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* ==================== 5. CONTENT & ACTIVITY CATEGORY ==================== */}
      {activeCategory === 'content' && (
        <div className="space-y-4">
          {loadingSubData ? (
            <LoadingSkeleton rows={2} />
          ) : (
            <>
              {/* Your Activity Summary */}
              {activity && (
                <SurfaceCard className="p-5 space-y-3">
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#725CFF]" />
                    {isAr ? 'نشاطك على منصة هات' : 'Your Activity'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { label: isAr ? 'المنشورات' : 'Posts', val: activity.activitySummary.postsCount },
                      { label: isAr ? 'التعليقات' : 'Comments', val: activity.activitySummary.commentsCount },
                      { label: isAr ? 'الإعجابات' : 'Likes Given', val: activity.activitySummary.likesGivenCount },
                      { label: isAr ? 'المحفوظات' : 'Saved', val: activity.activitySummary.bookmarksCount },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="p-3 rounded-xl bg-[#F4F5FA] dark:bg-[#111426]"
                      >
                        <div className="text-[11px] text-slate-500">{s.label}</div>
                        <div className="text-lg font-display font-bold tabular-nums mt-0.5">
                          {s.val}
                        </div>
                      </div>
                    ))}
                  </div>
                </SurfaceCard>
              )}

              {/* Content Preferences */}
              <SurfaceCard className="px-5 py-2 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                <SelectRow
                  label={isAr ? 'تصفية المحتوى' : 'Content Preferences'}
                  description={isAr ? 'مستوى تصفية المنشورات الحساسة' : 'Filter level for sensitive media'}
                  value={ext.sensitiveContentFilter || 'standard'}
                  options={[
                    { value: 'standard', label: isAr ? 'قياسي' : 'Standard' },
                    { value: 'strict', label: isAr ? 'صارم' : 'Strict' },
                  ]}
                  onChange={(val) =>
                    updatePreferences({}, { sensitiveContentFilter: val as any })
                  }
                />
                <ToggleRow
                  label={isAr ? 'تشغيل الفيديو تلقائياً' : 'Autoplay Reels & Videos'}
                  checked={ext.autoplayVideos ?? true}
                  onChange={(next) => updatePreferences({}, { autoplayVideos: next })}
                />
              </SurfaceCard>

              {/* Saved Posts */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Bookmark className="w-4 h-4 text-[#725CFF]" />
                  <h3 className="font-display font-bold text-sm">
                    {isAr ? 'المنشورات المحفوظة' : 'Saved Posts'} ({bookmarks.length})
                  </h3>
                </div>
                {bookmarks.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'لا توجد منشورات محفوظة.' : 'No saved posts yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {bookmarks.slice(0, 6).map((b) => (
                      <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#725CFF]">
                            {b.collectionName} · @{b.post?.author?.username || 'member'}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            {b.post?.content}
                          </div>
                        </div>
                        <ActionButton
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await apiFetch(`/api/posts/${b.post.id}/bookmark`, {
                              method: 'POST',
                            });
                            loadCategoryDetails('content');
                          }}
                        >
                          {isAr ? 'إزالة' : 'Remove'}
                        </ActionButton>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {/* Archived Stories */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#29D3C2]" />
                  <h3 className="font-display font-bold text-sm">
                    {isAr ? 'أرشيف القصص' : 'Archived Stories'} (
                    {activity?.archivedStories.length || 0})
                  </h3>
                </div>
                {!activity?.archivedStories.length ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'لم تنشر أي قصص بعد.' : 'No archived stories yet.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {activity.archivedStories.slice(0, 6).map((st) => (
                      <div
                        key={st.id}
                        className="p-3 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] space-y-1"
                      >
                        <div className="text-xs font-semibold truncate">
                          {st.textOverlay || st.caption || 'Story'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {new Date(st.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {/* Search History */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-[#725CFF]" />
                    <h3 className="font-display font-bold text-sm">
                      {isAr ? 'سجل البحث' : 'Search History'}
                    </h3>
                  </div>
                  {(ext.searchHistory?.length || 0) > 0 && (
                    <ActionButton
                      size="sm"
                      variant="ghost"
                      onClick={() => updatePreferences({}, { searchHistory: [] })}
                    >
                      {isAr ? 'مسح السجل' : 'Clear All'}
                    </ActionButton>
                  )}
                </div>
                {!ext.searchHistory?.length ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'سجل البحث فارغ.' : 'Your recent search history is clear.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {ext.searchHistory.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() =>
                          updatePreferences(
                            {},
                            {
                              searchHistory: (ext.searchHistory || []).filter(
                                (q) => q !== item
                              ),
                            }
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] text-xs flex items-center gap-1.5"
                      >
                        <span>{item}</span>
                        <span className="text-slate-400">×</span>
                      </button>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {/* Hidden Content */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <EyeOff className="w-4 h-4 text-slate-400" />
                  <h3 className="font-display font-bold text-sm">
                    {isAr ? 'المحتوى المخفي' : 'Hidden Content'} (
                    {activity?.hiddenPosts.length || 0})
                  </h3>
                </div>
                {!activity?.hiddenPosts.length ? (
                  <p className="text-xs text-slate-500">
                    {isAr ? 'لا توجد منشورات مخفية.' : 'No hidden posts.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
                    {activity.hiddenPosts.map((hp) => (
                      <div key={hp.id} className="py-2.5 flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          {hp.content}
                        </span>
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            const res = await apiFetch<{ preferences: UserPreferences }>(
                              `/api/me/unhide-post/${hp.id}`,
                              { method: 'POST' }
                            );
                            if (res?.preferences) {
                              setPrefs(res.preferences);
                              onPreferencesUpdated(res.preferences);
                            }
                            loadCategoryDetails('content');
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isAr ? 'إظهار' : 'Restore'}
                        </ActionButton>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* ==================== 6. MESSAGES & CALLS CATEGORY ==================== */}
      {activeCategory === 'messages' && (
        <SurfaceCard className="px-5 py-2 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
          <SelectRow
            label={isAr ? 'خصوصية الرسائل' : 'Message Privacy'}
            description={isAr ? 'من يمكنه بدء محادثة مباشرة معك' : 'Who can start a direct chat with you'}
            value={ext.messagePrivacy || 'everyone'}
            options={[
              { value: 'everyone', label: isAr ? 'الجميع' : 'Everyone' },
              { value: 'followers', label: isAr ? 'المتابعون فقط' : 'Followers' },
              { value: 'nobody', label: isAr ? 'لا أحد' : 'Nobody' },
            ]}
            onChange={(val) => updatePreferences({}, { messagePrivacy: val as any })}
          />

          <ToggleRow
            label={isAr ? 'إيصالات القراءة' : 'Read Receipts'}
            description={isAr ? 'إظهار علامة قراءة الرسائل للطرف الآخر' : 'Let contacts see when you read messages'}
            checked={ext.readReceipts ?? true}
            onChange={(next) => updatePreferences({}, { readReceipts: next })}
          />

          <ToggleRow
            label={isAr ? 'حالة الاتصال' : 'Online Status'}
            description={isAr ? 'عرض نقطة الاتصال المباشرة في المحادثات' : 'Show active green ring when online'}
            checked={prefs.showOnlineStatus}
            onChange={(next) => updatePreferences({ showOnlineStatus: next })}
          />

          <SelectRow
            label={isAr ? 'آخر ظهور' : 'Last Seen'}
            value={ext.lastSeenVisibility || 'everyone'}
            options={[
              { value: 'everyone', label: isAr ? 'الجميع' : 'Everyone' },
              { value: 'followers', label: isAr ? 'المتابعون' : 'Followers' },
              { value: 'nobody', label: isAr ? 'إخفاء' : 'Nobody' },
            ]}
            onChange={(val) => updatePreferences({}, { lastSeenVisibility: val as any })}
          />

          <SelectRow
            label={isAr ? 'من يمكنه التواصل معي' : 'Who Can Contact Me'}
            value={ext.whoCanContactMe || 'everyone'}
            options={[
              { value: 'everyone', label: isAr ? 'الجميع' : 'Everyone' },
              { value: 'followers', label: isAr ? 'من أتابعهم' : 'Following' },
              { value: 'verified', label: isAr ? 'الحسابات الموثقة' : 'Verified Only' },
            ]}
            onChange={(val) => updatePreferences({}, { whoCanContactMe: val as any })}
          />

          <SelectRow
            label={isAr ? 'المكالمات الصوتية والمرئية' : 'Voice and Video Call Settings'}
            value={ext.callPrivacy || 'everyone'}
            options={[
              { value: 'everyone', label: isAr ? 'الجميع' : 'Everyone' },
              { value: 'followers', label: isAr ? 'المتابعون' : 'Followers' },
              { value: 'nobody', label: isAr ? 'لا أحد' : 'Disabled' },
            ]}
            onChange={(val) => updatePreferences({}, { callPrivacy: val as any })}
          />

          <ToggleRow
            label={isAr ? 'عزل الضوضاء في المكالمات' : 'Call Noise Suppression'}
            checked={ext.noiseSuppression ?? true}
            onChange={(next) => updatePreferences({}, { noiseSuppression: next })}
          />
        </SurfaceCard>
      )}

      {/* ==================== 7. DATA & STORAGE CATEGORY ==================== */}
      {activeCategory === 'storage' && (
        <div className="space-y-4">
          <SurfaceCard className="px-5 py-2 divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
            <ToggleRow
              label={isAr ? 'توفير استهلاك البيانات' : 'Data Usage · Saver Mode'}
              description={
                isAr
                  ? 'تقليل جودة المعاينة التلقائية لتوفير البيانات'
                  : 'Reduce preload quality on mobile networks'
              }
              checked={ext.dataSaver ?? false}
              onChange={(next) => updatePreferences({}, { dataSaver: next })}
            />

            <SelectRow
              label={isAr ? 'التنزيل التلقائي للوسائط' : 'Media Auto-Download'}
              value={ext.mediaAutoDownload || 'wifi'}
              options={[
                { value: 'always', label: isAr ? 'دائماً' : 'Always' },
                { value: 'wifi', label: isAr ? 'Wi-Fi فقط' : 'Wi-Fi Only' },
                { value: 'never', label: isAr ? 'أبداً' : 'Never' },
              ]}
              onChange={(val) => updatePreferences({}, { mediaAutoDownload: val as any })}
            />

            <ToggleRow
              label={isAr ? 'تفضيلات التنزيل' : 'Download Preferences · Save to Device'}
              description={
                isAr
                  ? 'حفظ الوسائط التي تقوم بتحميلها محلياً بجودة أصلية'
                  : 'Keep original quality when saving media'
              }
              checked={ext.saveDownloadsToDevice ?? true}
              onChange={(next) => updatePreferences({}, { saveDownloadsToDevice: next })}
            />
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <HardDrive className="w-4 h-4 text-[#725CFF]" />
                <div>
                  <div className="text-sm font-semibold">
                    {isAr ? 'إدارة التخزين والذاكرة المؤقتة' : 'Storage & Cache Management'}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {storageStats.usedMb} MB {isAr ? 'مستخدم' : 'used'} · {storageStats.cacheCount}{' '}
                    {isAr ? 'ذاكرة مؤقتة' : 'caches'}
                  </div>
                </div>
              </div>
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={() => setConfirmClearCacheOpen(true)}
              >
                {isAr ? 'مسح الذاكرة المؤقتة' : 'Clear Cache'}
              </ActionButton>
            </div>

            <div className="pt-3 border-t border-[#111426]/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">
                  {isAr ? 'تصدير بياناتي' : 'Data Export (JSON)'}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAr
                    ? 'تنزيل نسخة كاملة من حسابك ومنشوراتك والمحفوظات'
                    : 'Download a portable copy of your profile, posts, and bookmarks'}
                </p>
              </div>
              <ActionButton size="sm" onClick={handleExportData}>
                <Download className="w-4 h-4" />
                {isAr ? 'تصدير البيانات' : 'Export Data'}
              </ActionButton>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* ==================== 8. HELP & SUPPORT CATEGORY ==================== */}
      {activeCategory === 'support' && (
        <div className="space-y-4">
          {/* Report a Problem / Contact Support */}
          <SurfaceCard className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-sm">
                {isAr ? 'الإبلاغ عن مشكلة أو التواصل مع الدعم' : 'Report a Problem & Contact Support'}
              </h3>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setSupportType('support')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    supportType === 'support'
                      ? 'bg-[#725CFF] text-white'
                      : 'bg-[#F4F5FA] dark:bg-[#111426] text-slate-500'
                  }`}
                >
                  {isAr ? 'الدعم' : 'Support'}
                </button>
                <button
                  type="button"
                  onClick={() => setSupportType('problem')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    supportType === 'problem'
                      ? 'bg-[#725CFF] text-white'
                      : 'bg-[#F4F5FA] dark:bg-[#111426] text-slate-500'
                  }`}
                >
                  {isAr ? 'بلاغ' : 'Problem'}
                </button>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!supportMessage.trim()) return;
                await apiFetch('/api/reports', {
                  method: 'POST',
                  body: JSON.stringify({
                    targetType: 'user',
                    targetId: currentUser.id,
                    reason: `[${supportType.toUpperCase()}] ${supportMessage.trim()}`,
                  }),
                });
                setSupportMessage('');
                notifySaved(
                  isAr
                    ? 'تم إرسال رسالتك إلى فريق دعم HATK'
                    : 'Submitted to HATK Support team'
                );
              }}
              className="space-y-2.5"
            >
              <textarea
                rows={3}
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                placeholder={
                  supportType === 'problem'
                    ? isAr
                      ? 'اشرح المشكلة التي واجهتها...'
                      : 'Describe the issue you encountered...'
                    : isAr
                    ? 'كيف يمكن لفريق هاتك مساعدتك؟'
                    : 'How can HATK Support assist you?'
                }
                className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-[#725CFF]"
              />
              <div className="flex justify-end">
                <ActionButton type="submit" size="sm" disabled={!supportMessage.trim()}>
                  <Send className="w-3.5 h-3.5" />
                  {isAr ? 'إرسال' : 'Submit'}
                </ActionButton>
              </div>
            </form>
          </SurfaceCard>

          {/* Help Center, Guidelines, Privacy, Terms, About, App Version */}
          <SurfaceCard className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
            {[
              { id: 'help' as const, label: isAr ? 'مركز المساعدة' : 'Help Center', icon: HelpCircle },
              {
                id: 'guidelines' as const,
                label: isAr ? 'إرشادات المجتمع' : 'Community Guidelines',
                icon: UserCheck,
              },
              {
                id: 'privacy' as const,
                label: isAr ? 'سياسة الخصوصية' : 'Privacy Policy',
                icon: Shield,
              },
              {
                id: 'terms' as const,
                label: isAr ? 'شروط الخدمة' : 'Terms of Service',
                icon: FileText,
              },
              { id: 'about' as const, label: isAr ? 'حول منصة هاتك' : 'About HATK', icon: Info },
            ].map((doc) => {
              const Icon = doc.icon;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => setLegalDoc(doc.id)}
                  className="w-full min-h-[52px] px-5 py-3 flex items-center justify-between gap-3 text-start hover:bg-[#F4F5FA]/60 dark:hover:bg-white/[0.03]"
                >
                  <span className="flex items-center gap-3 text-sm font-medium">
                    <Icon className="w-4 h-4 text-[#725CFF]" />
                    {doc.label}
                  </span>
                  <ForwardChevron className="w-4 h-4 text-slate-400" />
                </button>
              );
            })}

            <div className="px-5 py-3.5 flex items-center justify-between text-xs text-slate-500">
              <span>{isAr ? 'إصدار التطبيق' : 'App Version'}</span>
              <span className="font-mono font-semibold text-[#111426] dark:text-[#F4F5FA]">
                v2.4.0 · HATK Platform
              </span>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* ==================== CONFIRMATION & DOCUMENT DIALOGS ==================== */}
      <BottomSheetDialog
        open={confirmLogoutOpen}
        onClose={() => setConfirmLogoutOpen(false)}
        title={isAr ? 'تأكيد تسجيل الخروج' : 'Log Out of HATK'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {isAr
              ? 'هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك على هذا الجهاز؟'
              : 'Are you sure you want to sign out of your HATK account on this device?'}
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setConfirmLogoutOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton
              variant="danger"
              onClick={() => {
                setConfirmLogoutOpen(false);
                onSignOut();
              }}
            >
              <LogOut className="w-4 h-4" />
              {isAr ? 'تسجيل الخروج' : 'Log Out'}
            </ActionButton>
          </div>
        </div>
      </BottomSheetDialog>

      <BottomSheetDialog
        open={confirmDeactivateOpen}
        onClose={() => setConfirmDeactivateOpen(false)}
        title={isAr ? 'تعطيل الحساب مؤقتاً' : 'Deactivate Account'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {isAr
              ? 'سيتم إخفاء حسابك مؤقتاً وتسجيل خروجك. يمكنك استعادته في أي وقت بمجرد إعادة تسجيل الدخول.'
              : 'Your account will be paused and you will be signed out. Signing back in restores your account automatically.'}
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setConfirmDeactivateOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton
              onClick={async () => {
                setConfirmDeactivateOpen(false);
                await apiFetch('/api/me/deactivate', { method: 'POST' });
                onSignOut();
              }}
            >
              {isAr ? 'تأكيد التعطيل' : 'Deactivate'}
            </ActionButton>
          </div>
        </div>
      </BottomSheetDialog>

      <BottomSheetDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={isAr ? 'حذف الحساب نهائياً' : 'Permanently Delete Account'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4">
          <p className="text-xs sm:text-sm text-rose-600 dark:text-rose-400">
            {isAr
              ? `اكتب اسم المستخدم (${currentUser.username}) للتأكيد النهائي. لا يمكن التراجع عن هذا الإجراء.`
              : `Type your username (${currentUser.username}) to confirm permanent deletion. This cannot be undone.`}
          </p>
          <input
            type="text"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder={currentUser.username}
            className="w-full min-h-[42px] bg-[#F4F5FA] dark:bg-[#111426] border border-rose-500/30 rounded-xl px-3.5 text-sm"
          />
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setConfirmDeleteOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton
              variant="danger"
              disabled={deleteConfirmText.trim() !== currentUser.username}
              onClick={async () => {
                setConfirmDeleteOpen(false);
                await apiFetch('/api/me', { method: 'DELETE' });
                onSignOut();
              }}
            >
              {isAr ? 'حذف نهائياً' : 'Delete Forever'}
            </ActionButton>
          </div>
        </div>
      </BottomSheetDialog>

      <BottomSheetDialog
        open={confirmPasswordResetOpen}
        onClose={() => setConfirmPasswordResetOpen(false)}
        title={isAr ? 'تغيير كلمة المرور' : 'Change Password'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {isAr ? 'كلمة المرور الحالية' : 'Current Password'}
              </label>
              <input
                type="password"
                value={currentPasswordInput}
                onChange={(e) => setCurrentPasswordInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
              </label>
              <input
                type="password"
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <ActionButton
              variant="secondary"
              onClick={() => setConfirmPasswordResetOpen(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton onClick={handlePasswordReset}>
              {isAr ? 'حفظ' : 'Update Password'}
            </ActionButton>
          </div>
        </div>
      </BottomSheetDialog>

      <BottomSheetDialog
        open={confirmClearCacheOpen}
        onClose={() => setConfirmClearCacheOpen(false)}
        title={isAr ? 'مسح الذاكرة المؤقتة' : 'Clear Cache'}
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {isAr
              ? 'سيتم تفريغ الملفات المؤقتة دون المساس بحسابك أو رسائلك المحفوظة.'
              : 'Temporary cached assets will be cleared without affecting your account or messages.'}
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton
              variant="secondary"
              onClick={() => setConfirmClearCacheOpen(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </ActionButton>
            <ActionButton onClick={handleClearCache}>
              {isAr ? 'مسح الآن' : 'Clear Cache'}
            </ActionButton>
          </div>
        </div>
      </BottomSheetDialog>

      <BottomSheetDialog
        open={Boolean(legalDoc)}
        onClose={() => setLegalDoc(null)}
        title={
          legalDoc === 'help'
            ? isAr
              ? 'مركز المساعدة'
              : 'HAT Help Center'
            : legalDoc === 'guidelines'
            ? isAr
              ? 'إرشادات المجتمع'
              : 'Community Guidelines'
            : legalDoc === 'privacy'
            ? isAr
              ? 'سياسة الخصوصية'
              : 'Privacy Policy'
            : legalDoc === 'terms'
            ? isAr
              ? 'شروط الخدمة'
              : 'Terms of Service'
            : isAr
            ? 'حول هات'
            : 'About HAT'
        }
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 space-y-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {legalDoc === 'about' && (
            <div className="flex flex-col items-center text-center gap-3 pb-2">
              <div className="w-14 h-14 rounded-2xl bg-[#111426] text-white flex items-center justify-center">
                <HatLogo size={34} />
              </div>
              <div className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                HATK — Connect Your World
              </div>
              <p>
                {isAr
                  ? 'منصة تواصل اجتماعي مستقلة تجمع بين النشر المرئي، والريلز القصيرة، والمجتمعات، والمراسلة المشفرة.'
                  : 'An independent social platform uniting visual storytelling, Reels, communities, audio spaces, and end-to-end encrypted messaging.'}
              </p>
            </div>
          )}
          {legalDoc === 'help' && (
            <ul className="space-y-2 list-disc ps-5">
              <li>{isAr ? 'استخدم تبويب ريلز في الشريط السفلي لمشاهدة ونشر المقاطع القصيرة.' : 'Use the Reels tab in the bottom bar to browse and publish vertical moments.'}</li>
              <li>{isAr ? 'تستخدم المحادثات السرية تشفير ECDH P-256 و AES-GCM على جهازك.' : 'Secret Chats use ECDH P-256 + AES-GCM device keys never stored in plaintext.'}</li>
              <li>{isAr ? 'يمكنك تصدير جميع بياناتك في أي وقت من قسم البيانات والتخزين.' : 'Export your full account JSON anytime from Data & Storage.'}</li>
            </ul>
          )}
          {legalDoc === 'guidelines' && (
            <p>
              {isAr
                ? 'يحافظ مجتمع هاتك على الاحترام المتبادل، وحماية الخصوصية، ومنع الانتحال والمحتوى الضار. استخدم أداة الإبلاغ في أي منشور أو من الإعدادات للمراجعة.'
                : 'HATK fosters respectful expression, authentic identities, and zero tolerance for harassment, spam, or impersonation. Use Report tools to alert moderators.'}
            </p>
          )}
          {legalDoc === 'privacy' && (
            <p>
              {isAr
                ? 'تُحفظ بيانات حسابك وتفضيلاتك بأمان في قواعد بيانات مشفرة، وتبقى مفاتيح المحادثات السرية على جهازك فقط. لا تبيع منصة هاتك بيانات المستخدمين.'
                : 'Your account data and preferences are securely persisted, and Secret Chat keys stay on your device. HATK never sells personal data to third parties.'}
            </p>
          )}
          {legalDoc === 'terms' && (
            <p>
              {isAr
                ? 'باستخدامك منصة HATK فإنك توافق على الالتزام بإرشادات المجتمع واحترام حقوق الملكية الفكرية ومسؤولية المحتوى المنشور عبر حسابك.'
                : 'By using HATK, you agree to uphold our Community Guidelines, respect intellectual property, and remain responsible for content published through your account.'}
            </p>
          )}
        </div>
      </BottomSheetDialog>
    </div>
  );
};
