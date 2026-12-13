import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard,
  Compass,
  Eye,
  Flag,
  Globe,
  Hash,
  Image as ImageIcon,
  Lock,
  MessageSquareText,
  Mic,
  MicOff,
  Plus,
  Power,
  Radio,
  Search,
  Send,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import {
  HatChannel,
  HatCommunity,
  HatPost,
  HatSpace,
  HatUser,
  Language,
} from '../types/hat';
import { CommunityDetailSheet } from './CommunityDetailSheet';
import { MediaAvatar, ResilientMediaImage, VerifiedBadge } from './MediaAvatar';
import { PostCard } from './PostCard';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface ExploreViewProps {
  currentUser: HatUser | null;
  lang: Language;
  wsLastEvent: any;
  onSendWs: (payload: Record<string, unknown>) => void;
  onOpenProfile: (userId: number) => void;
  onQuotePost: (post: HatPost) => void;
  onRequireAuth: () => void;
  onRecordSearch?: (term: string) => void;
}

type ExploreTab =
  | 'discover'
  | 'media'
  | 'voice'
  | 'videos'
  | 'people'
  | 'communities'
  | 'channels'
  | 'spaces';

const CATEGORY_FILTERS = [
  { id: 'all', en: 'All Categories', ar: 'كل التصنيفات', keywords: [] as string[] },
  {
    id: 'tech',
    en: 'Technology & Privacy',
    ar: 'التقنية والخصوصية',
    keywords: ['tech', 'privacy', 'ai', 'code', 'security', 'crypto', 'hat', 'تقنية', 'برمجة', 'ذكاء'],
  },
  {
    id: 'design',
    en: 'Design & Visuals',
    ar: 'التصميم والمرئيات',
    keywords: ['design', 'ui', 'ux', 'art', 'minimal', 'photo', 'تصميم', 'فن', 'صورة'],
  },
  {
    id: 'community',
    en: 'Community & Culture',
    ar: 'المجتمع والثقافة',
    keywords: ['community', 'culture', 'talk', 'discussion', 'news', 'مجتمع', 'ثقافة', 'نقاش'],
  },
  {
    id: 'creators',
    en: 'Creators & Media',
    ar: 'صناع المحتوى',
    keywords: ['video', 'reel', 'film', 'creator', 'music', 'فيديو', 'ريلز', 'محتوى'],
  },
];

