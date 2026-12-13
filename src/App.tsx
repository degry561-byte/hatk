import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Calendar,
  Clapperboard,
  Compass,
  Globe,
  Hash,
  Home,
  LogIn,
  LogOut,
  MessageSquare,
  MessageSquareText,
  Moon,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { ComposerModal } from './components/ComposerModal';
import { CreateMenuSheet } from './components/CreateMenuSheet';
import { ExploreView } from './components/ExploreView';
import { HatLogo, HatkWordmark } from './components/HatLogo';
import { MediaAvatar } from './components/MediaAvatar';
import { MessagesView } from './components/MessagesView';
import { NotificationsView } from './components/NotificationsView';
import { PostCard } from './components/PostCard';
import { ProfileView } from './components/ProfileView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReelsView } from './components/ReelsView';
import { type SettingsCategory } from './components/SettingsView';
import { StoriesBar } from './components/StoriesBar';
import { VoiceView } from './components/VoiceView';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './components/ui/HatPrimitives';
import { useAndroidSystem } from './hooks/useAndroidSystem';
import { translations } from './i18n/translations';
import {
  apiFetch,
  getApiBaseUrl,
  getCustomApiUrl,
  getFreshToken,
  getWebSocketUrl,
  isStandaloneMobileMode,
  setCustomApiUrl,
  setMemoryToken,
} from './lib/apiClient';

import {
  ComposerPostType,
  FeedMode,
  HatNotification,
  HatPost,
  HatSpace,
  HatStory,
  HatUser,
  Language,
  NavSection,
  ThemeMode,
  UserPreferences,
} from './types/hat';

