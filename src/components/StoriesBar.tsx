import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Heart,
  ImagePlus,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Type,
  Users,
  Volume2,
  VolumeX,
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
import { CameraCaptureModal } from './CameraCaptureModal';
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

interface StoryGroup {
  author: HatUser;
  items: HatStory[];
  hasUnseen: boolean;
  hasCloseFriendsUnseen: boolean;
  isMine: boolean;
}

const PHOTO_DURATION_MS = 5000;
const TEXT_THEMES = [
  { id: 'crimson', bg: 'from-[#9F1239] via-[#2A0914] to-[#050507]', label: 'HATK' },
  { id: 'obsidian', bg: 'from-[#1F2937] via-[#0F1117] to-[#050507]', label: 'Dark' },
  { id: 'flame', bg: 'from-[#EF4444] via-[#B91C1C] to-[#1A050A]', label: 'Flame' },
  { id: 'violet', bg: 'from-[#4F46E5] via-[#312E81] to-[#050507]', label: 'Indigo' },
];

function formatStoryAge(iso: string, isAr: boolean): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return isAr ? 'الآن' : 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return isAr ? `${mins} د` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return isAr ? `${hrs} س` : `${hrs}h`;
}

interface ViewerSession {
  authorOrder: number[];
  groupIdx: number;
  itemIdx: number;
  enterX: number;
}