export const ExploreView: React.FC<ExploreViewProps> = ({
  currentUser,
  lang,
  wsLastEvent,
  onSendWs,
  onOpenProfile,
  onQuotePost,
  onRequireAuth,
  onRecordSearch,
}) => {
  const [tab, setTab] = useState<ExploreTab>('discover');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [activeHashtag, setActiveHashtag] = useState('');
  const [trendingTags, setTrendingTags] = useState<Array<{ tag: string; count: number }>>([]);
  const [posts, setPosts] = useState<HatPost[]>([]);
  const [shortVideos, setShortVideos] = useState<HatPost[]>([]);
  const [people, setPeople] = useState<HatUser[]>([]);
  const [communities, setCommunities] = useState<HatCommunity[]>([]);
  const [channels, setChannels] = useState<HatChannel[]>([]);
  const [spaces, setSpaces] = useState<HatSpace[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Creation states
  const [newCommOpen, setNewCommOpen] = useState(false);
  const [commName, setCommName] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [commCat, setCommCat] = useState('Design');
  const [commIsPrivate, setCommIsPrivate] = useState(false);
  const [selectedCommunityId, setSelectedCommunityId] = useState<number | null>(null);

  const [newChanOpen, setNewChanOpen] = useState(false);
  const [chanName, setChanName] = useState('');
  const [chanDesc, setChanDesc] = useState('');
  const [broadcastInputs, setBroadcastInputs] = useState<Record<number, string>>({});

  // HAT Spaces & Live Stream state
  const [activeSpace, setActiveSpace] = useState<HatSpace | null>(null);
  const [newSpaceOpen, setNewSpaceOpen] = useState(false);
  const [spaceTitle, setSpaceTitle] = useState('');
  const [spaceTopic, setSpaceTopic] = useState('Community');
  const [spaceStreamType, setSpaceStreamType] = useState<'audio' | 'video'>('audio');
  const [spaceDescription, setSpaceDescription] = useState('');
  const [spaceChatText, setSpaceChatText] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [videoActive, setVideoActive] = useState(false);
  const [inviteGuestId, setInviteGuestId] = useState('');
  const [confirmEndSpace, setConfirmEndSpace] = useState(false);
  const [reportHostOpen, setReportHostOpen] = useState(false);
  const [reportHostReason, setReportHostReason] = useState('');
  const [spaceNotice, setSpaceNotice] = useState('');
  const [reactionBursts, setReactionBursts] = useState<
    Array<{ id: number; emoji: string; name: string }>
  >([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const loadExplore = async () => {
    setErrorMsg('');
    try {
      const [exp, usersRes, commRes, chanRes, spaceRes] = await Promise.all([
        apiFetch<{
          trendingHashtags: Array<{ tag: string; count: number }>;
          shortVideos: HatPost[];
          popularPosts: HatPost[];
        }>('/api/explore'),
        apiFetch<{ users: HatUser[] }>(
          `/api/users${query ? `?q=${encodeURIComponent(query)}` : ''}`
        ),
        apiFetch<{ communities: HatCommunity[] }>('/api/communities'),
        apiFetch<{ channels: HatChannel[] }>('/api/channels'),
        apiFetch<{ spaces: HatSpace[] }>('/api/spaces'),
      ]);
      setTrendingTags(exp.trendingHashtags);
      setShortVideos(exp.shortVideos);
      setPeople(usersRes.users);
      setCommunities(commRes.communities);
      setChannels(chanRes.channels);
      setSpaces(spaceRes.spaces);

      if (query || activeHashtag) {
        const feedRes = await apiFetch<{ posts: HatPost[] }>(
          `/api/feed?mode=latest&q=${encodeURIComponent(query)}&hashtag=${encodeURIComponent(
            activeHashtag
          )}`
        );
        setPosts(feedRes.posts);
      } else {
        setPosts(exp.popularPosts);
      }
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err?.message || (lang === 'ar' ? 'تعذر تحميل قسم الاستكشاف' : 'Failed to load explore data'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExplore();
  }, [query, activeHashtag]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!currentUser || trimmed.length < 2 || !onRecordSearch) return;
    const timer = window.setTimeout(() => {
      onRecordSearch(trimmed);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [query, currentUser?.id]);

  useEffect(() => {
    if (!wsLastEvent) return;
    if (wsLastEvent.type === 'space:message' && activeSpace?.id === wsLastEvent.spaceId) {
      setActiveSpace((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.some((m) => m.id === wsLastEvent.message.id)
                ? prev.messages
                : [...prev.messages, wsLastEvent.message],
            }
          : prev
      );
    } else if (
      wsLastEvent.type === 'space:viewers' ||
      wsLastEvent.type === 'space:participant'
    ) {
      setSpaces((prev) =>
        prev.map((sp) =>
          sp.id === wsLastEvent.spaceId
            ? { ...sp, viewerCount: wsLastEvent.viewerCount }
            : sp
        )
      );
      if (activeSpace?.id === wsLastEvent.spaceId) {
        setActiveSpace((prev) =>
          prev ? { ...prev, viewerCount: wsLastEvent.viewerCount } : prev
        );
      }
    } else if (wsLastEvent.type === 'space:updated') {
      const updated = wsLastEvent.space;
      if (updated) {
        setSpaces((prev) =>
          prev.map((sp) => (sp.id === wsLastEvent.spaceId ? { ...sp, ...updated } : sp))
        );
        if (activeSpace?.id === wsLastEvent.spaceId) {
          setActiveSpace((prev) => (prev ? { ...prev, ...updated } : prev));
        }
      }
    } else if (
      wsLastEvent.type === 'space:reaction' &&
      activeSpace?.id === wsLastEvent.spaceId
    ) {
      const burstId = Date.now() + Math.random();
      setReactionBursts((prev) => [
        ...prev.slice(-10),
        {
          id: burstId,
          emoji: String(wsLastEvent.emoji || '❤️'),
          name: String(wsLastEvent.displayName || ''),
        },
      ]);
      window.setTimeout(() => {
        setReactionBursts((prev) => prev.filter((b) => b.id !== burstId));
      }, 2400);
    } else if (wsLastEvent.type === 'space:ended' && activeSpace?.id === wsLastEvent.spaceId) {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      setMicActive(false);
      setVideoActive(false);
      setActiveSpace(null);
      loadExplore();
    }
  }, [wsLastEvent]);

  useEffect(() => {
    return () => {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleFollowUser = async (userId: number) => {
    if (!currentUser) return onRequireAuth();
    await apiFetch(`/api/users/${userId}/follow`, { method: 'POST' });
    loadExplore();
  };

  const handleJoinCommunity = async (comm: HatCommunity) => {
    if (!currentUser) return onRequireAuth();
    if (comm.pendingRequestStatus === 'invite') {
      setSelectedCommunityId(comm.id);
      return;
    }
    try {
      await apiFetch(`/api/communities/${comm.id}/join`, { method: 'POST' });
      loadExplore();
    } catch (err: any) {
      setErrorMsg(err?.message || (lang === 'ar' ? 'تعذر تحديث العضوية' : 'Failed to update membership'));
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    await apiFetch('/api/communities', {
      method: 'POST',
      body: JSON.stringify({
        name: commName,
        description: commDesc,
        category: commCat,
        isPrivate: commIsPrivate,
      }),
    });
    setNewCommOpen(false);
    setCommName('');
    setCommDesc('');
    setCommIsPrivate(false);
    loadExplore();
  };

  const handleSubscribeChannel = async (id: number) => {
    if (!currentUser) return onRequireAuth();
    await apiFetch(`/api/channels/${id}/subscribe`, { method: 'POST' });
    loadExplore();
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    await apiFetch('/api/channels', {
      method: 'POST',
      body: JSON.stringify({ name: chanName, description: chanDesc }),
    });
    setNewChanOpen(false);
    setChanName('');
    setChanDesc('');
    loadExplore();
  };

  const handleBroadcastChannel = async (channelId: number) => {
    const content = broadcastInputs[channelId];
    if (!content?.trim()) return;
    await apiFetch(`/api/channels/${channelId}/posts`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    setBroadcastInputs((prev) => ({ ...prev, [channelId]: '' }));
    loadExplore();
  };

  const handleStartSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    const res = await apiFetch<{ space: HatSpace }>('/api/spaces', {
      method: 'POST',
      body: JSON.stringify({
        title: spaceTitle,
        topic: spaceTopic,
        streamType: spaceStreamType,
        description: spaceDescription,
      }),
    });
    setNewSpaceOpen(false);
    setSpaceTitle('');
    setSpaceDescription('');
    setSpaceStreamType('audio');
    setConfirmEndSpace(false);
    setSpaceNotice('');
    setActiveSpace(res.space);
    onSendWs({ type: 'space:join', spaceId: res.space.id });
    loadExplore();
  };

  const joinSpace = (sp: HatSpace) => {
    setConfirmEndSpace(false);
    setSpaceNotice('');
    setActiveSpace(sp);
    onSendWs({ type: 'space:join', spaceId: sp.id });
  };

  const leaveSpace = () => {
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setMicActive(false);
    setVideoActive(false);
    setConfirmEndSpace(false);
    setSpaceNotice('');
    onSendWs({ type: 'space:leave' });
    setActiveSpace(null);
  };

  const toggleSpaceMic = async () => {
    if (activeSpace && currentUser && (activeSpace.mutedUserIds || []).includes(currentUser.id)) {
      setSpaceNotice(
        lang === 'ar'
          ? 'تم كتم صوتك من قِبل مضيف البث.'
          : 'You are currently muted by the stream host.'
      );
      return;
    }
    if (micActive) {
      micStreamRef.current?.getAudioTracks().forEach((t) => t.stop());
      if (!videoActive) {
        micStreamRef.current = null;
      }
      setMicActive(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: videoActive,
        });
        micStreamRef.current = stream;
        if (localVideoRef.current && videoActive) {
          localVideoRef.current.srcObject = stream;
        }
        setMicActive(true);
      } catch {
        setErrorMsg(
          lang === 'ar'
            ? 'يرجى السماح بالوصول إلى الميكروفون للتحدث في مساحات هاتك.'
            : 'Microphone access is required to speak in HATK Spaces.'
        );
      }
    }
  };

  const toggleSpaceCamera = async () => {
    if (videoActive) {
      micStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      setVideoActive(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = stream;
        setVideoActive(true);
        setMicActive(true);
        window.setTimeout(() => {
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
          }
        }, 60);
      } catch {
        setErrorMsg(
          lang === 'ar'
            ? 'يرجى السماح بالوصول إلى الكاميرا للبث المرئي المباشر.'
            : 'Camera permission is required for video live streaming.'
        );
      }
    }
  };

  const sendSpaceMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    if (!activeSpace || !spaceChatText.trim()) return;
    try {
      await apiFetch(`/api/spaces/${activeSpace.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: spaceChatText }),
      });
      setSpaceChatText('');
    } catch (err: any) {
      setSpaceNotice(err?.message || 'Unable to send message');
    }
  };

  const sendSpaceReaction = async (emoji: string) => {
    if (!currentUser) return onRequireAuth();
    if (!activeSpace) return;
    await apiFetch(`/api/spaces/${activeSpace.id}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  };

  const handleStageAction = async (
    action: 'accept_invite' | 'add_speaker' | 'remove_speaker' | 'mute' | 'unmute',
    userId?: number
  ) => {
    if (!activeSpace || !currentUser) return;
    try {
      const res = await apiFetch<{ space: HatSpace }>(`/api/spaces/${activeSpace.id}/stage`, {
        method: 'POST',
        body: JSON.stringify({ action, userId }),
      });
      setActiveSpace((prev) => (prev ? { ...prev, ...res.space } : prev));
    } catch (err: any) {
      setSpaceNotice(err?.message || 'Failed to update stage');
    }
  };

  const handleInviteGuest = async () => {
    if (!activeSpace || !inviteGuestId) return;
    try {
      const res = await apiFetch<{ space: HatSpace }>(`/api/spaces/${activeSpace.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ userId: Number(inviteGuestId) }),
      });
      setActiveSpace((prev) => (prev ? { ...prev, ...res.space } : prev));
      setInviteGuestId('');
      setSpaceNotice(
        lang === 'ar' ? 'تم إرسال دعوة المشاركة على المنصة.' : 'Co-host stage invite sent.'
      );
    } catch (err: any) {
      setSpaceNotice(err?.message || 'Failed to invite guest');
    }
  };

  const handleEndSpace = async () => {
    if (!activeSpace) return;
    await apiFetch(`/api/spaces/${activeSpace.id}/end`, { method: 'POST' });
    leaveSpace();
    loadExplore();
  };

  const handleReportHost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSpace || !reportHostReason.trim()) return;
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'user',
        targetId: activeSpace.hostId,
        reason: `[Live Stream #${activeSpace.id}] ${reportHostReason.trim()}`,
      }),
    });
    setReportHostOpen(false);
    setReportHostReason('');
    setSpaceNotice(
      lang === 'ar' ? 'تم إرسال البلاغ لفريق الإشراف.' : 'Report submitted to moderation team.'
    );
  };

  const matchesCategory = (text: string, extra?: string[]) => {
    if (categoryFilter === 'all') return true;
    const cat = CATEGORY_FILTERS.find((c) => c.id === categoryFilter);
    if (!cat || cat.keywords.length === 0) return true;
    const haystack = `${text} ${(extra || []).join(' ')}`.toLowerCase();
    return cat.keywords.some((kw) => haystack.includes(kw));
  };

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (!matchesCategory(p.content, [p.author.displayName, ...(p.hashtags || [])])) {
        return false;
      }
      if (tab === 'media') {
        return (
          p.postType === 'photo' ||
          p.postType === 'album' ||
          (p.postType === 'video' && !p.isShortVideo)
        );
      }
      if (tab === 'voice') {
        return p.postType === 'text' || p.postType === 'poll';
      }
      if (q) {
        return (
          p.content.toLowerCase().includes(q) ||
          p.author.displayName.toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [posts, categoryFilter, tab, query]);

  const filteredCommunities = useMemo(() => {
    const q = query.trim().toLowerCase();
    return communities.filter((c) => {
      const catMatch = matchesCategory(`${c.name} ${c.description} ${c.category}`);
      const qMatch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [communities, categoryFilter, query]);

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels.filter((ch) => {
      const catMatch = matchesCategory(`${ch.name} ${ch.description}`);
      const qMatch =
        !q ||
        ch.name.toLowerCase().includes(q) ||
        ch.description.toLowerCase().includes(q) ||
        ch.slug.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [channels, categoryFilter, query]);

  const filteredShortVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shortVideos.filter((vid) => {
      const catMatch = matchesCategory(vid.content, vid.hashtags || []);
      const qMatch =
        !q ||
        vid.content.toLowerCase().includes(q) ||
        vid.author.username.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [shortVideos, categoryFilter, query]);

  return (
    <div className="space-y-5 w-full min-w-0">
      {/* Search + Unified Content & Category Filters */}
      <SurfaceCard className="p-3.5 sm:p-4 space-y-3.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'ابحث عن المنشورات والآراء والأشخاص والريلز والقنوات والمجتمعات...'
                : 'Search posts, Voice, people, Reels, channels, communities...'
            }
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl ps-10 pe-10 py-2.5 text-sm text-[#111426] dark:text-[#F4F5FA] focus:outline-none focus:border-[#725CFF]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="min-w-[36px] min-h-[36px] absolute end-1.5 top-1/2 -translate-y-1/2 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <SegmentedTabs
          value={tab}
          onChange={(id) => setTab(id as ExploreTab)}
          items={[
            { id: 'discover', label: lang === 'ar' ? 'الكل' : 'All', icon: Compass },
            { id: 'media', label: lang === 'ar' ? 'الوسائط' : 'Media', icon: ImageIcon },
            { id: 'voice', label: lang === 'ar' ? 'صوت' : 'Voice', icon: MessageSquareText },
            { id: 'videos', label: lang === 'ar' ? 'ريلز' : 'Reels', icon: Clapperboard },
            { id: 'people', label: lang === 'ar' ? 'الأشخاص' : 'People', icon: UserCheck },
            { id: 'communities', label: lang === 'ar' ? 'المجتمعات' : 'Communities', icon: Users },
            { id: 'channels', label: lang === 'ar' ? 'القنوات' : 'Channels', icon: Radio },
            { id: 'spaces', label: lang === 'ar' ? 'المساحات' : 'Spaces', icon: Mic },
          ]}
        />

        {/* Topic Category Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5">
          {CATEGORY_FILTERS.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors shrink-0 border ${
                  active
                    ? 'bg-[#725CFF] text-white border-[#725CFF]'
                    : 'bg-[#F4F5FA] dark:bg-[#111426] text-slate-600 dark:text-slate-300 border-[#111426]/[0.06] dark:border-white/[0.08] hover:border-[#725CFF]/40'
                }`}
              >
                {lang === 'ar' ? cat.ar : cat.en}
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      {errorMsg && (
        <ErrorBanner
          message={errorMsg}
          onRetry={loadExplore}
          retryLabel={lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
        />
      )}

      {loading && <LoadingSkeleton rows={2} />}

      {/* DISCOVER TAB */}
      {!loading && tab === 'discover' && (
        <div className="space-y-5">
          {/* Trending Topics */}
          <SurfaceCard className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                {lang === 'ar' ? 'المواضيع والوسوم الرائجة' : 'Trending Topics'}
              </h2>
              {activeHashtag && (
                <button
                  type="button"
                  onClick={() => setActiveHashtag('')}
                  className="text-xs text-[#725CFF] font-semibold hover:underline"
                >
                  {lang === 'ar' ? 'مسح التصفية' : 'Clear filter'}
                </button>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {trendingTags.map((t, idx) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => setActiveHashtag(t.tag)}
                  className={`min-h-[48px] flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-start transition-colors active:scale-[0.99] ${
                    activeHashtag === t.tag
                      ? 'border-[#725CFF] bg-[#725CFF]/10'
                      : 'border-[#111426]/[0.07] dark:border-white/[0.08] hover:border-[#725CFF]/40'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <Hash className="w-4 h-4 text-[#725CFF] shrink-0" />
                    <span className="font-semibold text-sm truncate text-[#111426] dark:text-[#F4F5FA]">
                      {t.tag}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                    {t.count} {lang === 'ar' ? 'منشور' : 'posts'}
                  </span>
                </button>
              ))}
            </div>
          </SurfaceCard>

          {/* Suggested Users */}
          <SurfaceCard className="p-4 sm:p-5">
            <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA] mb-3">
              {lang === 'ar' ? 'حسابات مقترحة' : 'Suggested Accounts'}
            </h2>
            <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
              {people
                .filter((u) => u.id !== currentUser?.id)
                .slice(0, 6)
                .map((u) => (
                  <div
                    key={u.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile(u.id)}
                      className="flex items-center gap-3 text-start min-w-0 flex-1"
                    >
                      <MediaAvatar
                        src={u.avatarUrl}
                        name={u.displayName}
                        size="md"
                        isOnline={u.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-sm text-[#111426] dark:text-[#F4F5FA]">
                          <span className="truncate">{u.displayName}</span>
                          <VerifiedBadge verified={u.isVerified} />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{u.username} {u.bio ? `· ${u.bio}` : ''}
                        </div>
                      </div>
                    </button>
                    <ActionButton
                      size="sm"
                      variant={u.isFollowing ? 'secondary' : 'primary'}
                      onClick={() => handleFollowUser(u.id)}
                    >
                      {u.isFollowing
                        ? lang === 'ar'
                          ? 'تتابعه'
                          : 'Following'
                        : lang === 'ar'
                        ? 'متابعة'
                        : 'Follow'}
                    </ActionButton>
                  </div>
                ))}
            </div>
          </SurfaceCard>

          {/* Popular / Filtered Content */}
          <div className="space-y-4">
            {filteredPosts.length === 0 ? (
              <EmptyState
                icon={Compass}
                title={lang === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching content'}
                description={
                  lang === 'ar'
                    ? 'جرب اختيار تصنيف مختلف أو مسح نص البحث.'
                    : 'Try another category filter or clear your search query.'
                }
              />
            ) : (
              filteredPosts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  currentUser={currentUser}
                  lang={lang}
                  onRefresh={loadExplore}
                  onOpenProfile={onOpenProfile}
                  onSelectHashtag={(t) => setActiveHashtag(t)}
                  onQuotePost={onQuotePost}
                  onRequireAuth={onRequireAuth}
                />
              ))
            )}
          </div>
        </div>
      )}

      {/* MEDIA & VOICE UNIFIED CONTENT TABS */}
      {!loading && (tab === 'media' || tab === 'voice') && (
        <div className="space-y-4">
          {filteredPosts.length === 0 ? (
            <EmptyState
              icon={tab === 'media' ? ImageIcon : MessageSquareText}
              title={
                tab === 'media'
                  ? lang === 'ar'
                    ? 'لا توجد منشورات وسائط في هذا التصنيف'
                    : 'No media posts in this category'
                  : lang === 'ar'
                  ? 'لا توجد منشورات صوت في هذا التصنيف'
                  : 'No Voice posts or polls in this category'
              }
              description={
                lang === 'ar'
                  ? 'جرّب تصنيفاً آخر أو تصفّح قسم الكل.'
                  : 'Switch category filters or explore All content.'
              }
            />
          ) : (
            filteredPosts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                currentUser={currentUser}
                lang={lang}
                onRefresh={loadExplore}
                onOpenProfile={onOpenProfile}
                onSelectHashtag={(t) => setActiveHashtag(t)}
                onQuotePost={onQuotePost}
                onRequireAuth={onRequireAuth}
              />
            ))
          )}
        </div>
      )}

      {/* PEOPLE DIRECTORY */}
      {!loading && tab === 'people' && (
        <SurfaceCard className="p-4 sm:p-5">
          <h2 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA] mb-3">
            {lang === 'ar' ? 'استكشاف الأشخاص والمبدعين' : 'Discover People & Creators'}
          </h2>
          {people.filter((u) => u.id !== currentUser?.id).length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              {lang === 'ar' ? 'لا يوجد مستخدمون مطابقون.' : 'No matching accounts found.'}
            </p>
          ) : (
            <div className="divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
              {people
                .filter((u) => u.id !== currentUser?.id)
                .map((u) => (
                  <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(u.id)}
                      className="flex items-center gap-3 text-start min-w-0 flex-1"
                    >
                      <MediaAvatar
                        src={u.avatarUrl}
                        name={u.displayName}
                        size="md"
                        isOnline={u.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-sm text-[#111426] dark:text-[#F4F5FA]">
                          <span className="truncate">{u.displayName}</span>
                          <VerifiedBadge verified={u.isVerified} />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{u.username} {u.bio ? `· ${u.bio}` : ''}
                        </div>
                      </div>
                    </button>
                    <ActionButton
                      size="sm"
                      variant={u.isFollowing ? 'secondary' : 'primary'}
                      onClick={() => handleFollowUser(u.id)}
                    >
                      {u.isFollowing
                        ? lang === 'ar'
                          ? 'تتابعه'
                          : 'Following'
                        : lang === 'ar'
                        ? 'متابعة'
                        : 'Follow'}
                    </ActionButton>
                  </div>
                ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* SHORT VIDEOS / REELS */}
      {!loading && tab === 'videos' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredShortVideos.length === 0 ? (
            <div className="col-span-full">
              <EmptyState
                icon={Clapperboard}
                title={lang === 'ar' ? 'لا توجد مقاطع ريلز بعد' : 'No Reels Yet'}
                description={
                  lang === 'ar'
                    ? 'انشر ريلاً قصيراً (≤ 120 ثانية) من زر الإنشاء ليظهر هنا.'
                    : 'Share a short Reel (≤ 120s) from the Create menu to appear here.'
                }
              />
            </div>
          ) : (
            filteredShortVideos.map((vid) => (
              <div
                key={vid.id}
                className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-[#111426] border border-[#111426]/10 dark:border-white/10 flex flex-col justify-end group"
              >
                {vid.mediaUrls[0] &&
                (vid.mediaUrls[0].startsWith('data:video/') ||
                  /\.(mp4|webm|mov|m4v)(\?|$)/i.test(vid.mediaUrls[0])) ? (
                  <video
                    src={resolveMediaUrl(vid.mediaUrls[0])}
                    controls
                    playsInline
                    preload="metadata"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <ResilientMediaImage
                    src={vid.mediaUrls[0] || ''}
                    alt={vid.content}
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent pointer-events-none" />
                <div className="relative z-10 p-4 text-white space-y-2">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(vid.author.id)}
                    className="flex items-center gap-2"
                  >
                    <MediaAvatar
                      src={vid.author.avatarUrl}
                      name={vid.author.displayName}
                      size="sm"
                    />
                    <span className="font-semibold text-sm">
                      @{vid.author.username}
                    </span>
                    <VerifiedBadge verified={vid.author.isVerified} />
                  </button>
                  <p className="text-xs text-white/90 line-clamp-2 leading-relaxed">
                    {vid.content}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* COMMUNITIES */}
      {!loading && tab === 'communities' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'المجتمعات الرائجة' : 'Popular Communities'}
            </h2>
            <ActionButton
              size="sm"
              onClick={() => {
                if (!currentUser) return onRequireAuth();
                setNewCommOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              {lang === 'ar' ? 'إنشاء مجتمع' : 'New Community'}
            </ActionButton>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {filteredCommunities.map((c) => {
              const joinLabel = c.isMember
                ? lang === 'ar'
                  ? 'منضم للمجتمع'
                  : 'Joined'
                : c.pendingRequestStatus === 'request'
                ? lang === 'ar'
                  ? 'بانتظار الموافقة · إلغاء'
                  : 'Requested · Cancel'
                : c.pendingRequestStatus === 'invite'
                ? lang === 'ar'
                  ? 'لديك دعوة · عرض'
                  : 'Invited · Review'
                : c.isPrivate
                ? lang === 'ar'
                  ? 'طلب انضمام'
                  : 'Request Join'
                : lang === 'ar'
                ? 'انضمام للمجتمع'
                : 'Join Community';

              return (
                <SurfaceCard key={c.id} className="overflow-hidden flex flex-col justify-between">
                  {c.coverUrl && (
                    <button
                      type="button"
                      onClick={() => setSelectedCommunityId(c.id)}
                      className="block w-full text-start"
                    >
                      <ResilientMediaImage
                        src={c.coverUrl}
                        alt={c.name}
                        className="w-full h-36 object-cover"
                      />
                    </button>
                  )}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="text-xs text-[#725CFF] font-semibold flex flex-wrap items-center gap-1.5">
                        <span>{c.category}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
                          {c.isPrivate ? (
                            <Lock className="w-3 h-3 text-[#725CFF]" />
                          ) : (
                            <Globe className="w-3 h-3 text-[#29D3C2]" />
                          )}
                          {c.isPrivate
                            ? lang === 'ar'
                              ? 'خاص'
                              : 'Private'
                            : lang === 'ar'
                            ? 'عام'
                            : 'Public'}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums font-mono">{c.memberCount}</span>{' '}
                        <span>{lang === 'ar' ? 'عضو' : 'members'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedCommunityId(c.id)}
                        className="text-start group block mt-1"
                      >
                        <h3 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA] group-hover:text-[#725CFF] transition-colors">
                          {c.name}
                        </h3>
                      </button>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed line-clamp-2">
                        {c.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <ActionButton
                        size="sm"
                        variant={
                          c.isMember || c.pendingRequestStatus === 'request'
                            ? 'secondary'
                            : 'primary'
                        }
                        onClick={() => handleJoinCommunity(c)}
                        className="flex-1"
                      >
                        {joinLabel}
                      </ActionButton>
                      <ActionButton
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedCommunityId(c.id)}
                      >
                        {lang === 'ar' ? 'فتح' : 'Open'}
                      </ActionButton>
                    </div>
                  </div>
                </SurfaceCard>
              );
            })}
          </div>
        </div>
      )}

      {/* CHANNELS */}
      {!loading && tab === 'channels' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'قنوات البث' : 'Broadcast Channels'}
            </h2>
            <ActionButton
              size="sm"
              onClick={() => {
                if (!currentUser) return onRequireAuth();
                setNewChanOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              {lang === 'ar' ? 'إنشاء قناة' : 'New Channel'}
            </ActionButton>
          </div>

          <div className="space-y-4">
            {filteredChannels.map((ch) => (
              <SurfaceCard key={ch.id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA]">
                      {ch.name}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5">
                      @{ch.slug} ·{' '}
                      <span className="tabular-nums font-mono">{ch.subscriberCount}</span>{' '}
                      {lang === 'ar' ? 'مشترك' : 'subscribers'}
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                      {ch.description}
                    </p>
                  </div>
                  <ActionButton
                    size="sm"
                    variant={ch.isSubscribed ? 'secondary' : 'primary'}
                    onClick={() => handleSubscribeChannel(ch.id)}
                  >
                    {ch.isSubscribed
                      ? lang === 'ar'
                        ? 'مشترك'
                        : 'Subscribed'
                      : lang === 'ar'
                      ? 'اشتراك'
                      : 'Subscribe'}
                  </ActionButton>
                </div>

                {currentUser?.id === ch.ownerId && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={broadcastInputs[ch.id] || ''}
                      onChange={(e) =>
                        setBroadcastInputs((prev) => ({
                          ...prev,
                          [ch.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        lang === 'ar'
                          ? 'انشر تحديثاً لمشتركي القناة...'
                          : 'Broadcast update to subscribers...'
                      }
                      className="flex-1 min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
                    />
                    <ActionButton
                      size="sm"
                      variant="turquoise"
                      onClick={() => handleBroadcastChannel(ch.id)}
                    >
                      {lang === 'ar' ? 'بث' : 'Broadcast'}
                    </ActionButton>
                  </div>
                )}

                <div className="space-y-2.5 border-t border-[#111426]/[0.06] dark:border-white/[0.08] pt-3">
                  {ch.posts.map((cp) => (
                    <div
                      key={cp.id}
                      className="p-3.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] text-sm space-y-2"
                    >
                      <p className="text-[#111426] dark:text-[#F4F5FA]">{cp.content}</p>
                      <div className="flex items-center gap-3 text-xs text-slate-500">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!currentUser) return onRequireAuth();
                            await apiFetch(`/api/channel-posts/${cp.id}/react`, {
                              method: 'POST',
                              body: JSON.stringify({ key: 'heart' }),
                            });
                            loadExplore();
                          }}
                          className="min-h-[32px] px-2 rounded-lg hover:text-[#725CFF] tabular-nums"
                        >
                          ❤️ {cp.reactions?.heart || 0}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!currentUser) return onRequireAuth();
                            await apiFetch(`/api/channel-posts/${cp.id}/react`, {
                              method: 'POST',
                              body: JSON.stringify({ key: 'spark' }),
                            });
                            loadExplore();
                          }}
                          className="min-h-[32px] px-2 rounded-lg hover:text-[#725CFF] tabular-nums"
                        >
                          ✨ {cp.reactions?.spark || 0}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </SurfaceCard>
            ))}
          </div>
        </div>
      )}

      {/* HAT SPACES & LIVE STREAMING */}
      {!loading && tab === 'spaces' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'البث المباشر ومساحات هاتك' : 'HATK Live Streams & Spaces'}
            </h2>
            <ActionButton
              size="sm"
              onClick={() => {
                if (!currentUser) return onRequireAuth();
                setNewSpaceOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              {lang === 'ar' ? 'بدء بث مباشر' : 'Go Live'}
            </ActionButton>
          </div>

          {activeSpace ? (
            (() => {
              const isHostOrAdmin =
                currentUser?.id === activeSpace.hostId || currentUser?.role === 'admin';
              const isSpeaker =
                isHostOrAdmin ||
                (activeSpace.activeSpeakerIds || [activeSpace.hostId]).includes(
                  currentUser?.id ?? -1
                );
              const isInvited =
                Boolean(currentUser) &&
                (activeSpace.invitedGuestIds || []).includes(currentUser!.id) &&
                !isSpeaker;
              const isMuted =
                Boolean(currentUser) &&
                (activeSpace.mutedUserIds || []).includes(currentUser!.id);
              const speakerUsers = people.filter((u) =>
                (activeSpace.activeSpeakerIds || [activeSpace.hostId]).includes(u.id)
              );
              const invitableUsers = people.filter(
                (u) =>
                  u.id !== activeSpace.hostId &&
                  !(activeSpace.invitedGuestIds || []).includes(u.id) &&
                  !(activeSpace.activeSpeakerIds || []).includes(u.id)
              );

              return (
                <SurfaceCard className="p-5 border-[#725CFF]/40 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#29D3C2] flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1">
                          {activeSpace.streamType === 'video' ? (
                            <Video className="w-3.5 h-3.5" />
                          ) : (
                            <Radio className="w-3.5 h-3.5" />
                          )}
                          {activeSpace.streamType === 'video'
                            ? lang === 'ar'
                              ? 'بث فيديو مباشر'
                              : 'VIDEO LIVE'
                            : lang === 'ar'
                            ? 'بث صوتي مباشر'
                            : 'AUDIO SPACE'}
                        </span>
                        <span>·</span>
                        <span>{activeSpace.topic}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-300 font-mono tabular-nums">
                          <Eye className="w-3.5 h-3.5" />
                          {activeSpace.viewerCount ?? 1}{' '}
                          {lang === 'ar' ? 'مشاهد' : 'watching'}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA] mt-1">
                        {activeSpace.title}
                      </h3>
                      {activeSpace.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                          {activeSpace.description}
                        </p>
                      )}
                      <div className="flex items-center gap-2 mt-2">
                        <MediaAvatar
                          src={activeSpace.host.avatarUrl}
                          name={activeSpace.host.displayName}
                          size="xs"
                        />
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          {activeSpace.host.displayName}
                        </span>
                        <VerifiedBadge verified={activeSpace.host.isVerified} />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isSpeaker && (
                        <ActionButton
                          size="sm"
                          variant={micActive ? 'turquoise' : 'secondary'}
                          onClick={toggleSpaceMic}
                          disabled={isMuted}
                        >
                          {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                          {micActive
                            ? lang === 'ar'
                              ? 'الميكروفون يعمل'
                              : 'Mic On'
                            : lang === 'ar'
                            ? 'تحدث'
                            : 'Mic Off'}
                        </ActionButton>
                      )}

                      {isSpeaker && activeSpace.streamType === 'video' && (
                        <ActionButton
                          size="sm"
                          variant={videoActive ? 'turquoise' : 'secondary'}
                          onClick={toggleSpaceCamera}
                          disabled={isMuted}
                        >
                          {videoActive ? (
                            <Video className="w-4 h-4" />
                          ) : (
                            <VideoOff className="w-4 h-4" />
                          )}
                          {videoActive
                            ? lang === 'ar'
                              ? 'إيقاف الكاميرا'
                              : 'Cam On'
                            : lang === 'ar'
                            ? 'الكاميرا'
                            : 'Cam Off'}
                        </ActionButton>
                      )}

                      {!isHostOrAdmin && currentUser && (
                        <ActionButton
                          size="sm"
                          variant="ghost"
                          onClick={() => setReportHostOpen(true)}
                          title={lang === 'ar' ? 'الإبلاغ عن البث' : 'Report Host'}
                        >
                          <Flag className="w-4 h-4 text-rose-500" />
                        </ActionButton>
                      )}

                      {isHostOrAdmin && !confirmEndSpace && (
                        <ActionButton
                          size="sm"
                          variant="danger"
                          onClick={() => setConfirmEndSpace(true)}
                        >
                          <Power className="w-4 h-4" />
                          {lang === 'ar' ? 'إنهاء البث' : 'End Stream'}
                        </ActionButton>
                      )}

                      <ActionButton size="sm" variant="secondary" onClick={leaveSpace}>
                        {lang === 'ar' ? 'مغادرة' : 'Leave'}
                      </ActionButton>
                    </div>
                  </div>

                  {confirmEndSpace && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-rose-600 dark:text-rose-300">
                        {lang === 'ar'
                          ? 'تأكيد إنهاء هذا البث المباشر للجميع؟'
                          : 'End this live stream for all viewers?'}
                      </span>
                      <div className="flex items-center gap-2">
                        <ActionButton size="sm" variant="danger" onClick={handleEndSpace}>
                          {lang === 'ar' ? 'تأكيد الإنهاء' : 'Confirm End'}
                        </ActionButton>
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          onClick={() => setConfirmEndSpace(false)}
                        >
                          {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                        </ActionButton>
                      </div>
                    </div>
                  )}

                  {isInvited && (
                    <div className="p-3 rounded-xl bg-[#29D3C2]/15 border border-[#29D3C2]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#111426] dark:text-[#F4F5FA]">
                        {lang === 'ar'
                          ? 'تمت دعوتك للصعود إلى المنصة كمشارك في البث!'
                          : 'You have been invited to join the live stage as a co-host!'}
                      </span>
                      <ActionButton
                        size="sm"
                        variant="turquoise"
                        onClick={() => handleStageAction('accept_invite')}
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'قبول الصعود' : 'Accept Stage Invite'}
                      </ActionButton>
                    </div>
                  )}

                  {spaceNotice && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[#725CFF]/10 text-xs font-medium text-[#725CFF]">
                      {spaceNotice}
                    </div>
                  )}

                  {/* Video Stream Stage */}
                  {activeSpace.streamType === 'video' && (
                    <div className="relative rounded-2xl overflow-hidden bg-[#111426] aspect-video border border-white/10 flex items-center justify-center">
                      {videoActive ? (
                        <video
                          ref={localVideoRef}
                          autoPlay
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center p-6 space-y-2 text-white/80">
                          <MediaAvatar
                            src={activeSpace.host.avatarUrl}
                            name={activeSpace.host.displayName}
                            size="lg"
                          />
                          <p className="text-sm font-semibold">
                            {isSpeaker
                              ? lang === 'ar'
                                ? 'اضغط على زر الكاميرا لبث صورتك مباشرة'
                                : 'Tap Cam Off above to share your live camera feed'
                              : lang === 'ar'
                              ? 'بث مرئي مباشر — وضع المشاهدة'
                              : 'Live video stream · Viewer mode'}
                          </p>
                        </div>
                      )}
                      {reactionBursts.length > 0 && (
                        <div className="absolute bottom-3 end-3 flex flex-col items-end gap-1 pointer-events-none">
                          {reactionBursts.slice(-5).map((b) => (
                            <span
                              key={b.id}
                              className="px-2.5 py-1 rounded-xl bg-black/60 text-white text-xs font-medium"
                            >
                              {b.emoji} {b.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Active Speakers Strip */}
                  {speakerUsers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <span className="text-xs font-semibold text-slate-500">
                        {lang === 'ar' ? 'على المنصة:' : 'On Stage:'}
                      </span>
                      {speakerUsers.map((spUser) => (
                        <div
                          key={spUser.id}
                          className="flex items-center gap-1.5 text-xs font-medium text-[#111426] dark:text-[#F4F5FA]"
                        >
                          <MediaAvatar
                            src={spUser.avatarUrl}
                            name={spUser.displayName}
                            size="xs"
                          />
                          <span>{spUser.displayName}</span>
                          {isHostOrAdmin && spUser.id !== activeSpace.hostId && (
                            <button
                              type="button"
                              onClick={() => handleStageAction('remove_speaker', spUser.id)}
                              className="text-rose-500 hover:text-rose-600 p-1"
                              title={lang === 'ar' ? 'إنزال من المنصة' : 'Remove from stage'}
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Live Reactions Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {['❤️', '🔥', '👏', '✨'].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => sendSpaceReaction(emoji)}
                          className="min-w-[40px] min-h-[38px] rounded-xl bg-[#F4F5FA] dark:bg-[#111426] hover:bg-[#725CFF]/15 border border-[#111426]/[0.07] dark:border-white/[0.08] text-base transition-transform active:scale-90"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                    {activeSpace.streamType !== 'video' && reactionBursts.length > 0 && (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        {reactionBursts.slice(-3).map((b) => (
                          <span key={b.id}>
                            {b.emoji} {b.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Host Moderation Controls */}
                  {isHostOrAdmin && (
                    <div className="p-3.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#725CFF]">
                        <Shield className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar'
                            ? 'إدارة البث ودعوة الضيوف'
                            : 'Host Controls & Guest Invites'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={inviteGuestId}
                          onChange={(e) => setInviteGuestId(e.target.value)}
                          className="flex-1 min-h-[40px] bg-white dark:bg-[#181C32] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 text-xs"
                        >
                          <option value="">
                            {lang === 'ar'
                              ? 'اختر مستخدماً لدعوته للبث...'
                              : 'Select a user to invite to stage...'}
                          </option>
                          {invitableUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.displayName} (@{u.username})
                            </option>
                          ))}
                        </select>
                        <ActionButton
                          size="sm"
                          variant="turquoise"
                          disabled={!inviteGuestId}
                          onClick={handleInviteGuest}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'دعوة' : 'Invite'}
                        </ActionButton>
                      </div>
                    </div>
                  )}

                  {/* Live Chat Messages */}
                  <div className="bg-[#F4F5FA] dark:bg-[#111426] rounded-xl p-3.5 max-h-64 overflow-y-auto space-y-2.5">
                    {activeSpace.messages.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-4">
                        {lang === 'ar'
                          ? 'ابدأ المحادثة المباشرة مع المشاهدين...'
                          : 'Live comments appear here in real time.'}
                      </p>
                    ) : (
                      activeSpace.messages.map((m) => {
                        const msgAuthorIsMuted = (activeSpace.mutedUserIds || []).includes(
                          m.authorId
                        );
                        const msgAuthorIsSpeaker = (activeSpace.activeSpeakerIds || []).includes(
                          m.authorId
                        );
                        return (
                          <div
                            key={m.id}
                            className="flex items-start justify-between gap-2 text-sm"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <MediaAvatar
                                src={m.author.avatarUrl}
                                name={m.author.displayName}
                                size="xs"
                              />
                              <div className="min-w-0">
                                <span className="font-semibold text-xs text-[#725CFF]">
                                  {m.author.displayName}:{' '}
                                </span>
                                <span className="text-slate-700 dark:text-slate-200 break-words">
                                  {m.content}
                                </span>
                              </div>
                            </div>
                            {isHostOrAdmin && m.authorId !== activeSpace.hostId && (
                              <div className="flex items-center gap-1.5 shrink-0 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStageAction(
                                      msgAuthorIsSpeaker ? 'remove_speaker' : 'add_speaker',
                                      m.authorId
                                    )
                                  }
                                  className="text-[#725CFF] hover:underline font-medium"
                                >
                                  {msgAuthorIsSpeaker
                                    ? lang === 'ar'
                                      ? 'إنزال'
                                      : 'Drop'
                                    : lang === 'ar'
                                    ? 'تصعيد'
                                    : 'Stage'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStageAction(
                                      msgAuthorIsMuted ? 'unmute' : 'mute',
                                      m.authorId
                                    )
                                  }
                                  className="text-rose-500 hover:underline font-medium"
                                >
                                  {msgAuthorIsMuted
                                    ? lang === 'ar'
                                      ? 'إلغاء الكتم'
                                      : 'Unmute'
                                    : lang === 'ar'
                                    ? 'كتم'
                                    : 'Mute'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form onSubmit={sendSpaceMessage} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={spaceChatText}
                      disabled={isMuted}
                      onChange={(e) => setSpaceChatText(e.target.value)}
                      placeholder={
                        isMuted
                          ? lang === 'ar'
                            ? 'تم كتمك من قِبل المضيف'
                            : 'You are muted by host'
                          : lang === 'ar'
                          ? 'شارك في التعليقات المباشرة...'
                          : 'Send a live stream comment...'
                      }
                      className="flex-1 min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF] disabled:opacity-60"
                    />
                    <ActionButton type="submit" size="sm" disabled={isMuted}>
                      <Send className="w-4 h-4" />
                    </ActionButton>
                  </form>
                </SurfaceCard>
              );
            })()
          ) : (
            <div className="space-y-3">
              {spaces.length === 0 ? (
                <EmptyState
                  icon={Radio}
                  title={lang === 'ar' ? 'لا يوجد بث مباشر حالياً' : 'No Live Streams Right Now'}
                  description={
                    lang === 'ar'
                      ? 'ابدأ بثاً صوتياً أو مرئياً مباشراً للتفاعل الفوري مع مجتمعك.'
                      : 'Start an audio space or live video stream to connect in real time.'
                  }
                />
              ) : (
                spaces.map((sp) => (
                  <SurfaceCard
                    key={sp.id}
                    className="p-4 sm:p-5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#29D3C2] flex flex-wrap items-center gap-1.5">
                        {sp.streamType === 'video' ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : (
                          <Radio className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {sp.streamType === 'video'
                            ? lang === 'ar'
                              ? 'فيديو مباشر'
                              : 'Video Stream'
                            : lang === 'ar'
                            ? 'مساحة صوتية'
                            : 'Audio Space'}
                        </span>
                        <span>·</span>
                        <span>{sp.topic}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500 font-mono tabular-nums">
                          <Eye className="w-3.5 h-3.5" />
                          {sp.viewerCount ?? 0}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base text-[#111426] dark:text-[#F4F5FA] mt-1 truncate">
                        {sp.title}
                      </h3>
                      {sp.description && (
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                          {sp.description}
                        </p>
                      )}
                      <div className="text-xs text-slate-500 mt-1">
                        {sp.host.displayName}
                      </div>
                    </div>
                    <ActionButton size="sm" onClick={() => joinSpace(sp)}>
                      {lang === 'ar' ? 'دخول الغرفة' : 'Join Live'}
                    </ActionButton>
                  </SurfaceCard>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Community Detail Modal / Sheet */}
      <CommunityDetailSheet
        communityId={selectedCommunityId}
        currentUser={currentUser}
        lang={lang}
        onClose={() => setSelectedCommunityId(null)}
        onChanged={loadExplore}
        onOpenProfile={onOpenProfile}
        onQuotePost={onQuotePost}
        onRequireAuth={onRequireAuth}
      />

      {/* New Community Bottom Sheet */}
      <BottomSheetDialog
        open={newCommOpen}
        onClose={() => setNewCommOpen(false)}
        title={lang === 'ar' ? 'إنشاء مجتمع جديد' : 'Create Community'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateCommunity} className="p-5 space-y-3.5">
          <input
            type="text"
            required
            value={commName}
            onChange={(e) => setCommName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم المجتمع' : 'Community name'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <textarea
            value={commDesc}
            onChange={(e) => setCommDesc(e.target.value)}
            rows={3}
            placeholder={lang === 'ar' ? 'وصف المجتمع' : 'Description'}
            className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3.5 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <input
            type="text"
            value={commCat}
            onChange={(e) => setCommCat(e.target.value)}
            placeholder={lang === 'ar' ? 'الفئة' : 'Category'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <label className="min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 cursor-pointer text-sm">
            <span className="flex items-center gap-2 font-medium">
              {commIsPrivate ? (
                <Lock className="w-4 h-4 text-[#725CFF]" />
              ) : (
                <Globe className="w-4 h-4 text-[#29D3C2]" />
              )}
              {lang === 'ar'
                ? 'مجتمع خاص (يتطلب موافقة للانضمام)'
                : 'Private community (requires approval)'}
            </span>
            <input
              type="checkbox"
              checked={commIsPrivate}
              onChange={(e) => setCommIsPrivate(e.target.checked)}
              className="w-4 h-4 accent-[#725CFF]"
            />
          </label>
          <ActionButton type="submit" className="w-full">
            {lang === 'ar' ? 'إنشاء المجتمع' : 'Create Community'}
          </ActionButton>
        </form>
      </BottomSheetDialog>

      {/* New Channel Bottom Sheet */}
      <BottomSheetDialog
        open={newChanOpen}
        onClose={() => setNewChanOpen(false)}
        title={lang === 'ar' ? 'إنشاء قناة بث' : 'Create Broadcast Channel'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateChannel} className="p-5 space-y-3.5">
          <input
            type="text"
            required
            value={chanName}
            onChange={(e) => setChanName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم القناة' : 'Channel name'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <input
            type="text"
            value={chanDesc}
            onChange={(e) => setChanDesc(e.target.value)}
            placeholder={lang === 'ar' ? 'وصف القناة' : 'Description'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <ActionButton type="submit" className="w-full">
            {lang === 'ar' ? 'إنشاء القناة' : 'Create Channel'}
          </ActionButton>
        </form>
      </BottomSheetDialog>

      {/* Start Live Stream / Space Bottom Sheet */}
      <BottomSheetDialog
        open={newSpaceOpen}
        onClose={() => setNewSpaceOpen(false)}
        title={lang === 'ar' ? 'بدء بث مباشر جديد' : 'Start Live Stream or Space'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleStartSpace} className="p-5 space-y-3.5">
          <SegmentedTabs
            fullWidth
            value={spaceStreamType}
            onChange={(id) => setSpaceStreamType(id as 'audio' | 'video')}
            items={[
              {
                id: 'audio',
                label: lang === 'ar' ? 'مساحة صوتية' : 'Audio Space',
                icon: Mic,
              },
              {
                id: 'video',
                label: lang === 'ar' ? 'بث فيديو مباشر' : 'Video Stream',
                icon: Video,
              },
            ]}
          />
          <input
            type="text"
            required
            value={spaceTitle}
            onChange={(e) => setSpaceTitle(e.target.value)}
            placeholder={lang === 'ar' ? 'عنوان البث المباشر' : 'Live stream title'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <input
            type="text"
            value={spaceTopic}
            onChange={(e) => setSpaceTopic(e.target.value)}
            placeholder={lang === 'ar' ? 'الموضوع' : 'Topic'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <textarea
            rows={2}
            value={spaceDescription}
            onChange={(e) => setSpaceDescription(e.target.value)}
            placeholder={lang === 'ar' ? 'وصف موجز للبث (اختياري)' : 'Brief description (optional)'}
            className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <ActionButton type="submit" variant="turquoise" className="w-full">
            {lang === 'ar' ? 'بث الآن' : 'Go Live Now'}
          </ActionButton>
        </form>
      </BottomSheetDialog>

      {/* Report Live Stream Host Bottom Sheet */}
      <BottomSheetDialog
        open={reportHostOpen}
        onClose={() => setReportHostOpen(false)}
        title={lang === 'ar' ? 'الإبلاغ عن مضيف البث' : 'Report Stream Host'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleReportHost} className="p-5 space-y-3.5">
          <textarea
            required
            rows={3}
            value={reportHostReason}
            onChange={(e) => setReportHostReason(e.target.value)}
            placeholder={lang === 'ar' ? 'سبب الإبلاغ...' : 'Reason for reporting this live stream...'}
            className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <ActionButton type="submit" variant="danger" className="w-full">
            {lang === 'ar' ? 'إرسال البلاغ' : 'Submit Report'}
          </ActionButton>
        </form>
      </BottomSheetDialog>
    </div>
  );
};