export default function App() {
  const [lang, setLang] = useState<Language>('ar');
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>('dark');
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [fontSize, setFontSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [compactMode, setCompactMode] = useState(false);
  const [nav, setNav] = useState<NavSection>('home');
  const [feedMode, setFeedMode] = useState<FeedMode>('foryou');
  const [homeMediaFilter, setHomeMediaFilter] = useState<'all' | 'photo' | 'album' | 'video'>('all');
  const [curatedTab, setCuratedTab] = useState<string>('all');
  const [curatedItemsList, setCuratedItemsList] = useState<any[]>([]);
  const [activeHashtag, setActiveHashtag] = useState('');

  const [currentUser, setCurrentUser] = useState<HatUser | null>(null);
  const [userPreferences, setUserPreferences] = useState<UserPreferences | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileUserId, setProfileUserId] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory | null>(null);

  const theme: ThemeMode =
    themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;

  const [posts, setPosts] = useState<HatPost[]>([]);
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stories, setStories] = useState<HatStory[]>([]);
  const [spaces, setSpaces] = useState<HatSpace[]>([]);
  const [trendingTags, setTrendingTags] = useState<Array<{ tag: string; count: number }>>([]);
  const [notifications, setNotifications] = useState<HatNotification[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [feedError, setFeedError] = useState('');

  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDefaultType, setComposerDefaultType] = useState<ComposerPostType>('text');
  const [quotePost, setQuotePost] = useState<HatPost | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [serverConfigOpen, setServerConfigOpen] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => {
    try {
      return getCustomApiUrl() || getApiBaseUrl();
    } catch {
      return '';
    }
  });
  const [serverUrlSaved, setServerUrlSaved] = useState('');

  // WebSocket state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsLastEvent, setWsLastEvent] = useState<any>(null);

  const t = translations[lang];

  // Listen to OS color scheme for System Default appearance
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync HTML dir, lang, font-size, and dark class
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.style.fontSize =
      fontSize === 'small' ? '14px' : fontSize === 'large' ? '18px' : '16px';
  }, [fontSize]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Native Android status bar & hardware back button navigation
  const handleHardwareBack = useCallback(() => {
    if (composerOpen) {
      setComposerOpen(false);
      setQuotePost(null);
      return true;
    }
    if (createMenuOpen) {
      setCreateMenuOpen(false);
      return true;
    }
    if (authModalOpen) {
      setAuthModalOpen(false);
      return true;
    }
    if (nav === 'profile' && settingsOpen) {
      if (settingsCategory) {
        setSettingsCategory(null);
      } else {
        setSettingsOpen(false);
      }
      return true;
    }
    if (nav !== 'home') {
      setNav('home');
      return true;
    }
    if (activeHashtag) {
      setActiveHashtag('');
      return true;
    }
    return false;
  }, [composerOpen, createMenuOpen, authModalOpen, nav, settingsOpen, settingsCategory, activeHashtag]);

  useAndroidSystem(theme, handleHardwareBack);

  const checkAuthSession = useCallback(async () => {
    try {
      const token = localStorage.getItem('hat_session_token');
      if (!token) {
        setAuthReady(true);
        return;
      }
      setMemoryToken(token);
      const res = await apiFetch<{ user: HatUser; preferences?: UserPreferences | null }>('/api/auth/me');
      if (res?.user) {
        setCurrentUser(res.user);
        if (res.preferences) {
          setUserPreferences(res.preferences);
          const ext = res.preferences.extendedSettings;
          if (ext?.themePreference) setThemeMode(ext.themePreference);
          if (ext?.languagePreference) setLang(ext.languagePreference);
          if (ext?.fontSize) setFontSize(ext.fontSize);
          if (typeof ext?.compactMode === 'boolean') setCompactMode(ext.compactMode);
        }
      } else {
        setMemoryToken(null);
        setCurrentUser(null);
      }
    } catch {
      setMemoryToken(null);
      setCurrentUser(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    checkAuthSession();
  }, [checkAuthSession]);

  // WebSocket connection when authenticated against a remote/web backend
  useEffect(() => {
    if (!currentUser || isStandaloneMobileMode()) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connect = async () => {
      const token = await getFreshToken();
      if (!token || cancelled) return;

      let wsUrl: string;
      try {
        wsUrl = getWebSocketUrl();
      } catch (err: any) {
        setFeedError((prev) => prev || err?.message || 'WebSocket URL configuration error');
        return;
      }

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          setWsLastEvent(data);
          if (data.type === 'notification:new' && data.notification) {
            setNotifications((prev) => [data.notification, ...prev]);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [currentUser?.id]);

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const loadHomeData = async () => {
    setLoadingFeed(true);
    setFeedError('');
    try {
      const [feedResult, storiesResult, expResult, spacesResult, curatedResult] = await Promise.allSettled([
        apiFetch<{ posts: HatPost[]; hasMore?: boolean }>(
          `/api/feed?mode=${feedMode}&limit=40&offset=0${
            activeHashtag ? `&hashtag=${encodeURIComponent(activeHashtag)}` : ''
          }`
        ),
        apiFetch<{ stories: HatStory[] }>('/api/stories'),
        apiFetch<{ trendingHashtags: Array<{ tag: string; count: number }> }>('/api/explore'),
        apiFetch<{ spaces: HatSpace[] }>('/api/spaces'),
        apiFetch<{ items: any[] }>(`/api/curated-feed?tab=${curatedTab}`),
      ]);

      if (feedResult.status === 'fulfilled') {
        setPosts(feedResult.value.posts || []);
        setFeedHasMore(Boolean(feedResult.value.hasMore));
      }
      if (storiesResult.status === 'fulfilled') {
        setStories(storiesResult.value.stories || []);
      }
      if (expResult.status === 'fulfilled') {
        setTrendingTags(expResult.value.trendingHashtags || []);
      }
      if (spacesResult.status === 'fulfilled') {
        setSpaces(spacesResult.value.spaces || []);
      }
      if (curatedResult.status === 'fulfilled') {
        setCuratedItemsList(curatedResult.value.items || []);
      }

      if (feedResult.status === 'rejected' && curatedResult.status === 'rejected') {
        throw feedResult.reason || curatedResult.reason;
      } else if (feedResult.status === 'rejected') {
        setFeedError(
          (feedResult.reason as any)?.message ||
            (lang === 'ar' ? 'تعذر تحميل التغذية الإخبارية.' : 'Failed to load feed.')
        );
      }

      if (currentUser) {
        try {
          const notifRes = await apiFetch<{ notifications: HatNotification[] }>(
            '/api/notifications'
          );
          setNotifications(notifRes.notifications);
        } catch {
          // non-fatal notifications load failure
        }
      }
    } catch (err: any) {
      console.error(err);
      setFeedError(
        err?.message ||
          (lang === 'ar' ? 'تعذر تحميل التغذية الإخبارية.' : 'Failed to load feed.')
      );
    } finally {
      setLoadingFeed(false);
    }
  };

  const handleLoadMorePosts = async () => {
    if (loadingMore || !feedHasMore) return;
    setLoadingMore(true);
    try {
      const res = await apiFetch<{ posts: HatPost[]; hasMore?: boolean }>(
        `/api/feed?mode=${feedMode}&limit=40&offset=${posts.length}${
          activeHashtag ? `&hashtag=${encodeURIComponent(activeHashtag)}` : ''
        }`
      );
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const next = (res.posts || []).filter((p) => !seen.has(p.id));
        return [...prev, ...next];
      });
      setFeedHasMore(Boolean(res.hasMore));
    } catch {
      // non-fatal load more failure
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (authReady) {
      loadHomeData();
    }
  }, [authReady, feedMode, curatedTab, activeHashtag, currentUser?.id]);

  const handleLogin = async (e?: React.FormEvent, overrideIdentifier?: string, overridePassword?: string) => {
    if (e) e.preventDefault();
    if (authLoading) return;
    setAuthError('');
    setAuthLoading(true);
    try {
      const id = overrideIdentifier !== undefined ? overrideIdentifier : loginIdentifier;
      const pass = overridePassword !== undefined ? overridePassword : loginPassword;
      const res = await apiFetch<{ token: string; user: HatUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: id, password: pass }),
      });
      setMemoryToken(res.token);
      setCurrentUser(res.user);
      setAuthModalOpen(false);
      loadHomeData();
    } catch (err: any) {
      setAuthError(err?.message || (lang === 'ar' ? 'فشل تسجيل الدخول' : 'Login failed'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authLoading) return;
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: HatUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: regUsername,
          email: regEmail,
          password: regPassword,
          displayName: regDisplayName || regUsername,
        }),
      });
      setMemoryToken(res.token);
      setCurrentUser(res.user);
      setAuthModalOpen(false);
      loadHomeData();
    } catch (err: any) {
      setAuthError(err?.message || (lang === 'ar' ? 'فشل إنشاء الحساب' : 'Registration failed'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setMemoryToken(null);
    setCurrentUser(null);
    setUserPreferences(null);
    setSettingsOpen(false);
    setSettingsCategory(null);
    setNav('home');
  };

  const openProfile = (userId: number) => {
    setProfileUserId(userId);
    setSettingsOpen(false);
    setSettingsCategory(null);
    setNav('profile');
  };

  const openCreateMenu = () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setCreateMenuOpen(true);
  };

  // HOME strictly displays photo posts, albums, and regular video posts only (non-short-form)
  const homePosts = posts.filter((p) => {
    const isHomeType =
      p.postType === 'photo' ||
      p.postType === 'album' ||
      (p.postType === 'video' && !p.isShortVideo);
    if (!isHomeType) return false;
    if (homeMediaFilter === 'all') return true;
    return p.postType === homeMediaFilter;
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'moderator';

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F6F7FA] dark:bg-[#050507] text-[#0B0C10] dark:text-[#F5F7FA] transition-colors">
      {/* Branded HATK Splash Overlay while checking session */}
      <AnimatePresence>
        {!authReady && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-[100] bg-[#050507] flex flex-col items-center justify-center gap-5 px-6"
          >
            <div className="relative flex items-center justify-center">
              <div className="absolute -inset-8 rounded-full bg-[#E11D48]/20 blur-2xl" />
              <img
                src="/pwa-192x192.png"
                alt="HATK"
                className="relative w-24 h-24 rounded-3xl ring-2 ring-[#E11D48]/50 shadow-2xl shadow-[#E11D48]/30"
              />
            </div>
            <HatkWordmark size="lg" />
            <div className="w-28 h-1 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#EF4444] to-[#E11D48] animate-pulse" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Luxury Obsidian Top Bar */}
      <header className="lg:hidden sticky top-0 inset-x-0 w-full max-w-full z-30 pt-safe px-safe bg-white/95 dark:bg-[#050507]/90 backdrop-blur-xl border-b border-slate-900/[0.07] dark:border-white/[0.08] overflow-hidden">
        <div className="h-[54px] px-2.5 sm:px-3.5 w-full min-w-0 flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveHashtag('');
              setNav('home');
            }}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 min-w-0"
          >
            <HatLogo size={26} />
            <HatkWordmark size="sm" />
          </button>

          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0 shrink-0">
            {!currentUser && authReady && (
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthModalOpen(true);
                }}
                className="min-h-[34px] px-2 sm:px-2.5 rounded-xl bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1 whitespace-nowrap shadow-sm shadow-[#E11D48]/30"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>{t.signInShort}</span>
              </button>
            )}
            <PWAInstallButton lang={lang} compact />
            <button
              type="button"
              onClick={() => setNav('explore')}
              className={`min-h-[36px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                nav === 'explore'
                  ? 'bg-[#E11D48]/15 text-[#E11D48]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]'
              }`}
              aria-label={t.explore}
            >
              <Search className="w-4 h-4" />
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setNav('admin')}
                className={`min-h-[36px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  nav === 'admin'
                    ? 'bg-[#E11D48]/15 text-[#E11D48]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                aria-label="Admin Dashboard"
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
              className="min-h-[36px] px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              {lang === 'ar' ? 'EN' : 'AR'}
            </button>
            <button
              type="button"
              onClick={() => setThemeMode(theme === 'light' ? 'dark' : 'light')}
              className="min-h-[36px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setNav('notifications')}
              className={`relative min-h-[36px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                nav === 'notifications'
                  ? 'bg-[#E11D48]/15 text-[#E11D48]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]'
              }`}
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -end-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#E11D48] text-white text-[9px] font-bold tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-[#050507]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Desktop + Mobile Container */}
      <div
        className={`w-full max-w-[1380px] mx-auto px-2.5 sm:px-6 lg:px-8 flex ${
          compactMode ? 'gap-4' : 'gap-6'
        } pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:pb-10 pt-3 lg:pt-6`}
      >
        {/* Desktop Left Rail */}
        <aside className="hidden lg:flex flex-col justify-between w-[248px] shrink-0 sticky top-6 h-[calc(100vh-3rem)]">
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => {
                setActiveHashtag('');
                setNav('home');
              }}
              className="flex items-center gap-3 px-3 group"
            >
              <HatLogo size={38} />
              <div className="text-start">
                <HatkWordmark size="md" />
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {t.brandTagline}
                </div>
              </div>
            </button>

            {/* Exact 7-section desktop navigation: HOME | VOICE | CHAT | CREATE (+) | REELS | EXPLORE | PROFILE */}
            <nav className="space-y-1">
              {[
                { id: 'home', label: t.home, icon: Home },
                { id: 'voice', label: t.voice, icon: MessageSquareText },
                { id: 'chat', label: t.chat, icon: MessageSquare },
                { id: 'create', label: t.create, icon: Plus, isCreateAction: true },
                { id: 'reels', label: t.reels, icon: Clapperboard },
                { id: 'explore', label: t.explore, icon: Compass },
                { id: 'profile', label: t.profile, icon: User },
              ].map((item) => {
                const Icon = item.icon;
                if (item.isCreateAction) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={openCreateMenu}
                      className="w-full my-2 min-h-[46px] px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white shadow-lg shadow-[#E11D48]/30 flex items-center justify-center gap-2 text-sm font-bold transition-transform active:scale-[0.98] whitespace-nowrap"
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                }
                const active = nav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'profile') {
                        setProfileUserId(null);
                        setSettingsOpen(false);
                        setSettingsCategory(null);
                      }
                      setNav(item.id as NavSection);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/30'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#111216]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </span>
                  </button>
                );
              })}

              <div className="pt-2 mt-2 border-t border-slate-900/[0.07] dark:border-white/[0.08] space-y-1">
                <button
                  type="button"
                  onClick={() => setNav('notifications')}
                  className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl flex items-center justify-between text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                    nav === 'notifications'
                      ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/30'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#111216]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Bell className="w-4 h-4 shrink-0" />
                    {t.notifications}
                  </span>
                  {unreadCount > 0 && (
                    <span
                      className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                        nav === 'notifications'
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E11D48]/15 text-[#E11D48]'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setNav('admin')}
                    className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                      nav === 'admin'
                        ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/30'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#111216]'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    {t.admin}
                  </button>
                )}
              </div>
            </nav>
          </div>

          <div className="space-y-3">
            <PWAInstallButton lang={lang} />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
                className="min-h-[40px] py-2 px-3 rounded-xl bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/[0.08] text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-[#E11D48]/40 transition-colors"
              >
                <Globe className="w-3.5 h-3.5 text-[#E11D48]" />
                {t.languageLabel}
              </button>

              <button
                type="button"
                onClick={() => setThemeMode(theme === 'light' ? 'dark' : 'light')}
                className="min-h-[40px] py-2 px-3 rounded-xl bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/[0.08] text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-[#E11D48]/40 transition-colors"
              >
                {theme === 'light' ? (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#E11D48]" />
                    {t.darkMode}
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5 text-slate-300" />
                    {t.lightMode}
                  </>
                )}
              </button>
            </div>

            {currentUser ? (
              <SurfaceCard className="p-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openProfile(currentUser.id)}
                  className="flex items-center gap-2.5 min-w-0 text-start"
                >
                  <MediaAvatar
                    src={currentUser.avatarUrl}
                    name={currentUser.displayName}
                    size="sm"
                    isOnline
                    crimsonRing
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {currentUser.displayName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      @{currentUser.username}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title={t.signOut}
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-[#E11D48] transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </SurfaceCard>
            ) : (
              <ActionButton onClick={() => setAuthModalOpen(true)} className="w-full">
                <LogIn className="w-4 h-4" />
                {t.signInGoogle}
              </ActionButton>
            )}
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 w-full min-w-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={nav}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="w-full min-w-0"
            >
              {nav === 'home' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 w-full min-w-0">
                  {/* Feed Column */}
                  <div className="min-w-0 w-full xl:col-span-8 space-y-4">
                    {/* Stories */}
                    <SurfaceCard className="p-3 sm:p-4">
                      <StoriesBar
                        stories={stories}
                        currentUser={currentUser}
                        lang={lang}
                        onRefresh={loadHomeData}
                        onRequireAuth={() => setAuthModalOpen(true)}
                        onOpenProfile={openProfile}
                      />
                    </SurfaceCard>

                    {/* Quick Compose + Smart Feed Tabs */}
                    <SurfaceCard className="p-3 sm:p-3.5 space-y-3">
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 w-full">
                        <MediaAvatar
                          src={currentUser?.avatarUrl}
                          name={currentUser?.displayName || 'HATK'}
                          size="sm"
                          crimsonRing={Boolean(currentUser)}
                        />
                        <button
                          type="button"
                          onClick={openCreateMenu}
                          className="flex-1 min-w-0 min-h-[42px] px-3.5 sm:px-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.06] dark:border-white/[0.08] text-start text-xs sm:text-sm text-slate-500 dark:text-slate-400 hover:border-[#E11D48]/40 transition-colors truncate"
                        >
                          {lang === 'ar'
                            ? 'شارك صورة، ألبوم صور، أو فيديو في الرئيسية...'
                            : 'Share a photo, album, or regular video to Home...'}
                        </button>
                        <ActionButton
                          size="sm"
                          onClick={openCreateMenu}
                          className="hidden sm:inline-flex"
                        >
                          <Plus className="w-4 h-4" />
                          {lang === 'ar' ? 'نشر' : 'Create'}
                        </ActionButton>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <SegmentedTabs
                          value={feedMode}
                          onChange={(id) => setFeedMode(id as FeedMode)}
                          items={[
                            { id: 'foryou', label: t.forYou },
                            { id: 'following', label: t.following },
                            { id: 'latest', label: t.latest },
                          ]}
                        />

                        {activeHashtag && (
                          <button
                            type="button"
                            onClick={() => setActiveHashtag('')}
                            className="text-xs font-semibold text-[#E11D48] hover:underline px-2 py-1"
                          >
                            #{activeHashtag} · {lang === 'ar' ? 'إلغاء' : 'Clear'}
                          </button>
                        )}
                      </div>

                      {/* Strict Home Media Type Filters: Photos, Albums, Regular Videos */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {[
                          { id: 'all', label: lang === 'ar' ? 'كل الوسائط' : 'All Media' },
                          { id: 'photo', label: lang === 'ar' ? 'الصور' : 'Photos' },
                          { id: 'album', label: lang === 'ar' ? 'الألبومات' : 'Albums' },
                          { id: 'video', label: lang === 'ar' ? 'الفيديوهات' : 'Videos' },
                        ].map((chip) => {
                          const active = homeMediaFilter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() =>
                                setHomeMediaFilter(chip.id as 'all' | 'photo' | 'album' | 'video')
                              }
                              className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                                active
                                  ? 'bg-[#E11D48]/15 text-[#E11D48] border border-[#E11D48]/30'
                                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                      </div>
                      {/* Curated Platform Content Tabs (All, HATK, Instagram, X, News, Tech, Sports, Entertainment) */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.06]">
                        {[
                          { id: 'all', label: lang === 'ar' ? 'الكل' : 'All' },
                          { id: 'hatk', label: 'HATK' },
                          { id: 'instagram', label: 'Instagram' },
                          { id: 'x', label: 'X' },
                          { id: 'news', label: lang === 'ar' ? 'الأخبار' : 'News' },
                          { id: 'tech', label: lang === 'ar' ? 'التقنية' : 'Tech' },
                          { id: 'sports', label: lang === 'ar' ? 'الرياضة' : 'Sports' },
                          { id: 'entertainment', label: lang === 'ar' ? 'الترفيه' : 'Entertainment' },
                        ].map((tabItem) => {
                          const active = curatedTab === tabItem.id;
                          return (
                            <button
                              key={tabItem.id}
                              type="button"
                              onClick={() => setCuratedTab(tabItem.id)}
                              className={`min-h-[32px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                                active
                                  ? 'bg-gradient-to-r from-[#EF4444] to-[#E11D48] text-white shadow-sm'
                                  : 'text-slate-600 dark:text-slate-300 bg-slate-900/[0.04] dark:bg-white/[0.04] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08]'
                              }`}
                            >
                              {tabItem.label}
                            </button>
                          );
                        })}
                      </div>
                    </SurfaceCard>

                    {feedError && (
                      <ErrorBanner
                        message={feedError}
                        onRetry={loadHomeData}
                        retryLabel={lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                      />
                    )}

                    {/* Curated Items + Home Feed Posts */}
                    {loadingFeed ? (
                      <LoadingSkeleton rows={3} />
                    ) : curatedItemsList.length === 0 && homePosts.length === 0 ? (
                      <EmptyState
                        icon={Sparkles}
                        title={
                          lang === 'ar'
                            ? 'لا توجد منشورات في هذا التبويب حالياً'
                            : 'No posts in this curated feed tab yet'
                        }
                        description={
                          lang === 'ar'
                            ? 'أضف منشورات عبر لوحة المشرف أو شارك محتوى جديداً.'
                            : 'Add items via Admin Curation Console or publish content.'
                        }
                      />
                    ) : (
                      <div className="space-y-4">
                        {curatedItemsList.map((item) => (
                          <SurfaceCard key={`curated-${item.id}`} className="p-4 sm:p-5 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <img
                                  src={item.authorAvatar || '/pwa-192x192.png'}
                                  alt={item.authorName}
                                  className="w-10 h-10 rounded-full object-cover ring-2 ring-[#E11D48]/30"
                                />
                                <div>
                                  <div className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] flex items-center gap-1.5 flex-wrap">
                                    <span>{item.authorName}</span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#E11D48]/15 text-[#E11D48] uppercase">
                                      {item.source}
                                    </span>
                                    {item.isLiveFetched ? (
                                      <span className="text-[10px] font-semibold text-emerald-500 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded">
                                        {lang === 'ar' ? 'جلب حي رسمي' : 'Live Verified'}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">
                                        {lang === 'ar' ? 'محتوى تحريري' : 'Editorial'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {item.authorHandle} · {new Date(item.createdAt).toLocaleDateString()}
                                  </div>
                                </div>
                              </div>
                              {item.sourceUrl && (
                                <a
                                  href={item.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-semibold text-[#E11D48] hover:underline"
                                >
                                  {lang === 'ar' ? 'المصدر الأصلي ↗' : 'Original Source ↗'}
                                </a>
                              )}
                            </div>
                            <h3 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                              {item.title}
                            </h3>
                            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                              {item.content}
                            </p>
                            {item.mediaUrl && (
                              <div className="rounded-2xl overflow-hidden max-h-[420px] bg-black">
                                <img src={item.mediaUrl} alt={item.title} className="w-full h-full object-cover" />
                              </div>
                            )}
                          </SurfaceCard>
                        ))}

                        {homePosts.map((post) => (
                          <PostCard
                            key={post.id}
                            post={post}
                            currentUser={currentUser}
                            lang={lang}
                            onRefresh={loadHomeData}
                            onOpenProfile={openProfile}
                            onSelectHashtag={(tag) => {
                              setActiveHashtag(tag);
                              setNav('voice');
                            }}
                            onQuotePost={(p) => {
                              setQuotePost(p);
                              setComposerDefaultType('photo');
                              setComposerOpen(true);
                            }}
                            onRequireAuth={() => setAuthModalOpen(true)}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Desktop Right Pulse Rail */}
                  <aside className="hidden xl:block xl:col-span-4 space-y-5">
                    {!currentUser && (
                      <SurfaceCard className="p-5 space-y-3">
                        <div className="flex items-center gap-2.5">
                          <HatLogo size={24} />
                          <h2 className="font-display font-bold text-base">
                            {t.signInPromptTitle}
                          </h2>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {t.signInPromptDesc}
                        </p>
                        <ActionButton onClick={() => setAuthModalOpen(true)} className="w-full" size="sm">
                          {t.signInGoogle}
                        </ActionButton>
                      </SurfaceCard>
                    )}

                    <SurfaceCard className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display font-bold text-base flex items-center gap-2">
                          <Radio className="w-4 h-4 text-[#E11D48]" />
                          {t.hatSpaces}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setNav('explore')}
                          className="text-xs text-[#E11D48] font-semibold hover:underline"
                        >
                          {lang === 'ar' ? 'فتح الكل' : 'Open'}
                        </button>
                      </div>

                      {spaces.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {lang === 'ar'
                            ? 'لا توجد مساحات مباشرة حالياً.'
                            : 'No live Spaces active right now.'}
                        </p>
                      ) : (
                        spaces.slice(0, 2).map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={() => setNav('explore')}
                            className="w-full text-start p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0C0D12] hover:border-[#E11D48]/40 border border-transparent transition-colors"
                          >
                            <div className="text-[11px] font-semibold text-[#E11D48]">
                              LIVE · {sp.topic}
                            </div>
                            <div className="text-sm font-semibold mt-0.5 line-clamp-2">
                              {sp.title}
                            </div>
                            <div className="text-xs text-slate-500 mt-1">
                              {sp.host.displayName}
                            </div>
                          </button>
                        ))
                      )}
                    </SurfaceCard>

                    <SurfaceCard className="p-5 space-y-3">
                      <h2 className="font-display font-bold text-base">
                        {t.communityPulse}
                      </h2>
                      <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                        {trendingTags.slice(0, 6).map((item) => (
                          <button
                            key={item.tag}
                            type="button"
                            onClick={() => setActiveHashtag(item.tag)}
                            className="w-full py-2.5 flex items-center justify-between text-start hover:text-[#E11D48] transition-colors"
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
                  </aside>
                </div>
              )}

              {nav === 'voice' && (
                <VoiceView
                  posts={posts}
                  trendingTags={trendingTags}
                  currentUser={currentUser}
                  lang={lang}
                  feedMode={feedMode}
                  activeHashtag={activeHashtag}
                  loading={loadingFeed}
                  hasMore={feedHasMore}
                  loadingMore={loadingMore}
                  errorMsg={feedError}
                  onChangeFeedMode={setFeedMode}
                  onSelectHashtag={setActiveHashtag}
                  onRefresh={loadHomeData}
                  onLoadMore={handleLoadMorePosts}
                  onOpenProfile={openProfile}
                  onQuotePost={(p) => {
                    setQuotePost(p);
                    setComposerDefaultType('text');
                    setComposerOpen(true);
                  }}
                  onCreateVoicePost={(type) => {
                    if (!currentUser) return setAuthModalOpen(true);
                    setQuotePost(null);
                    setComposerDefaultType(type);
                    setComposerOpen(true);
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {nav === 'explore' && (
                <ExploreView
                  currentUser={currentUser}
                  lang={lang}
                  wsLastEvent={wsLastEvent}
                  onSendWs={sendWs}
                  onOpenProfile={openProfile}
                  onQuotePost={(p) => {
                    setQuotePost(p);
                    setComposerDefaultType('text');
                    setComposerOpen(true);
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onRecordSearch={async (term) => {
                    if (!currentUser) return;
                    const prev = userPreferences?.extendedSettings?.searchHistory || [];
                    if (prev[0] === term) return;
                    const nextHistory = [term, ...prev.filter((item) => item !== term)].slice(0, 10);
                    try {
                      const res = await apiFetch<{ preferences: UserPreferences }>(
                        '/api/me/preferences',
                        {
                          method: 'PATCH',
                          body: JSON.stringify({
                            extendedSettings: { searchHistory: nextHistory },
                          }),
                        }
                      );
                      if (res?.preferences) {
                        setUserPreferences(res.preferences);
                      }
                    } catch {
                      // non-fatal search history update
                    }
                  }}
                />
              )}

              {nav === 'reels' && (
                <ReelsView
                  currentUser={currentUser}
                  lang={lang}
                  onOpenProfile={openProfile}
                  onQuotePost={(p) => {
                    setQuotePost(p);
                    setComposerDefaultType('moment');
                    setComposerOpen(true);
                  }}
                  onCreateReel={() => {
                    if (!currentUser) return setAuthModalOpen(true);
                    setQuotePost(null);
                    setComposerDefaultType('moment');
                    setComposerOpen(true);
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onSelectHashtag={(tag) => {
                    setActiveHashtag(tag);
                    setNav('voice');
                  }}
                />
              )}

              {nav === 'chat' && (
                <MessagesView
                  currentUser={currentUser}
                  lang={lang}
                  wsLastEvent={wsLastEvent}
                  onSendWs={sendWs}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {nav === 'notifications' && (
                <NotificationsView
                  currentUser={currentUser}
                  notifications={notifications}
                  lang={lang}
                  onRefresh={loadHomeData}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {nav === 'profile' && (
                <ProfileView
                  profileUserId={profileUserId}
                  currentUser={currentUser}
                  preferences={userPreferences}
                  lang={lang}
                  themeMode={themeMode}
                  fontSize={fontSize}
                  compactMode={compactMode}
                  settingsOpen={settingsOpen}
                  settingsCategory={settingsCategory}
                  onOpenSettings={() => {
                    setSettingsCategory(null);
                    setSettingsOpen(true);
                  }}
                  onCloseSettings={() => {
                    setSettingsCategory(null);
                    setSettingsOpen(false);
                  }}
                  onSelectSettingsCategory={setSettingsCategory}
                  onPreferencesUpdated={setUserPreferences}
                  onUserUpdated={setCurrentUser}
                  onChangeLanguage={setLang}
                  onChangeThemeMode={setThemeMode}
                  onChangeFontSize={setFontSize}
                  onChangeCompactMode={setCompactMode}
                  onProfileUpdated={async () => {
                    const me = await apiFetch<{ user: HatUser }>('/api/me');
                    setCurrentUser(me.user);
                  }}
                  onOpenProfile={openProfile}
                  onQuotePost={(p) => {
                    setQuotePost(p);
                    setComposerOpen(true);
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onSignedOut={handleSignOut}
                />
              )}

              {nav === 'admin' && (
                <AdminDashboardView currentUser={currentUser} lang={lang} />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* 7-Item Android-Optimized Mobile Bottom Navigation Bar:
          HOME | VOICE | CHAT | CREATE (+) | REELS | EXPLORE | PROFILE */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 pb-safe px-safe bg-white/95 dark:bg-[#08090C]/95 backdrop-blur-xl border-t border-slate-900/[0.08] dark:border-white/[0.08]"
      >
        <div className="h-[66px] grid grid-cols-7 items-center px-1 max-w-full">
          {[
            { id: 'home', label: t.home, icon: Home, action: () => setNav('home') },
            {
              id: 'voice',
              label: t.voice,
              icon: MessageSquareText,
              action: () => setNav('voice'),
            },
            { id: 'chat', label: t.chat, icon: MessageSquare, action: () => setNav('chat') },
            {
              id: 'create',
              label: t.create,
              icon: Plus,
              isPrimaryCreate: true,
              action: openCreateMenu,
            },
            { id: 'reels', label: t.reels, icon: Clapperboard, action: () => setNav('reels') },
            { id: 'explore', label: t.explore, icon: Compass, action: () => setNav('explore') },
            {
              id: 'profile',
              label: t.profile,
              icon: User,
              action: () => {
                setProfileUserId(null);
                setSettingsOpen(false);
                setSettingsCategory(null);
                setNav('profile');
              },
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            if (item.isPrimaryCreate) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.action}
                  aria-label={item.label}
                  className="min-h-[48px] min-w-0 flex flex-col items-center justify-center active:scale-95 transition-transform"
                >
                  <div className="w-12 h-12 -mt-3 rounded-full bg-gradient-to-br from-[#FF2A4D] via-[#E11D48] to-[#9F1239] text-white shadow-[0_0_20px_rgba(225,29,72,0.55)] ring-4 ring-white dark:ring-[#050507] flex items-center justify-center">
                    <Icon className="w-6 h-6 stroke-[2.5]" />
                  </div>
                </button>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                className={`relative min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all ${
                  active
                    ? 'text-[#E11D48]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0.5 w-5 h-0.5 rounded-full bg-[#E11D48]" />
                )}
                <Icon className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0" />
                <span className="text-[9.5px] sm:text-[10px] leading-none font-semibold tracking-tight truncate max-w-full whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Central CREATE (+) Action Menu */}
      <CreateMenuSheet
        open={createMenuOpen}
        lang={lang}
        onClose={() => setCreateMenuOpen(false)}
        onSelectType={(type) => {
          setQuotePost(null);
          setComposerDefaultType(type);
          setComposerOpen(true);
        }}
      />

      {/* Unified Create Composer */}
      <ComposerModal
        open={composerOpen}
        lang={lang}
        quotePost={quotePost}
        defaultType={composerDefaultType}
        onClose={() => {
          setComposerOpen(false);
          setQuotePost(null);
        }}
        onPublished={loadHomeData}
      />

      {/* Sign-In / Register Modal */}
      <BottomSheetDialog
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-6 space-y-4 text-start">
          <div className="flex items-center space-x-3 rtl:space-x-reverse">
            <HatLogo size={46} />
            <div>
              <h2 className="font-display font-bold text-lg text-[#0B0C10] dark:text-[#F5F7FA]">
                {lang === 'ar' ? 'تسجيل الدخول إلى HATK' : 'Sign in to HATK'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'مصادقة محلية آمنة ومشفرة بالكامل' : 'Secure local authentication with Argon2id'}
              </p>
            </div>
          </div>

          <div className="flex rounded-xl bg-slate-100 dark:bg-[#0C0D12] border border-slate-900/[0.06] dark:border-white/[0.08] p-1">
            <button
              type="button"
              onClick={() => {
                setAuthError('');
                setAuthTab('login');
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                authTab === 'login'
                  ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthError('');
                setAuthTab('register');
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                authTab === 'register'
                  ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {lang === 'ar' ? 'حساب جديد' : 'Register'}
            </button>
          </div>

          {authError && <ErrorBanner message={authError} />}

          {authTab === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'اسم المستخدم أو البريد الإلكتروني' : 'Username or Email'}
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder={lang === 'ar' ? 'username أو name@example.com' : 'username or email'}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <ActionButton type="submit" disabled={authLoading} className="w-full">
                <LogIn className="w-4 h-4" />
                {authLoading ? (lang === 'ar' ? 'جارٍ تسجيل الدخول...' : 'Signing in...') : (lang === 'ar' ? 'تسجيل الدخول' : 'Sign In')}
              </ActionButton>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'اسم المستخدم (أحرف إنجليزية وأرقام فقط)' : 'Username (letters & numbers)'}
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  required
                  placeholder="e.g. hatk_user"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'الاسم المعروض' : 'Display Name'}
                </label>
                <input
                  type="text"
                  autoComplete="name"
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder={lang === 'ar' ? 'الاسم الظاهر في حسابك' : 'e.g. HATK Member'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  required
                  placeholder="user@hatk.app"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Password (min 6 chars)'}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                />
              </div>
              <ActionButton type="submit" disabled={authLoading} className="w-full">
                {authLoading ? (lang === 'ar' ? 'جارٍ إنشاء الحساب...' : 'Creating account...') : (lang === 'ar' ? 'إنشاء حساب جديد' : 'Create Account')}
              </ActionButton>
            </form>
          )}

          {/* Optional Server Endpoint Setting for Native Android App */}
          {(Capacitor.isNativePlatform() || authError) && (
            <div className="pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.08] space-y-2">
              {isStandaloneMobileMode() && (
                <div className="text-[11px] text-emerald-500/90 font-medium">
                  {lang === 'ar'
                    ? '✓ وضع الهاتف المحلي مفعّل — يعمل التطبيق مباشرة بدون خادم خارجي.'
                    : '✓ On-Device Local Mode active — works offline without an external server.'}
                </div>
              )}
              <button
                type="button"
                onClick={() => setServerConfigOpen((v) => !v)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-[#E11D48] font-medium flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" />
                {lang === 'ar' ? 'إعداد رابط الخادم السحابي (اختياري)' : 'Configure Cloud Server URL (Optional)'}
              </button>
              {serverConfigOpen && (
                <div className="mt-2 space-y-2">
                  <input
                    type="url"
                    dir="ltr"
                    value={serverUrlInput}
                    onChange={(e) => {
                      setServerUrlInput(e.target.value);
                      setServerUrlSaved('');
                    }}
                    placeholder="https://your-hatk-server.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0C0D12] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          setCustomApiUrl(serverUrlInput);
                          setAuthError('');
                          setServerUrlSaved(
                            serverUrlInput.trim()
                              ? (lang === 'ar' ? 'تم حفظ رابط الخادم' : 'Server URL saved')
                              : (lang === 'ar' ? 'تم تفعيل وضع الهاتف المحلي' : 'Local device mode active')
                          );
                          loadHomeData();
                        } catch (err: any) {
                          setAuthError(err?.message || 'Invalid URL');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#E11D48]/15 text-[#E11D48] text-xs font-semibold"
                    >
                      {lang === 'ar' ? 'حفظ والاتصال' : 'Save & Connect'}
                    </button>
                    {Capacitor.isNativePlatform() && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomApiUrl('');
                          setServerUrlInput('');
                          setAuthError('');
                          setCurrentUser(null);
                          setServerUrlSaved(
                            lang === 'ar'
                              ? 'تم التبديل إلى وضع الهاتف المحلي'
                              : 'Switched to local device mode'
                          );
                          loadHomeData();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-semibold"
                      >
                        {lang === 'ar' ? 'استخدام وضع الهاتف المحلي' : 'Use Local Device Mode'}
                      </button>
                    )}
                  </div>
                  {serverUrlSaved && (
                    <div className="text-[11px] text-emerald-500 font-medium">{serverUrlSaved}</div>
                  )}
                </div>
              )}
            </div>
          )}

          <ActionButton
            variant="ghost"
            size="sm"
            onClick={() => setAuthModalOpen(false)}
            className="w-full"
          >
            {t.cancel}
          </ActionButton>
        </div>
      </BottomSheetDialog>
    </div>
  );
}