type GestureMode = 'idle' | 'pending' | 'holding' | 'swipe-x' | 'swipe-y';

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentUser,
  lang,
  onRefresh,
  onRequireAuth,
  onOpenProfile,
}) => {
  const isAr = lang === 'ar';
  // In RTL tray flows Right -> Left (next user is on Left, -1), in LTR Left -> Right (+1)
  const dirSign = isAr ? -1 : 1;

  // Client-side seen set for instant ring updates + merged with server `hasViewed`
  const [localViewedIds, setLocalViewedIds] = useState<Set<number>>(new Set());

  // Multi-group Instagram viewer state (authorOrder snapshotted per session so viewing doesn't re-sort mid-session)
  const [viewerSession, setViewerSession] = useState<ViewerSession | null>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [muted, setMuted] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyNotice, setReplyNotice] = useState('');
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Gesture drag state for smooth horizontal user swipe & vertical dismiss/viewers
  const [gestureMode, setGestureMode] = useState<GestureMode>('idle');
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [tapPulse, setTapPulse] = useState<'prev' | 'next' | null>(null);

  // Story creator & live camera state
  const [createOpen, setCreateOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'text'>('photo');
  const [textOverlay, setTextOverlay] = useState('');
  const [caption, setCaption] = useState('');
  const [audience, setAudience] = useState<'public' | 'close_friends'>('public');
  const [textBgIndex, setTextBgIndex] = useState(0);
  const [storyError, setStoryError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const progressRef = useRef(0);
  const holdTimeoutRef = useRef<number | null>(null);
  const tapPulseTimeoutRef = useRef<number | null>(null);
  const trackedViewRef = useRef<Set<number>>(new Set());
  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    mode: GestureMode;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    mode: 'idle',
  });

  // Group stories per author (chronological inside each author, unseen authors first)
  const { myGroup, otherGroups, allGroups, groupByAuthorId } = useMemo(() => {
    const map = new Map<number, HatStory[]>();
    for (const s of stories) {
      if (!map.has(s.authorId)) map.set(s.authorId, []);
      map.get(s.authorId)!.push(s);
    }

    const groups: StoryGroup[] = [];
    for (const [authorId, list] of map.entries()) {
      const sortedItems = [...list].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const isMine = Boolean(currentUser && authorId === currentUser.id);
      const unseenItems = sortedItems.filter(
        (item) => !item.hasViewed && !localViewedIds.has(item.id)
      );
      groups.push({
        author: sortedItems[sortedItems.length - 1].author,
        items: sortedItems,
        hasUnseen: unseenItems.length > 0,
        hasCloseFriendsUnseen: unseenItems.some((item) => item.audience === 'close_friends'),
        isMine,
      });
    }

    const mine = groups.find((g) => g.isMine) || null;
    const others = groups
      .filter((g) => !g.isMine)
      .sort((a, b) => {
        if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
        const aLast = new Date(a.items[a.items.length - 1].createdAt).getTime();
        const bLast = new Date(b.items[b.items.length - 1].createdAt).getTime();
        return bLast - aLast;
      });

    const combined = mine ? [mine, ...others] : others;
    const byId = new Map<number, StoryGroup>();
    for (const g of combined) {
      byId.set(g.author.id, g);
    }
    return { myGroup: mine, otherGroups: others, allGroups: combined, groupByAuthorId: byId };
  }, [stories, currentUser?.id, localViewedIds]);

  // Freeze tray author ordering while viewer is open so marking stories viewed won't re-sort mid-swipe
  const viewerGroups = useMemo(() => {
    if (!viewerSession) return [];
    return viewerSession.authorOrder
      .map((id) => groupByAuthorId.get(id))
      .filter((g): g is StoryGroup => Boolean(g && g.items.length > 0));
  }, [viewerSession?.authorOrder, groupByAuthorId]);

  const safeGroupIdx =
    viewerSession && viewerGroups.length > 0
      ? Math.min(viewerSession.groupIdx, viewerGroups.length - 1)
      : 0;
  const activeGroup = viewerSession ? viewerGroups[safeGroupIdx] || null : null;
  const safeItemIdx =
    viewerSession && activeGroup
      ? Math.min(viewerSession.itemIdx, activeGroup.items.length - 1)
      : 0;
  const activeStory =
    activeGroup && viewerSession ? activeGroup.items[safeItemIdx] || null : null;

  const prevGroup = viewerSession && safeGroupIdx > 0 ? viewerGroups[safeGroupIdx - 1] : null;
  const nextGroup =
    viewerSession && safeGroupIdx + 1 < viewerGroups.length ? viewerGroups[safeGroupIdx + 1] : null;

  const activeIsOwner = Boolean(currentUser && activeStory?.authorId === currentUser.id);
  const activeIsVideo = Boolean(
    activeStory && (activeStory.mediaType === 'video' || isVideoMediaUrl(activeStory.mediaUrl))
  );

  const pickStartIndex = useCallback(
    (group: StoryGroup, preferLast = false) => {
      if (preferLast) return Math.max(0, group.items.length - 1);
      const firstUnseen = group.items.findIndex(
        (item) => !item.hasViewed && !localViewedIds.has(item.id)
      );
      return firstUnseen >= 0 ? firstUnseen : 0;
    },
    [localViewedIds]
  );

  const resetProgress = useCallback(() => {
    progressRef.current = 0;
    setProgress(0);
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimeoutRef.current) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
  }, []);

  const closeViewer = useCallback(() => {
    clearHoldTimer();
    gestureRef.current = {
      pointerId: null,
      startX: 0,
      startY: 0,
      startTime: 0,
      mode: 'idle',
    };
    setGestureMode('idle');
    setDragOffset({ x: 0, y: 0 });
    setViewerSession(null);
    setPaused(false);
    setHolding(false);
    setViewersOpen(false);
    resetProgress();
  }, [clearHoldTimer, resetProgress]);

  const openGroupFromTray = useCallback(
    (groupIdx: number) => {
      const group = allGroups[groupIdx];
      if (!group || group.items.length === 0) return;
      const authorOrder = allGroups.map((g) => g.author.id);
      setViewerSession({
        authorOrder,
        groupIdx,
        itemIdx: pickStartIndex(group),
        enterX: 0,
      });
      resetProgress();
      setPaused(false);
      setHolding(false);
      setGestureMode('idle');
      setDragOffset({ x: 0, y: 0 });
      setReplyText('');
      setReplyNotice('');
      setViewersOpen(false);
    },
    [allGroups, pickStartIndex, resetProgress]
  );

  const jumpToGroup = useCallback(
    (targetGroupIdx: number, enterX = 0, preferLast = false) => {
      if (!viewerSession) return;
      const targetGroup = viewerGroups[targetGroupIdx];
      if (!targetGroup || targetGroup.items.length === 0) {
        closeViewer();
        return;
      }
      setViewerSession({
        authorOrder: viewerSession.authorOrder,
        groupIdx: targetGroupIdx,
        itemIdx: pickStartIndex(targetGroup, preferLast),
        enterX,
      });
      resetProgress();
      setPaused(false);
      setHolding(false);
      setReplyNotice('');
      setViewersOpen(false);
    },
    [viewerSession, viewerGroups, pickStartIndex, closeViewer, resetProgress]
  );

  const jumpToSegment = useCallback(
    (itemIdx: number) => {
      if (!viewerSession || !activeGroup) return;
      const clamped = Math.max(0, Math.min(itemIdx, activeGroup.items.length - 1));
      setViewerSession({
        authorOrder: viewerSession.authorOrder,
        groupIdx: safeGroupIdx,
        itemIdx: clamped,
        enterX: 0,
      });
      resetProgress();
      setReplyNotice('');
    },
    [viewerSession, activeGroup, safeGroupIdx, resetProgress]
  );

  const goNext = useCallback(() => {
    if (!viewerSession || !activeGroup) return;
    if (safeItemIdx + 1 < activeGroup.items.length) {
      setViewerSession({
        authorOrder: viewerSession.authorOrder,
        groupIdx: safeGroupIdx,
        itemIdx: safeItemIdx + 1,
        enterX: 0,
      });
      resetProgress();
      setReplyNotice('');
    } else if (safeGroupIdx + 1 < viewerGroups.length) {
      jumpToGroup(safeGroupIdx + 1, dirSign * 44, false);
    } else {
      closeViewer();
    }
  }, [
    viewerSession,
    activeGroup,
    safeItemIdx,
    safeGroupIdx,
    viewerGroups.length,
    jumpToGroup,
    dirSign,
    closeViewer,
    resetProgress,
  ]);

  const goPrev = useCallback(() => {
    if (!viewerSession || !activeGroup) return;
    if (safeItemIdx > 0) {
      setViewerSession({
        authorOrder: viewerSession.authorOrder,
        groupIdx: safeGroupIdx,
        itemIdx: safeItemIdx - 1,
        enterX: 0,
      });
      resetProgress();
      setReplyNotice('');
    } else if (safeGroupIdx > 0) {
      jumpToGroup(safeGroupIdx - 1, -dirSign * 44, true);
    } else {
      resetProgress();
    }
  }, [
    viewerSession,
    activeGroup,
    safeItemIdx,
    safeGroupIdx,
    jumpToGroup,
    dirSign,
    resetProgress,
  ]);

  const goNextRef = useRef(goNext);
  const goPrevRef = useRef(goPrev);
  const closeViewerRef = useRef(closeViewer);
  useEffect(() => {
    goNextRef.current = goNext;
    goPrevRef.current = goPrev;
    closeViewerRef.current = closeViewer;
  }, [goNext, goPrev, closeViewer]);

  // Mark story viewed when displayed
  useEffect(() => {
    if (!activeStory) return;
    setLocalViewedIds((prev) => {
      if (prev.has(activeStory.id)) return prev;
      const next = new Set(prev);
      next.add(activeStory.id);
      return next;
    });

    if (currentUser && !trackedViewRef.current.has(activeStory.id)) {
      trackedViewRef.current.add(activeStory.id);
      apiFetch(`/api/stories/${activeStory.id}/view`, {
        method: 'POST',
        body: JSON.stringify({}),
      }).catch(() => {});
    }
  }, [activeStory?.id, currentUser?.id]);

  // Auto-advance timer for Photo/Text stories (5s) — pauses cleanly during swipe/hold/input
  useEffect(() => {
    if (!activeStory || activeIsVideo) return;
    const effectivelyPaused =
      paused ||
      holding ||
      viewersOpen ||
      createOpen ||
      gestureMode === 'swipe-x' ||
      gestureMode === 'swipe-y';
    if (effectivelyPaused) return;

    const tickMs = 50;
    const step = (tickMs / PHOTO_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      progressRef.current = Math.min(100, progressRef.current + step);
      setProgress(progressRef.current);
      if (progressRef.current >= 100) {
        window.clearInterval(timer);
        goNextRef.current();
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [activeStory?.id, activeIsVideo, paused, holding, viewersOpen, createOpen, gestureMode]);

  // Play/pause video element when paused/holding/dragging changes
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeIsVideo) return;
    const effectivelyPaused =
      paused ||
      holding ||
      viewersOpen ||
      createOpen ||
      gestureMode === 'swipe-x' ||
      gestureMode === 'swipe-y';
    if (effectivelyPaused) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [paused, holding, viewersOpen, createOpen, gestureMode, activeStory?.id, activeIsVideo]);

  // Keyboard shortcuts when viewer is open (always reads fresh refs & ignores inputs)
  useEffect(() => {
    if (!viewerSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (document.activeElement?.tagName || '').toUpperCase();
      const isTyping = targetTag === 'INPUT' || targetTag === 'TEXTAREA';
      if (e.key === 'Escape') {
        closeViewerRef.current();
        return;
      }
      if (isTyping) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPaused((prev) => !prev);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isAr) goPrevRef.current();
        else goNextRef.current();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (isAr) goNextRef.current();
        else goPrevRef.current();
      } else if (e.key === 'ArrowUp' && activeIsOwner) {
        e.preventDefault();
        setViewersOpen(true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        closeViewerRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [Boolean(viewerSession), isAr, activeIsOwner]);

  useEffect(() => {
    return () => {
      clearHoldTimer();
      if (tapPulseTimeoutRef.current) window.clearTimeout(tapPulseTimeoutRef.current);
    };
  }, [clearHoldTimer]);

  const triggerTapPulse = (dir: 'prev' | 'next') => {
    setTapPulse(dir);
    if (tapPulseTimeoutRef.current) window.clearTimeout(tapPulseTimeoutRef.current);
    tapPulseTimeoutRef.current = window.setTimeout(() => setTapPulse(null), 180);
  };

  const handleReactStory = async (reaction: string) => {
    if (!activeStory) return;
    if (!currentUser) return onRequireAuth();
    try {
      await apiFetch(`/api/stories/${activeStory.id}/view`, {
        method: 'POST',
        body: JSON.stringify({ reaction }),
      });
      setReplyNotice(reaction);
      window.setTimeout(() => setReplyNotice(''), 1800);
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
      setReplyNotice(isAr ? 'تم إرسال الرد إلى الدردشة' : 'Sent to Direct Messages');
      window.setTimeout(() => setReplyNotice(''), 2200);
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
      // If activeGroup only had this one story, close viewer cleanly; otherwise stay/advance
      if (!activeGroup || activeGroup.items.length <= 1) {
        closeViewer();
      } else if (safeItemIdx >= activeGroup.items.length - 1) {
        jumpToSegment(Math.max(0, safeItemIdx - 1));
      }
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
      const compressed = await compressImageFile(file, 1440, 0.84);
      setMediaUrl(compressed);
      setMediaType('photo');
    }
  };

  const openCreatorStudio = () => {
    if (!currentUser) return onRequireAuth();
    setStoryError('');
    setCreateOpen(true);
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onRequireAuth();
    setStoryError('');
    if (!mediaUrl && !textOverlay.trim() && !caption.trim()) {
      setStoryError(
        isAr
          ? 'اختر صورة أو فيديو أو التقط بالكاميرا أو اكتب نصاً للقصة.'
          : 'Attach/capture media or enter story text.'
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

  // Unified Instagram Touch/Pointer Gesture Handler:
  // - Tap leading 30% -> Previous segment (Right in RTL, Left in LTR)
  // - Tap trailing 70% -> Next segment (Left in RTL, Right in LTR)
  // - Hold >170ms -> Pause & dim HUD overlays
  // - Horizontal Swipe -> Slide seamlessly between User Story Groups
  // - Vertical Swipe Down -> Pull card & dismiss viewer
  // - Vertical Swipe Up -> Viewers list (owner) or Reply focus (viewer)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (gestureRef.current.pointerId !== null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture fails on virtual pointers
    }
    clearHoldTimer();
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      mode: 'pending',
    };
    setGestureMode('pending');

    holdTimeoutRef.current = window.setTimeout(() => {
      if (gestureRef.current.mode === 'pending') {
        gestureRef.current.mode = 'holding';
        setGestureMode('holding');
        setHolding(true);
      }
    }, 170);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < 10) return;
      clearHoldTimer();
      g.mode = Math.abs(dx) >= Math.abs(dy) ? 'swipe-x' : 'swipe-y';
      setGestureMode(g.mode);
    }

    if (g.mode === 'swipe-x') {
      const movingToNext = dx * dirSign < 0;
      const atEdge = (movingToNext && !nextGroup) || (!movingToNext && !prevGroup);
      setDragOffset({ x: atEdge ? dx * 0.38 : dx, y: 0 });
    } else if (g.mode === 'swipe-y') {
      setDragOffset({ x: 0, y: dy < 0 ? dy * 0.28 : dy });
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    clearHoldTimer();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const elapsed = Math.max(1, Date.now() - g.startTime);
    const mode = g.mode;

    gestureRef.current.pointerId = null;
    gestureRef.current.mode = 'idle';
    setGestureMode('idle');

    if (cancelled) {
      setHolding(false);
      setDragOffset({ x: 0, y: 0 });
      return;
    }

    if (mode === 'holding') {
      setHolding(false);
      setDragOffset({ x: 0, y: 0 });
      return;
    }

    if (mode === 'swipe-x') {
      const cardWidth = stageRef.current?.clientWidth || 380;
      const movingToNext = dx * dirSign < 0;
      const absDx = Math.abs(dx);
      const isSwipe = absDx > 65 || (absDx > 28 && elapsed < 220);

      setDragOffset({ x: 0, y: 0 });
      if (isSwipe) {
        if (movingToNext) {
          if (nextGroup) {
            const incomingSlotSign = dirSign;
            jumpToGroup(safeGroupIdx + 1, dx + incomingSlotSign * cardWidth, false);
          } else if (absDx > 85) {
            closeViewer();
          }
        } else if (prevGroup) {
          const incomingSlotSign = -dirSign;
          jumpToGroup(safeGroupIdx - 1, dx + incomingSlotSign * cardWidth, false);
        }
      }
      return;
    }

    if (mode === 'swipe-y') {
      const isDismiss = dy > 90 || (dy > 40 && elapsed < 220);
      const isSwipeUp = dy < -60 || (dy < -30 && elapsed < 220);
      setDragOffset({ x: 0, y: 0 });

      if (isDismiss) {
        closeViewer();
      } else if (isSwipeUp) {
        if (activeIsOwner) {
          setViewersOpen(true);
        } else {
          setPaused(true);
          window.setTimeout(() => replyInputRef.current?.focus(), 40);
        }
      }
      return;
    }

    // Quick Tap -> Navigate story segments cleanly in RTL or LTR
    setDragOffset({ x: 0, y: 0 });
    const rect = (stageRef.current || e.currentTarget).getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const tappedPrev = isAr ? relX > 0.7 : relX < 0.3;

    if (tappedPrev) {
      triggerTapPulse('prev');
      goPrev();
    } else {
      triggerTapPulse('next');
      goNext();
    }
  };

  // Compute adjacent incoming user card during live horizontal drag
  const stageWidth = stageRef.current?.clientWidth || 380;
  const isDraggingX = gestureMode === 'swipe-x' && Math.abs(dragOffset.x) > 2;
  const draggingTowardNext = dragOffset.x * dirSign < 0;
  const incomingGroup = isDraggingX ? (draggingTowardNext ? nextGroup : prevGroup) : null;
  const incomingStory = incomingGroup ? incomingGroup.items[pickStartIndex(incomingGroup)] : null;
  const incomingOffsetX = isDraggingX
    ? dragOffset.x + (draggingTowardNext ? dirSign * stageWidth : -dirSign * stageWidth)
    : 0;
  const backdropOpacity =
    gestureMode === 'swipe-y' && dragOffset.y > 0
      ? Math.max(0.2, 1 - dragOffset.y / 480)
      : 1;
  const dragScale =
    gestureMode === 'swipe-y' && dragOffset.y > 0
      ? Math.max(0.86, 1 - dragOffset.y / 1400)
      : isDraggingX
      ? Math.max(0.94, 1 - Math.abs(dragOffset.x) / (stageWidth * 7))
      : 1;

  return (
    <>
      {/* Instagram-Style Horizontal Stories Tray */}
      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-1">
        {/* Your Story ("قصتي") Slot — Avatar + Corner (+) Badge */}
        <div className="shrink-0 w-[74px] flex flex-col items-center gap-1.5">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (!currentUser) return onRequireAuth();
                if (myGroup) {
                  openGroupFromTray(0);
                } else {
                  openCreatorStudio();
                }
              }}
              className="group relative active:scale-[0.95] transition-transform block"
              aria-label={isAr ? 'قصتي' : 'Your Story'}
            >
              <div
                className={`w-[68px] h-[68px] rounded-full p-[2.5px] ${
                  myGroup
                    ? myGroup.hasUnseen
                      ? 'bg-gradient-to-tr from-[#9F1239] via-[#E11D48] to-[#FF6B81] shadow-[0_0_16px_rgba(225,29,72,0.3)]'
                      : 'bg-slate-300 dark:bg-white/25'
                    : 'bg-transparent border-2 border-slate-300/70 dark:border-white/15'
                }`}
              >
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#050507] p-[2px]">
                  <div className="w-full h-full rounded-full overflow-hidden bg-[#111216] flex items-center justify-center">
                    {currentUser?.avatarUrl ? (
                      <ResilientMediaImage
                        src={currentUser.avatarUrl}
                        alt={currentUser.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="font-display font-bold text-base text-white">
                        {currentUser?.displayName?.slice(0, 2).toUpperCase() || 'HK'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </button>

            {/* Quick (+) Add Story Corner Badge */}
            <button
              type="button"
              onClick={openCreatorStudio}
              aria-label={isAr ? 'إضافة إلى قصتي' : 'Add to Story'}
              className="absolute bottom-0 end-0 w-6 h-6 rounded-full bg-gradient-to-tr from-[#EF4444] to-[#E11D48] text-white border-2 border-white dark:border-[#050507] flex items-center justify-center shadow-md active:scale-90 transition-transform"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
            </button>
          </div>
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate w-full text-center">
            {isAr ? 'قصتي' : 'Your Story'}
          </span>
        </div>

        {/* Grouped Other Authors (1 Ring per Author) */}
        {otherGroups.map((group) => {
          const groupIdx = allGroups.indexOf(group);
          const ringClass = !group.hasUnseen
            ? 'bg-slate-300 dark:bg-white/20'
            : group.hasCloseFriendsUnseen
            ? 'bg-gradient-to-tr from-emerald-500 via-emerald-400 to-teal-300 shadow-[0_0_14px_rgba(16,185,129,0.3)]'
            : 'bg-gradient-to-tr from-[#9F1239] via-[#E11D48] to-[#FF6B81] shadow-[0_0_14px_rgba(225,29,72,0.3)]';

          return (
            <button
              key={group.author.id}
              type="button"
              onClick={() => openGroupFromTray(groupIdx)}
              className="shrink-0 w-[74px] flex flex-col items-center gap-1.5 group active:scale-[0.95] transition-transform"
            >
              <div className={`relative w-[68px] h-[68px] rounded-full p-[2.5px] ${ringClass}`}>
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#050507] p-[2px]">
                  <div className="w-full h-full rounded-full overflow-hidden bg-[#111216] flex items-center justify-center">
                    {group.author.avatarUrl ? (
                      <ResilientMediaImage
                        src={group.author.avatarUrl}
                        alt={group.author.displayName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <span className="font-display font-bold text-base text-white">
                        {group.author.displayName.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>
                {group.items.length > 1 && (
                  <span className="absolute -bottom-0.5 end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#050507]/90 border border-white/25 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                    {group.items.length}
                  </span>
                )}
              </div>
              <span
                className={`text-[11px] truncate w-full text-center ${
                  group.hasUnseen
                    ? 'font-semibold text-slate-900 dark:text-white'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {group.author.displayName.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Full-Screen Instagram-Style Story Viewer */}
      {activeStory && activeGroup && viewerSession && (
        <motion.div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeViewer();
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: backdropOpacity }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 bg-[#050507]/95 backdrop-blur-md flex items-center justify-center sm:p-4 select-none overscroll-none overflow-hidden"
        >
          {/* Desktop Adjacent Previous User Preview Card */}
          {prevGroup && (
            <button
              type="button"
              onClick={() => jumpToGroup(safeGroupIdx - 1, -dirSign * 44, false)}
              aria-label={isAr ? 'قصة المستخدم السابق' : 'Previous user story'}
              className="hidden lg:flex relative w-44 aspect-[9/16] rounded-2xl overflow-hidden bg-[#111216] border border-white/10 opacity-45 hover:opacity-75 scale-90 transition-all me-6 shrink-0 flex-col items-center justify-center shadow-2xl"
            >
              {prevGroup.items[0]?.mediaUrl && !isVideoMediaUrl(prevGroup.items[0].mediaUrl) ? (
                <ResilientMediaImage
                  src={prevGroup.items[0].mediaUrl}
                  alt={prevGroup.author.displayName}
                  className="absolute inset-0 w-full h-full object-cover blur-[2px] brightness-75"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#9F1239]/50 via-[#1A0910] to-[#050507]" />
              )}
              <div className="relative z-10 flex flex-col items-center gap-2 px-3 text-white">
                <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#9F1239] to-[#E11D48]">
                  <MediaAvatar src={prevGroup.author.avatarUrl} name={prevGroup.author.displayName} size="md" />
                </div>
                <span className="text-xs font-semibold truncate max-w-[140px]">
                  {prevGroup.author.displayName}
                </span>
              </div>
            </button>
          )}

          {/* Centered Active Story Stage (with live Adjacent Group Card during horizontal swipe) */}
          <div
            ref={stageRef}
            className="relative w-full h-full sm:h-auto sm:max-w-sm sm:aspect-[9/16] overflow-hidden sm:rounded-3xl"
          >
            {/* Incoming Adjacent User Story Card (live peek during swipe-x) */}
            {incomingGroup && incomingStory && (
              <motion.div
                aria-hidden
                animate={{ x: incomingOffsetX, scale: 0.96, opacity: 0.92 }}
                transition={{ duration: 0 }}
                className="absolute inset-0 sm:rounded-3xl overflow-hidden bg-[#050507] sm:border sm:border-white/15 flex flex-col justify-between pt-safe pb-safe pointer-events-none"
              >
                {incomingStory.mediaUrl && !isVideoMediaUrl(incomingStory.mediaUrl) ? (
                  <ResilientMediaImage
                    src={incomingStory.mediaUrl}
                    alt={incomingStory.author.displayName}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-[#9F1239] via-[#1A0910] to-[#050507]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/70" />
                <div className="relative z-10 p-4 flex items-center gap-2.5 text-white">
                  <MediaAvatar
                    src={incomingGroup.author.avatarUrl}
                    name={incomingGroup.author.displayName}
                    size="sm"
                  />
                  <span className="text-sm font-semibold truncate">
                    {incomingGroup.author.displayName}
                  </span>
                </div>
              </motion.div>
            )}

            {/* Active Story Card */}
            <motion.div
              key={activeGroup.author.id}
              initial={{ x: viewerSession.enterX, y: 0, scale: 0.98, opacity: 0.94 }}
              animate={{
                x: dragOffset.x,
                y: dragOffset.y,
                scale: dragScale,
                opacity: 1,
              }}
              transition={
                gestureMode === 'swipe-x' || gestureMode === 'swipe-y'
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 460, damping: 38 }
              }
              className="relative w-full h-full sm:rounded-3xl overflow-hidden bg-[#050507] sm:border sm:border-white/15 flex flex-col justify-between pt-safe pb-safe shadow-2xl"
            >
              {/* Story Media Background */}
              {activeStory.mediaUrl ? (
                activeIsVideo ? (
                  <video
                    key={activeStory.id}
                    ref={videoRef}
                    src={resolveMediaUrl(activeStory.mediaUrl)}
                    autoPlay
                    muted={muted}
                    playsInline
                    onTimeUpdate={(e) => {
                      const vid = e.currentTarget;
                      if (vid.duration && Number.isFinite(vid.duration)) {
                        const nextPct = Math.min(100, (vid.currentTime / vid.duration) * 100);
                        progressRef.current = nextPct;
                        setProgress(nextPct);
                      }
                    }}
                    onEnded={() => goNextRef.current()}
                    className="absolute inset-0 w-full h-full object-cover bg-black"
                  />
                ) : (
                  <ResilientMediaImage
                    key={activeStory.id}
                    src={activeStory.mediaUrl}
                    alt={activeStory.caption || 'Story'}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#9F1239] via-[#1A0910] to-[#050507]" />
              )}

              {/* Readability Scrim */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/70 pointer-events-none" />

              {/* Subtle Edge Tap Pulse Feedback (prev / next) */}
              {tapPulse && (
                <div
                  className={`pointer-events-none absolute inset-y-0 z-10 w-16 transition-opacity duration-150 ${
                    (tapPulse === 'prev') === isAr
                      ? 'right-0 bg-gradient-to-l from-white/15 to-transparent'
                      : 'left-0 bg-gradient-to-r from-white/15 to-transparent'
                  }`}
                />
              )}

              {/* Unified Instagram Gesture Stage: Tap (30% prev / 70% next), Hold-to-Pause, Horizontal & Vertical Swipes */}
              <div
                role="presentation"
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={(e) => handleStagePointerEnd(e, false)}
                onPointerCancel={(e) => handleStagePointerEnd(e, true)}
                className="absolute inset-0 z-10 touch-none select-none cursor-pointer"
              />

              {/* Top Segmented Progress Bar + Author Header */}
              <div
                className={`relative z-30 p-3.5 sm:p-4 space-y-3 text-white transition-opacity duration-150 ${
                  holding ? 'opacity-15 pointer-events-none' : 'opacity-100'
                }`}
              >
                {/* Interactive Clickable Multi-Segment Progress Bars */}
                <div className="flex items-center gap-1">
                  {activeGroup.items.map((item, idx) => {
                    const pct =
                      idx < safeItemIdx
                        ? 100
                        : idx === safeItemIdx
                        ? progress
                        : 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => jumpToSegment(idx)}
                        aria-label={`${isAr ? 'القصة' : 'Story'} ${idx + 1}`}
                        className="flex-1 py-2 -my-2 group cursor-pointer focus:outline-none"
                      >
                        <div className="h-[3px] w-full rounded-full bg-white/30 overflow-hidden group-hover:h-[4px] transition-[height]">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full bg-white rounded-full transition-[width] duration-75 ease-linear"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenProfile) {
                        closeViewer();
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
                      <div className="text-sm font-semibold flex items-center gap-1.5 truncate">
                        <span className="truncate">{activeStory.author.displayName}</span>
                        <VerifiedBadge verified={activeStory.author.isVerified} />
                        <span className="text-[11px] font-normal text-white/65 shrink-0">
                          {formatStoryAge(activeStory.createdAt, isAr)}
                        </span>
                      </div>
                      {activeStory.audience === 'close_friends' && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 mt-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                          <span>{isAr ? 'الأصدقاء المقربون' : 'Close Friends'}</span>
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {activeIsVideo && (
                      <button
                        type="button"
                        onClick={() => setMuted((prev) => !prev)}
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center"
                      >
                        {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPaused((prev) => !prev)}
                      aria-label={paused ? 'Play' : 'Pause'}
                      className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center"
                    >
                      {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    </button>
                    {activeIsOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            closeViewer();
                            openCreatorStudio();
                          }}
                          aria-label={isAr ? 'إضافة قصة' : 'Add story'}
                          className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStory(activeStory.id)}
                          disabled={deletingId === activeStory.id}
                          aria-label={isAr ? 'حذف القصة' : 'Delete story'}
                          className="w-9 h-9 rounded-full bg-rose-500/80 hover:bg-rose-500 flex items-center justify-center disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={closeViewer}
                      aria-label="Close story"
                      className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Center Text Overlay Sticker */}
              {activeStory.textOverlay && (
                <div className="relative z-10 px-6 text-center pointer-events-none">
                  <span className="inline-block bg-black/55 backdrop-blur-md text-white px-5 py-3 rounded-2xl text-lg font-display font-bold shadow-xl border border-white/10">
                    {activeStory.textOverlay}
                  </span>
                </div>
              )}

              {/* Bottom Controls */}
              <div
                className={`relative z-30 p-3.5 sm:p-4 space-y-2.5 text-white transition-opacity duration-150 ${
                  holding ? 'opacity-15 pointer-events-none' : 'opacity-100'
                }`}
              >
                {activeStory.caption && (
                  <p className="text-sm text-white/95 leading-relaxed drop-shadow pointer-events-none">
                    {activeStory.caption}
                  </p>
                )}

                {replyNotice && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{replyNotice}</span>
                  </div>
                )}

                {activeIsOwner ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewersOpen(true)}
                      className="min-h-[42px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md inline-flex items-center gap-2 text-xs font-semibold transition-colors"
                    >
                      <Eye className="w-4 h-4 text-[#E11D48]" />
                      <span className="tabular-nums">
                        {activeStory.viewCount} {isAr ? 'مشاهدة' : 'views'}
                      </span>
                      {activeStory.viewers && activeStory.viewers.length > 0 && (
                        <span className="flex -space-x-1.5 rtl:space-x-reverse">
                          {activeStory.viewers.slice(0, 3).map((v) => (
                            <img
                              key={v.id}
                              src={v.avatarUrl || '/pwa-192x192.png'}
                              alt={v.displayName}
                              className="w-5 h-5 rounded-full object-cover ring-1 ring-black"
                            />
                          ))}
                        </span>
                      )}
                      <ChevronUp className="w-3.5 h-3.5 opacity-75" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeViewer();
                        openCreatorStudio();
                      }}
                      className="min-h-[42px] px-4 rounded-full bg-gradient-to-r from-[#EF4444] to-[#E11D48] text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-[#E11D48]/30"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{isAr ? 'قصة جديدة' : 'New Story'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Quick Emoji Reaction Bar */}
                    <div className="flex items-center justify-center gap-2.5">
                      {['❤️', '🔥', '😍', '😂', '👏', '✨'].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleReactStory(emoji)}
                          className="w-10 h-10 rounded-full bg-black/40 hover:bg-white/20 backdrop-blur-md border border-white/10 active:scale-125 flex items-center justify-center text-lg transition-transform"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>

                    {/* Instagram Rounded Pill Reply + Heart */}
                    <form onSubmit={handleSendStoryReply} className="flex items-center gap-2 w-full min-w-0">
                      <input
                        ref={replyInputRef}
                        type="text"
                        value={replyText}
                        onFocus={() => setPaused(true)}
                        onBlur={() => setPaused(false)}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={isAr ? 'أرسل رسالة...' : 'Send message...'}
                        className="flex-1 min-w-0 min-h-[44px] bg-black/45 backdrop-blur-md border border-white/30 rounded-full px-4 py-2 text-sm text-white placeholder:text-white/70 focus:outline-none focus:border-white"
                      />
                      {replyText.trim() ? (
                        <button
                          type="submit"
                          aria-label="Send story reply"
                          className="w-11 h-11 rounded-full bg-gradient-to-r from-[#EF4444] to-[#E11D48] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReactStory('❤️')}
                          aria-label="Like story"
                          className="w-11 h-11 rounded-full bg-black/45 border border-white/25 flex items-center justify-center shrink-0 active:scale-110 transition-transform text-[#E11D48]"
                        >
                          <Heart className="w-5 h-5 fill-current" />
                        </button>
                      )}
                    </form>
                  </>
                )}
              </div>
            </motion.div>
          </div>

          {/* Desktop Adjacent Next User Preview Card */}
          {nextGroup && (
            <button
              type="button"
              onClick={() => jumpToGroup(safeGroupIdx + 1, dirSign * 44, false)}
              aria-label={isAr ? 'قصة المستخدم التالي' : 'Next user story'}
              className="hidden lg:flex relative w-44 aspect-[9/16] rounded-2xl overflow-hidden bg-[#111216] border border-white/10 opacity-45 hover:opacity-75 scale-90 transition-all ms-6 shrink-0 flex-col items-center justify-center shadow-2xl"
            >
              {nextGroup.items[0]?.mediaUrl && !isVideoMediaUrl(nextGroup.items[0].mediaUrl) ? (
                <ResilientMediaImage
                  src={nextGroup.items[0].mediaUrl}
                  alt={nextGroup.author.displayName}
                  className="absolute inset-0 w-full h-full object-cover blur-[2px] brightness-75"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#9F1239]/50 via-[#1A0910] to-[#050507]" />
              )}
              <div className="relative z-10 flex flex-col items-center gap-2 px-3 text-white">
                <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#9F1239] to-[#E11D48]">
                  <MediaAvatar src={nextGroup.author.avatarUrl} name={nextGroup.author.displayName} size="md" />
                </div>
                <span className="text-xs font-semibold truncate max-w-[140px]">
                  {nextGroup.author.displayName}
                </span>
              </div>
            </button>
          )}

          {/* Desktop Prev/Next Step Chevrons */}
          <button
            type="button"
            onClick={goPrev}
            aria-label={isAr ? 'السابق' : 'Previous'}
            className="hidden sm:flex fixed top-1/2 -translate-y-1/2 start-4 z-50 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center backdrop-blur-md"
          >
            {isAr ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label={isAr ? 'التالي' : 'Next'}
            className="hidden sm:flex fixed top-1/2 -translate-y-1/2 end-4 z-50 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center backdrop-blur-md"
          >
            {isAr ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
          </button>
        </motion.div>
      )}

      {/* Instagram Viewers List Bottom Sheet */}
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
                      closeViewer();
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

      {/* Instagram-Grade Story Studio Sheet (Camera + Gallery + Text Card) */}
      <BottomSheetDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isAr ? 'إضافة إلى قصتي' : 'Create Story'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateStory} className="p-4 sm:p-5 space-y-4">
          {storyError && <ErrorBanner message={storyError} />}

          {/* Vertical Story Preview Canvas */}
          <div className="relative w-full h-56 rounded-2xl overflow-hidden border border-white/10 bg-[#050507] flex items-center justify-center">
            {mediaUrl ? (
              mediaType === 'video' || isVideoMediaUrl(mediaUrl) ? (
                <video
                  src={mediaUrl}
                  controls
                  playsInline
                  className="w-full h-full object-cover bg-black"
                />
              ) : (
                <img
                  src={mediaUrl}
                  alt="Story preview"
                  className="w-full h-full object-cover"
                />
              )
            ) : (
              <div
                className={`w-full h-full bg-gradient-to-br ${TEXT_THEMES[textBgIndex].bg} flex flex-col items-center justify-center p-5 text-center`}
              >
                <span className="font-display font-bold text-lg text-white">
                  {textOverlay || (isAr ? 'اكتب نص قصتك أو التقط بالكاميرا' : 'Type a text story or open Camera')}
                </span>
              </div>
            )}

            {mediaUrl && textOverlay && (
              <div className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 text-center">
                <span className="inline-block bg-black/55 backdrop-blur-md text-white px-4 py-2 rounded-xl text-sm font-bold">
                  {textOverlay}
                </span>
              </div>
            )}

            {mediaUrl && (
              <button
                type="button"
                onClick={() => {
                  setMediaUrl('');
                  setMediaType('photo');
                }}
                aria-label="Remove media"
                className="absolute top-2.5 end-2.5 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-[#E11D48]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 3 Quick Story Capture Modes: Camera | Gallery | Background Style */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#EF4444] to-[#E11D48] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shadow-[#E11D48]/30"
            >
              <Camera className="w-4 h-4" />
              <span>{isAr ? 'كاميرا' : 'Camera'}</span>
            </button>

            <label className="min-h-[44px] rounded-xl bg-[#F6F7FA] dark:bg-[#13141A] border border-slate-900/[0.08] dark:border-white/10 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#E11D48]/50">
              <ImagePlus className="w-4 h-4 text-[#E11D48]" />
              <span>{isAr ? 'المعرض' : 'Gallery'}</span>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setMediaUrl('');
                setTextBgIndex((prev) => (prev + 1) % TEXT_THEMES.length);
              }}
              className="min-h-[44px] rounded-xl bg-[#F6F7FA] dark:bg-[#13141A] border border-slate-900/[0.08] dark:border-white/10 text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-[#E11D48]/50"
            >
              <Type className="w-4 h-4 text-[#E11D48]" />
              <span>{isAr ? 'خلفية نص' : 'Card Bg'}</span>
            </button>
          </div>

          <input
            type="text"
            value={textOverlay}
            onChange={(e) => setTextOverlay(e.target.value)}
            placeholder={isAr ? 'نص بارز على القصة (Aa)...' : 'Text overlay sticker (Aa)...'}
            className="w-full min-h-[44px] bg-[#F6F7FA] dark:bg-[#0C0D12] border border-slate-900/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#E11D48]"
          />

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={isAr ? 'وصف مختصر (اختياري)' : 'Caption (optional)'}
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
                    ? aud === 'close_friends'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                      : 'border-[#E11D48] bg-[#E11D48]/12 text-[#E11D48]'
                    : 'border-slate-900/[0.08] dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                {aud === 'public'
                  ? isAr
                    ? 'قصتي (للجميع)'
                    : 'Your Story (Public)'
                  : isAr
                  ? 'الأصدقاء المقربون ★'
                  : 'Close Friends ★'}
              </button>
            ))}
          </div>

          <ActionButton type="submit" disabled={submitting} className="w-full">
            <Sparkles className="w-4 h-4" />
            {submitting
              ? isAr
                ? 'جارٍ النشر...'
                : 'Publishing...'
              : isAr
              ? 'مشاركة في قصتي'
              : 'Share to Your Story'}
          </ActionButton>
        </form>
      </BottomSheetDialog>

      {/* Live Camera Capture directly inside Story Studio */}
      <CameraCaptureModal
        open={cameraOpen}
        lang={lang}
        initialMode="photo"
        maxVideoSeconds={60}
        onClose={() => setCameraOpen(false)}
        onCaptured={(result) => {
          setStoryError('');
          setMediaUrl(result.dataUrl);
          setMediaType(result.kind);
        }}
      />
    </>
  );
};
