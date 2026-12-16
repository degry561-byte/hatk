import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  Edit3,
  Forward,
  KeyRound,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  Phone,
  PhoneOff,
  Pin,
  Plus,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import {
  decryptSecretMessage,
  encryptSecretMessage,
  getOrCreateDeviceIdentity,
} from '../lib/crypto';
import { compressImageFile } from '../lib/mediaUtils';
import { HatChannel, HatConversation, HatMessage, HatUser, Language } from '../types/hat';
import { MediaAvatar, ResilientMediaImage } from './MediaAvatar';
import {
  ActionButton,
  BottomSheetDialog,
  EmptyState,
  ErrorBanner,
  SegmentedTabs,
  SurfaceCard,
} from './ui/HatPrimitives';

interface MessagesViewProps {
  currentUser: HatUser | null;
  lang: Language;
  wsLastEvent: any;
  onSendWs: (payload: Record<string, unknown>) => void;
  onStartCall: (peer: HatUser, type: 'voice' | 'video') => void;
  onRequireAuth: () => void;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  currentUser,
  lang,
  wsLastEvent,
  onSendWs,
  onStartCall,
  onRequireAuth,
}) => {
  const [conversations, setConversations] = useState<HatConversation[]>([]);
  const [activeConv, setActiveConv] = useState<HatConversation | null>(null);
  const [channels, setChannels] = useState<HatChannel[]>([]);
  const [activeChannel, setActiveChannel] = useState<HatChannel | null>(null);
  const [channelBroadcastText, setChannelBroadcastText] = useState('');
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const [messages, setMessages] = useState<HatMessage[]>([]);
  const [filterMode, setFilterMode] = useState<
    'all' | 'direct' | 'group' | 'secret' | 'channels' | 'archived'
  >('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<HatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<HatMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<HatMessage | null>(null);
  const [forwardError, setForwardError] = useState('');
  const [forwardingId, setForwardingId] = useState<number | null>(null);
  const [futureDate, setFutureDate] = useState('');
  const [showFuturePicker, setShowFuturePicker] = useState(false);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [deviceFingerprint, setDeviceFingerprint] = useState('');
  const [verifyKeyOpen, setVerifyKeyOpen] = useState(false);
  const [inlineError, setInlineError] = useState('');

  // New conversation modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [allUsers, setAllUsers] = useState<HatUser[]>([]);
  const [newChatType, setNewChatType] = useState<'direct' | 'group' | 'secret'>('direct');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [groupTitle, setGroupTitle] = useState('');

  // Voice recording
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Initialize device E2EE identity & upload public key once signed in
  useEffect(() => {
    if (!currentUser) return;
    getOrCreateDeviceIdentity().then(async (identity) => {
      setDeviceFingerprint(identity.fingerprint);
      if (currentUser.identityFingerprint !== identity.fingerprint) {
        try {
          await apiFetch('/api/me', {
            method: 'PATCH',
            body: JSON.stringify({
              publicKeyJwk: identity.publicKeyJwk,
              identityFingerprint: identity.fingerprint,
            }),
          });
        } catch {
          // ignore
        }
      }
    });
  }, [currentUser?.id]);

  const loadConversations = async () => {
    if (!currentUser) return;
    const res = await apiFetch<{ conversations: HatConversation[] }>('/api/conversations');
    setConversations(res.conversations);
    if (!activeConv && res.conversations.length > 0) {
      setActiveConv(res.conversations[0]);
    }
  };

  const loadChannels = async () => {
    try {
      const res = await apiFetch<{ channels: HatChannel[] }>('/api/channels');
      const list = res?.channels || [];
      setChannels(list);
      setActiveChannel((prev) =>
        prev ? list.find((c) => c.id === prev.id) || list[0] || null : list[0] || null
      );
    } catch {
      // ignore
    }
  };

  const decryptMessagesIfNeeded = async (
    conv: HatConversation,
    rawMessages: HatMessage[]
  ): Promise<HatMessage[]> => {
    if (conv.type !== 'secret' || !currentUser) return rawMessages;
    const otherPeer = conv.participants.find((p) => p.id !== currentUser.id);
    const results: HatMessage[] = [];

    for (const m of rawMessages) {
      if (!m.isEncrypted || !m.ciphertext || !m.iv) {
        results.push(m);
        continue;
      }
      const peerKey =
        m.senderId === currentUser.id
          ? otherPeer?.publicKeyJwk
          : m.senderPublicKeyJwk || otherPeer?.publicKeyJwk;

      if (!peerKey) {
        results.push({
          ...m,
          decryptedText: '[Encrypted — peer device key unavailable]',
        });
        continue;
      }
      try {
        const plain = await decryptSecretMessage(m.ciphertext, m.iv, peerKey);
        results.push({ ...m, decryptedText: plain });
      } catch {
        results.push({
          ...m,
          decryptedText: '[Encrypted with a different device session key]',
        });
      }
    }
    return results;
  };

  const loadMessages = async (conv: HatConversation) => {
    if (!currentUser) return;
    try {
      const res = await apiFetch<{ messages?: HatMessage[] }>(
        `/api/conversations/${conv.id}/messages`
      );
      const hydrated = await decryptMessagesIfNeeded(conv, res?.messages || []);
      setMessages(hydrated);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err: any) {
      setInlineError(err?.message || 'Failed to load messages');
    }
  };

  useEffect(() => {
    if (currentUser) {
      loadConversations();
      loadChannels();
      apiFetch<{ users?: HatUser[] }>('/api/users')
        .then((r) => setAllUsers(r?.users || []))
        .catch(() => {});
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (activeConv) {
      loadMessages(activeConv);
    }
  }, [activeConv?.id]);

  useEffect(() => {
    if (!wsLastEvent || !activeConv) return;
    if (
      wsLastEvent.type === 'message:new' &&
      wsLastEvent.conversationId === activeConv.id
    ) {
      decryptMessagesIfNeeded(activeConv, [wsLastEvent.message]).then((dec) => {
        setMessages((prev) =>
          prev.some((m) => m.id === dec[0].id) ? prev : [...prev, dec[0]]
        );
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      });
      loadConversations();
    } else if (
      wsLastEvent.type === 'message:updated' &&
      wsLastEvent.conversationId === activeConv.id
    ) {
      decryptMessagesIfNeeded(activeConv, [wsLastEvent.message]).then((dec) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === dec[0].id ? dec[0] : m))
        );
      });
      loadConversations();
    } else if (
      wsLastEvent.type === 'typing' &&
      wsLastEvent.conversationId === activeConv.id &&
      wsLastEvent.userId !== currentUser?.id
    ) {
      setTypingUser(wsLastEvent.isTyping ? wsLastEvent.displayName : null);
    }
  }, [wsLastEvent]);

  if (!currentUser) {
    return (
      <EmptyState
        icon={Lock}
        title={lang === 'ar' ? 'الرسائل والمحادثات السرية' : 'Encrypted Messaging & Calls'}
        description={
          lang === 'ar'
            ? 'سجّل الدخول لبدء المحادثات الفورية أو محادثات E2EE السرية المشفرة من طرف إلى طرف.'
            : 'Sign in to access real-time chats, voice notes, Future Messages, and ECDH Secret Chats.'
        }
        action={
          <ActionButton onClick={onRequireAuth}>
            {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in with Google'}
          </ActionButton>
        }
      />
    );
  }

  const getConversationDisplay = (conv: HatConversation) => {
    if (conv.title) return { name: conv.title, peer: null };
    const peer = conv.participants.find((p) => p.id !== currentUser.id) || conv.participants[0];
    return { name: peer?.displayName || 'Chat', peer };
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv) return;
    if (!draft.trim() && !attachmentUrl) return;
    setInlineError('');

    const isSecret = activeConv.type === 'secret';
    const peer = activeConv.participants.find((p) => p.id !== currentUser.id);

    if (isSecret) {
      if (!peer?.publicKeyJwk) {
        setInlineError(
          lang === 'ar'
            ? 'لم يقم الطرف الآخر بتفعيل مفتاح جهازه للمحادثة السرية بعد.'
            : 'The recipient has not generated a device E2EE key yet. They must open Messages once.'
        );
        return;
      }
      const enc = await encryptSecretMessage(draft.trim(), peer.publicKeyJwk);
      await apiFetch(`/api/conversations/${activeConv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          isEncrypted: true,
          ciphertext: enc.ciphertext,
          iv: enc.iv,
          senderPublicKeyJwk: enc.senderPublicKeyJwk,
          messageType: 'text',
          replyToId: replyTo?.id ?? null,
        }),
      });
    } else {
      await apiFetch(`/api/conversations/${activeConv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          plaintext: draft.trim(),
          messageType: futureDate
            ? 'future'
            : attachmentUrl
            ? attachmentUrl.startsWith('data:audio/')
              ? 'voice'
              : attachmentUrl.startsWith('data:image/')
              ? 'image'
              : 'file'
            : 'text',
          attachmentUrl,
          attachmentName,
          replyToId: replyTo?.id ?? null,
          deliverAt: futureDate ? new Date(futureDate).toISOString() : null,
        }),
      });
    }

    setDraft('');
    setAttachmentUrl('');
    setAttachmentName('');
    setReplyTo(null);
    setFutureDate('');
    setShowFuturePicker(false);
    loadMessages(activeConv);
    loadConversations();
  };

  const handleStartVoiceNote = async () => {
    setInlineError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          setAttachmentUrl(String(reader.result || ''));
          setAttachmentName(`voice-note-${recSeconds}s.webm`);
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      setInlineError(
        lang === 'ar'
          ? 'يرجى تفعيل إذن الميكروفون لتسجيل رسالة صوتية.'
          : 'Microphone permission is required for voice notes.'
      );
    }
  };

  const handleStopVoiceNote = () => {
    recorderRef.current?.stop();
    if (timerRef.current) clearInterval(timerRef.current);
    setRecording(false);
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setInlineError('');
    try {
      if (file.type.startsWith('image/')) {
        const compressed = await compressImageFile(file, 1400, 0.82);
        setAttachmentUrl(compressed);
        setAttachmentName(file.name);
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setInlineError(
          lang === 'ar'
            ? 'الحد الأقصى لحجم الملف المرفق 5 ميجابايت.'
            : 'Maximum file attachment size is 5 MB.'
        );
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setAttachmentUrl(String(reader.result || ''));
        setAttachmentName(file.name);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setInlineError(err?.message || 'Failed to read attachment');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !editingMsg || !editDraft.trim()) return;
    setSavingEdit(true);
    setInlineError('');
    try {
      const peer = activeConv.participants.find((p) => p.id !== currentUser.id);
      if (editingMsg.isEncrypted || activeConv.type === 'secret') {
        if (!peer?.publicKeyJwk) {
          setInlineError(
            lang === 'ar'
              ? 'مفتاح جهاز الطرف الآخر غير متاح لإعادة تشفير الرسالة.'
              : 'Peer E2EE key unavailable to re-encrypt edited message.'
          );
          return;
        }
        const enc = await encryptSecretMessage(editDraft.trim(), peer.publicKeyJwk);
        const res = await apiFetch<{ message: HatMessage }>(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ciphertext: enc.ciphertext,
            iv: enc.iv,
            senderPublicKeyJwk: enc.senderPublicKeyJwk,
          }),
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === editingMsg.id
              ? { ...res.message, decryptedText: editDraft.trim() }
              : m
          )
        );
      } else {
        const res = await apiFetch<{ message: HatMessage }>(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ plaintext: editDraft.trim() }),
        });
        setMessages((prev) =>
          prev.map((m) => (m.id === editingMsg.id ? res.message : m))
        );
      }
      setEditingMsg(null);
      setEditDraft('');
      loadConversations();
    } catch (err: any) {
      setInlineError(err?.message || 'Failed to edit message');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleForwardTo = async (targetConv: HatConversation) => {
    if (!forwardMsg) return;
    setForwardError('');
    setForwardingId(targetConv.id);
    try {
      if (forwardMsg.isEncrypted || targetConv.type === 'secret') {
        const sourcePlain = forwardMsg.isEncrypted
          ? forwardMsg.decryptedText
          : forwardMsg.plaintext;
        if (!sourcePlain || sourcePlain.startsWith('[Encrypted')) {
          setForwardError(
            lang === 'ar'
              ? 'تعذر فك تشفير الرسالة لإعادة توجيهها.'
              : 'Unable to decrypt message content for forwarding.'
          );
          return;
        }
        const peer = targetConv.participants.find((p) => p.id !== currentUser.id);
        if (!peer?.publicKeyJwk) {
          setForwardError(
            lang === 'ar'
              ? 'الطرف المستلم لم يفعّل مفتاح التشفير E2EE بعد.'
              : 'Target recipient has not enabled E2EE device keys yet.'
          );
          return;
        }
        const enc = await encryptSecretMessage(
          `Forwarded:\n${sourcePlain}`,
          peer.publicKeyJwk
        );
        await apiFetch(`/api/messages/${forwardMsg.id}/forward`, {
          method: 'POST',
          body: JSON.stringify({
            targetConversationId: targetConv.id,
            ciphertext: enc.ciphertext,
            iv: enc.iv,
            senderPublicKeyJwk: enc.senderPublicKeyJwk,
          }),
        });
      } else {
        await apiFetch(`/api/messages/${forwardMsg.id}/forward`, {
          method: 'POST',
          body: JSON.stringify({ targetConversationId: targetConv.id }),
        });
      }
      setForwardMsg(null);
      loadConversations();
      if (activeConv?.id === targetConv.id) {
        loadMessages(targetConv);
      }
    } catch (err: any) {
      setForwardError(err?.message || 'Failed to forward message');
    } finally {
      setForwardingId(null);
    }
  };

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUserIds.length === 0) return;
    const res = await apiFetch<{ conversation: HatConversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        type: newChatType,
        title: newChatType === 'group' ? groupTitle : '',
        participantIds: selectedUserIds,
        disappearSeconds: newChatType === 'secret' ? 300 : 0,
      }),
    });
    setNewChatOpen(false);
    setSelectedUserIds([]);
    setGroupTitle('');
    await loadConversations();
    const freshList = await apiFetch<{ conversations: HatConversation[] }>('/api/conversations');
    const created = freshList.conversations.find((c) => c.id === res.conversation.id);
    if (created) {
      setActiveConv(created);
      setMobileThreadOpen(true);
    }
  };

  const startCall = (type: 'voice' | 'video') => {
    if (!activeConv || !currentUser) return;
    const peer = activeConv.participants.find((p) => p.id !== currentUser.id);
    if (!peer) return;
    onStartCall(peer, type);
  };

  const handleToggleSubscribeChannel = async (channelId: number) => {
    if (!currentUser) return onRequireAuth();
    await apiFetch(`/api/channels/${channelId}/subscribe`, { method: 'POST' });
    loadChannels();
  };

  const handleBroadcastToChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel || !channelBroadcastText.trim()) return;
    await apiFetch(`/api/channels/${activeChannel.id}/posts`, {
      method: 'POST',
      body: JSON.stringify({ content: channelBroadcastText.trim() }),
    });
    setChannelBroadcastText('');
    loadChannels();
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    const res = await apiFetch<{ channel: HatChannel }>('/api/channels', {
      method: 'POST',
      body: JSON.stringify({ name: newChannelName.trim(), description: newChannelDesc.trim() }),
    });
    setNewChannelOpen(false);
    setNewChannelName('');
    setNewChannelDesc('');
    await loadChannels();
    if (res?.channel) {
      setActiveChannel(res.channel);
      setMobileThreadOpen(true);
    }
  };

  const filteredConvs = conversations.filter((c) => {
    if (filterMode === 'archived' && !c.isArchived) return false;
    if (filterMode !== 'archived' && c.isArchived) return false;
    if (filterMode === 'direct' && c.type !== 'direct') return false;
    if (filterMode === 'group' && c.type !== 'group') return false;
    if (filterMode === 'secret' && c.type !== 'secret') return false;
    if (searchTerm.trim()) {
      const info = getConversationDisplay(c);
      return info.name.toLowerCase().includes(searchTerm.toLowerCase());
    }
    return true;
  });

  const filteredChannels = channels.filter((ch) =>
    searchTerm.trim()
      ? ch.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        ch.description.toLowerCase().includes(searchTerm.toLowerCase())
      : true
  );

  const activeInfo = activeConv ? getConversationDisplay(activeConv) : null;
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <SurfaceCard className="overflow-hidden grid grid-cols-1 lg:grid-cols-12 w-full min-w-0 rounded-none border-x-0 border-t-0 shadow-none lg:rounded-3xl lg:border lg:shadow-sm dark:bg-[#050507] h-[calc(100dvh-3.375rem-4.15rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] min-h-[380px] lg:h-[700px]">
      {/* Left Conversation / Channel List */}
      <div
        className={`min-w-0 w-full lg:col-span-4 lg:border-e border-[#111426]/[0.07] dark:border-white/[0.08] flex flex-col min-h-0 bg-white dark:bg-[#050507] ${
          mobileThreadOpen ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#111426]/[0.07] dark:border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-lg text-[#111426] dark:text-[#F4F5FA]">
              {lang === 'ar' ? 'المحادثات والقنوات' : 'HATK Chat'}
            </h2>
            <ActionButton
              size="sm"
              onClick={() =>
                filterMode === 'channels' ? setNewChannelOpen(true) : setNewChatOpen(true)
              }
              aria-label={filterMode === 'channels' ? 'New Channel' : 'New Conversation'}
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'جديد' : 'New'}</span>
            </ActionButton>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                filterMode === 'channels'
                  ? lang === 'ar'
                    ? 'بحث في القنوات...'
                    : 'Search channels...'
                  : lang === 'ar'
                  ? 'بحث في المحادثات...'
                  : 'Search conversations...'
              }
              className="w-full min-h-[42px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl ps-9 pe-3 py-2 text-xs focus:outline-none focus:border-[#725CFF]"
            />
          </div>

          <SegmentedTabs
            value={filterMode}
            onChange={(id) => {
              setFilterMode(id as any);
              setMobileThreadOpen(false);
            }}
            items={[
              { id: 'all', label: lang === 'ar' ? 'الكل' : 'All' },
              { id: 'direct', label: lang === 'ar' ? 'خاص' : 'Direct' },
              { id: 'group', label: lang === 'ar' ? 'مجموعات' : 'Groups', icon: Users },
              { id: 'secret', label: lang === 'ar' ? 'سري' : 'Secret', icon: Lock },
              { id: 'channels', label: lang === 'ar' ? 'قنوات' : 'Channels', icon: Radio },
              { id: 'archived', label: lang === 'ar' ? 'الأرشيف' : 'Archived' },
            ]}
          />
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#111426]/[0.05] dark:divide-white/[0.06]">
          {filterMode === 'channels' ? (
            filteredChannels.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {lang === 'ar' ? 'لا توجد قنوات مطابقة.' : 'No channels match this search.'}
              </div>
            ) : (
              filteredChannels.map((ch) => {
                const selected = activeChannel?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setActiveChannel(ch);
                      setMobileThreadOpen(true);
                    }}
                    className={`w-full min-h-[68px] p-3.5 flex items-center gap-3 text-start transition-colors ${
                      selected
                        ? 'bg-[#725CFF]/10'
                        : 'hover:bg-[#111426]/[0.02] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#29D3C2]/15 text-[#29D3C2] flex items-center justify-center shrink-0">
                      <Radio className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] truncate">
                          {ch.name}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {ch.subscriberCount}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {ch.posts[0]?.content || ch.description}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : filteredConvs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'لا توجد محادثات مطابقة.' : 'No conversations match this filter.'}
            </div>
          ) : (
            filteredConvs.map((c) => {
              const { name, peer } = getConversationDisplay(c);
              const selected = activeConv?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setActiveConv(c);
                    setMobileThreadOpen(true);
                  }}
                  className={`w-full min-h-[68px] p-3.5 flex items-center gap-3 text-start transition-colors ${
                    selected
                      ? 'bg-[#725CFF]/10'
                      : 'hover:bg-[#111426]/[0.02] dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <MediaAvatar
                    src={peer?.avatarUrl}
                    name={name}
                    size="md"
                    isOnline={peer?.isOnline}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] truncate flex items-center gap-1.5">
                        {c.type === 'secret' && (
                          <Lock className="w-3.5 h-3.5 text-[#29D3C2] shrink-0" />
                        )}
                        {name}
                      </span>
                      {c.isPinned && <Pin className="w-3.5 h-3.5 text-[#725CFF] shrink-0" />}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {c.type === 'secret'
                        ? lang === 'ar'
                          ? 'رسالة مشفرة من طرف إلى طرف'
                          : 'End-to-end encrypted'
                        : c.lastMessage?.plaintext ||
                          (c.lastMessage?.attachmentName
                            ? c.lastMessage.attachmentName
                            : lang === 'ar'
                            ? 'لا توجد رسائل بعد'
                            : 'No messages yet')}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Thread or Channel Feed — Full-screen on mobile phones when opened */}
      <div
        className={`min-w-0 w-full max-w-full overflow-hidden lg:col-span-8 flex-col min-h-0 bg-white dark:bg-[#050507] ${
          mobileThreadOpen
            ? 'fixed inset-0 z-50 h-[100dvh] lg:static lg:z-auto lg:h-auto flex'
            : 'hidden lg:flex'
        }`}
      >
        {filterMode === 'channels' ? (
          activeChannel ? (
            <>
              <div className="px-4 pt-safe py-3 border-b border-[#111426]/[0.07] dark:border-white/[0.08] bg-white/95 dark:bg-[#0B0C10]/95 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileThreadOpen(false)}
                    aria-label="Back to channels"
                    className="lg:hidden min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    <BackIcon className="w-5 h-5" />
                  </button>
                  <div className="w-9 h-9 rounded-xl bg-[#29D3C2]/15 text-[#29D3C2] flex items-center justify-center shrink-0">
                    <Radio className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] truncate">
                      {activeChannel.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      @{activeChannel.slug} · {activeChannel.subscriberCount}{' '}
                      {lang === 'ar' ? 'مشترك' : 'subscribers'}
                    </div>
                  </div>
                </div>
                <ActionButton
                  size="sm"
                  variant={activeChannel.isSubscribed ? 'secondary' : 'primary'}
                  onClick={() => handleToggleSubscribeChannel(activeChannel.id)}
                >
                  {activeChannel.isSubscribed
                    ? lang === 'ar'
                      ? 'مشترك'
                      : 'Subscribed'
                    : lang === 'ar'
                    ? 'اشتراك'
                    : 'Subscribe'}
                </ActionButton>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F4F5FA]/70 dark:bg-[#050507]">
                {activeChannel.description && (
                  <div className="p-3 rounded-xl bg-white/90 dark:bg-white/[0.05] text-xs text-slate-600 dark:text-slate-300">
                    {activeChannel.description}
                  </div>
                )}
                {activeChannel.posts.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    {lang === 'ar' ? 'لا توجد رسائل بث بعد.' : 'No channel broadcasts yet.'}
                  </div>
                ) : (
                  activeChannel.posts.map((cp) => (
                    <div
                      key={cp.id}
                      className="p-4 rounded-2xl bg-white dark:bg-[#181C32] border border-[#111426]/[0.07] dark:border-white/[0.08] space-y-2"
                    >
                      <p className="text-sm text-[#111426] dark:text-[#F4F5FA] leading-relaxed whitespace-pre-line">
                        {cp.content}
                      </p>
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/channel-posts/${cp.id}/react`, {
                                method: 'POST',
                                body: JSON.stringify({ key: 'heart' }),
                              });
                              loadChannels();
                            }}
                            className="hover:text-[#725CFF] tabular-nums"
                          >
                            ❤️ {cp.reactions?.heart || 0}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/channel-posts/${cp.id}/react`, {
                                method: 'POST',
                                body: JSON.stringify({ key: 'spark' }),
                              });
                              loadChannels();
                            }}
                            className="hover:text-[#725CFF] tabular-nums"
                          >
                            ✨ {cp.reactions?.spark || 0}
                          </button>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {new Date(cp.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {activeChannel.ownerId === currentUser.id && (
                <form
                  onSubmit={handleBroadcastToChannel}
                  className="px-2.5 py-2.5 sm:p-3.5 pb-safe border-t border-[#111426]/[0.07] dark:border-white/[0.08] flex items-center gap-1.5 sm:gap-2 w-full min-w-0 bg-white dark:bg-[#0B0C10] shrink-0"
                >
                  <input
                    type="text"
                    value={channelBroadcastText}
                    onChange={(e) => setChannelBroadcastText(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'انشر تحديثاً لمشتركي القناة...'
                        : 'Broadcast message to subscribers...'
                    }
                    className="flex-1 min-w-0 w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#13141A] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm text-[#111426] dark:text-white focus:outline-none focus:border-[#E11D48]"
                  />
                  <ActionButton type="submit" size="sm" variant="primary" className="shrink-0">
                    <Send className="w-4 h-4" />
                  </ActionButton>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center p-6 text-slate-500">
              <Radio className="w-8 h-8 text-[#29D3C2]/70" />
              <p className="text-sm font-medium">
                {lang === 'ar' ? 'اختر قناة أو أنشئ قناة جديدة' : 'Select or create a broadcast channel'}
              </p>
            </div>
          )
        ) : activeConv && activeInfo ? (
          <>
            {/* Thread Header */}
            <div className="px-2.5 sm:px-3.5 pt-safe py-2.5 sm:py-3 border-b border-[#111426]/[0.07] dark:border-white/[0.08] bg-white/95 dark:bg-[#0B0C10]/95 backdrop-blur-xl flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileThreadOpen(false)}
                  aria-label="Back to conversations"
                  className="lg:hidden w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] shrink-0"
                >
                  <BackIcon className="w-5 h-5" />
                </button>

                <MediaAvatar
                  src={activeInfo.peer?.avatarUrl}
                  name={activeInfo.name}
                  size="sm"
                  isOnline={activeInfo.peer?.isOnline}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-[#111426] dark:text-[#F4F5FA] flex items-center gap-1.5 truncate">
                    {activeConv.type === 'secret' && (
                      <ShieldCheck className="w-4 h-4 text-[#29D3C2] shrink-0" />
                    )}
                    <span className="truncate">{activeInfo.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {typingUser
                      ? `${typingUser} ${lang === 'ar' ? 'يكتب الآن...' : 'is typing...'}`
                      : activeConv.type === 'secret'
                      ? 'ECDH P-256 · AES-GCM'
                      : activeInfo.peer?.isOnline
                      ? lang === 'ar'
                        ? 'متصل الآن'
                        : 'Online'
                      : `@${activeInfo.peer?.username || 'group'}`}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                {activeConv.type === 'secret' && (
                  <button
                    type="button"
                    onClick={() => setVerifyKeyOpen(true)}
                    className="min-h-[36px] px-2 rounded-xl bg-[#29D3C2]/15 text-[#111426] dark:text-[#29D3C2] text-xs font-semibold flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {lang === 'ar' ? 'التحقق' : 'Verify'}
                    </span>
                  </button>
                )}

                <select
                  value={activeConv.disappearSeconds}
                  onChange={async (e) => {
                    const secs = Number(e.target.value);
                    await apiFetch(`/api/conversations/${activeConv.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ disappearSeconds: secs }),
                    });
                    loadConversations();
                  }}
                  title="Disappearing messages timer"
                  className="hidden sm:block min-h-[38px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-2 py-1 text-xs"
                >
                  <option value={0}>Timer: Off</option>
                  <option value={30}>30s</option>
                  <option value={300}>5m</option>
                  <option value={86400}>24h</option>
                </select>

                <button
                  type="button"
                  onClick={() => startCall('voice')}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300"
                  title="Voice Call"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => startCall('video')}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300"
                  title="Video Call"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/conversations/${activeConv.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isPinned: !activeConv.isPinned }),
                    });
                    loadConversations();
                  }}
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center ${
                    activeConv.isPinned ? 'text-[#E11D48]' : 'text-slate-600 dark:text-slate-300'
                  }`}
                  title="Pin Chat"
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/conversations/${activeConv.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isArchived: !activeConv.isArchived }),
                    });
                    setActiveConv(null);
                    setMobileThreadOpen(false);
                    loadConversations();
                  }}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300"
                  title="Archive Chat"
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>
            </div>

            {inlineError && (
              <div className="px-4 pt-3">
                <ErrorBanner message={inlineError} />
              </div>
            )}

            {/* Messages Canvas */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 bg-[#F4F5FA]/70 dark:bg-[#050507]">
              {activeConv.type === 'secret' && (
                <div className="text-center text-xs text-slate-500 py-2.5 px-4 rounded-xl bg-white/90 dark:bg-white/[0.05] max-w-md mx-auto">
                  <Lock className="w-3.5 h-3.5 inline me-1 text-[#29D3C2]" />
                  {lang === 'ar'
                    ? 'المحادثة السرية مشفرة محلياً عبر ECDH P-256 و AES-GCM. الخادم لا يملك مفاتيح فك التشفير.'
                    : 'Messages in this Secret Chat are encrypted on your device via ECDH P-256 + AES-GCM-256.'}
                </div>
              )}

              {messages.map((m) => {
                const isMine = m.senderId === currentUser.id;
                const bodyText = m.isEncrypted ? m.decryptedText : m.plaintext;
                const isScheduledFuture =
                  m.deliverAt && new Date(m.deliverAt).getTime() > Date.now();

                return (
                  <div
                    key={m.id}
                    className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[84%] sm:max-w-[74%] px-4 py-2.5 space-y-1.5 rounded-2xl ${
                        isMine
                          ? 'bg-gradient-to-br from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white rounded-ee-md shadow-sm shadow-[#E11D48]/25'
                          : 'bg-white dark:bg-[#13141A] text-[#111426] dark:text-[#F4F5FA] border border-[#111426]/[0.07] dark:border-white/[0.08] rounded-es-md'
                      }`}
                    >
                      {isScheduledFuture && (
                        <div className="text-[11px] opacity-85 flex items-center gap-1">
                          <CalendarClock className="w-3 h-3" />
                          Future delivery: {new Date(m.deliverAt!).toLocaleString()}
                        </div>
                      )}

                      {m.expiresAt && (
                        <div className="text-[11px] opacity-85 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {lang === 'ar' ? 'رسالة مؤقتة' : 'Disappearing'}
                        </div>
                      )}

                      {m.attachmentUrl && (
                        <div className="pt-1">
                          {m.attachmentUrl.startsWith('data:audio/') ||
                          m.messageType === 'voice' ||
                          /\.(ogg|mp3|wav|m4a)(\?|$)/i.test(m.attachmentUrl) ? (
                            <audio
                              src={resolveMediaUrl(m.attachmentUrl)}
                              controls
                              className="h-8 max-w-full"
                            />
                          ) : m.attachmentUrl.startsWith('data:image/') ||
                            /\.(jpe?g|png|webp|gif)(\?|$)/i.test(m.attachmentUrl) ? (
                            <ResilientMediaImage
                              src={m.attachmentUrl}
                              alt={m.attachmentName || 'Image'}
                              className="max-h-56 rounded-xl object-cover"
                            />
                          ) : (
                            <a
                              href={resolveMediaUrl(m.attachmentUrl)}
                              download={m.attachmentName || 'attachment'}
                              className="underline text-xs"
                            >
                              {m.attachmentName || 'Download File'}
                            </a>
                          )}
                        </div>
                      )}

                      {bodyText && (
                        <p className="text-sm leading-relaxed whitespace-pre-line">{bodyText}</p>
                      )}

                      <div className="flex items-center justify-between gap-3 text-[10px] opacity-75 pt-0.5">
                        <span className="tabular-nums">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {m.editedAt && (
                            <span className="ms-1 opacity-85">
                              ({lang === 'ar' ? 'معدلة' : 'edited'})
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/messages/${m.id}/react`, {
                                method: 'POST',
                                body: JSON.stringify({ emoji: '❤️' }),
                              });
                              loadMessages(activeConv);
                            }}
                            className="hover:opacity-100"
                          >
                            ❤️ {(m.reactions?.['❤️'] || []).length || ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyTo(m)}
                            className="hover:underline"
                          >
                            {lang === 'ar' ? 'رد' : 'Reply'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setForwardError('');
                              setForwardMsg(m);
                            }}
                            title={lang === 'ar' ? 'إعادة توجيه' : 'Forward'}
                            className="hover:opacity-100"
                          >
                            <Forward className="w-3 h-3" />
                          </button>
                          {isMine && !m.isDeleted && (m.messageType === 'text' || m.isEncrypted) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(m);
                                setEditDraft(bodyText || '');
                              }}
                              title={lang === 'ar' ? 'تعديل' : 'Edit'}
                              className="hover:opacity-100"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                          )}
                          {isMine && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/messages/${m.id}`, {
                                  method: 'DELETE',
                                });
                                loadMessages(activeConv);
                              }}
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {editingMsg && (
              <form
                onSubmit={handleSaveEdit}
                className="px-3.5 py-2.5 border-t border-[#111426]/[0.07] dark:border-white/[0.08] bg-[#725CFF]/[0.06] flex items-center gap-2 shrink-0"
              >
                <Edit3 className="w-4 h-4 text-[#725CFF] shrink-0" />
                <input
                  type="text"
                  required
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  placeholder={lang === 'ar' ? 'تعديل الرسالة...' : 'Edit message...'}
                  className="flex-1 min-h-[38px] bg-white dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-[#725CFF]"
                />
                <ActionButton type="submit" size="sm" disabled={savingEdit}>
                  <Check className="w-3.5 h-3.5" />
                </ActionButton>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsg(null);
                    setEditDraft('');
                  }}
                  className="p-2 text-slate-400 hover:text-slate-600"
                  aria-label="Cancel edit"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            )}

            {/* Composer */}
            <form
              onSubmit={handleSendMessage}
              className="px-2.5 py-2.5 sm:p-3.5 pb-safe border-t border-[#111426]/[0.07] dark:border-white/[0.08] space-y-2 bg-white dark:bg-[#0B0C10] w-full min-w-0 shrink-0"
            >
              {replyTo && (
                <div className="flex items-center justify-between text-xs bg-[#F4F5FA] dark:bg-[#111426] px-3 py-2 rounded-xl">
                  <span className="truncate">
                    {lang === 'ar' ? 'رد على:' : 'Replying to:'}{' '}
                    {replyTo.decryptedText || replyTo.plaintext || 'Attachment'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="p-1 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {showFuturePicker && (
                <div className="flex flex-wrap items-center gap-2 text-xs bg-[#E11D48]/10 px-3 py-2 rounded-xl">
                  <CalendarClock className="w-4 h-4 text-[#E11D48]" />
                  <span>{lang === 'ar' ? 'تسليم مستقبلي في:' : 'Deliver Future Message:'}</span>
                  <input
                    type="datetime-local"
                    value={futureDate}
                    onChange={(e) => setFutureDate(e.target.value)}
                    className="bg-white dark:bg-[#111426] rounded-lg px-2 py-1 border border-[#111426]/[0.08] dark:border-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setFutureDate('');
                      setShowFuturePicker(false);
                    }}
                    className="ms-auto text-rose-500 font-semibold"
                  >
                    {lang === 'ar' ? 'مسح' : 'Clear'}
                  </button>
                </div>
              )}

              {attachmentName && (
                <div className="flex items-center justify-between text-xs bg-[#E11D48]/15 px-3 py-2 rounded-xl">
                  <span className="truncate">{attachmentName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentUrl('');
                      setAttachmentName('');
                    }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1 sm:gap-2 w-full min-w-0">
                {activeConv.type !== 'secret' && (
                  <>
                    <label className="w-9 h-10 sm:w-10 sm:h-11 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center cursor-pointer text-slate-500 dark:text-slate-300 shrink-0">
                      <Paperclip className="w-4 h-4" />
                      <input type="file" onChange={handleFileAttach} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowFuturePicker(!showFuturePicker)}
                      title="Future Message"
                      className="w-9 h-10 sm:w-10 sm:h-11 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center text-[#E11D48] shrink-0"
                    >
                      <CalendarClock className="w-4 h-4" />
                    </button>
                    {recording ? (
                      <button
                        type="button"
                        onClick={handleStopVoiceNote}
                        className="px-2.5 h-10 sm:h-11 rounded-xl bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span className="tabular-nums">{recSeconds}s</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartVoiceNote}
                        title="Voice Note"
                        className="w-9 h-10 sm:w-10 sm:h-11 rounded-xl hover:bg-[#111426]/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0"
                      >
                        <Mic className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}

                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    onSendWs({
                      type: 'typing',
                      conversationId: activeConv.id,
                      recipientIds: activeConv.participants
                        .filter((p) => p.id !== currentUser.id)
                        .map((p) => p.id),
                      isTyping: Boolean(e.target.value),
                    });
                  }}
                  placeholder={
                    activeConv.type === 'secret'
                      ? lang === 'ar'
                        ? 'اكتب رسالة مشفرة...'
                        : 'Write end-to-end encrypted message...'
                      : lang === 'ar'
                      ? 'اكتب رسالة...'
                      : 'Write a message...'
                  }
                  className="flex-1 min-w-0 w-full min-h-[42px] sm:min-h-[44px] bg-[#F4F5FA] dark:bg-[#13141A] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3 py-2 text-sm text-[#111426] dark:text-white focus:outline-none focus:border-[#E11D48]"
                />
                <button
                  type="submit"
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white shadow-md shadow-[#E11D48]/30 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center p-6 text-slate-500">
            <MessageSquare className="w-8 h-8 text-[#725CFF]/60" />
            <p className="text-sm font-medium">
              {lang === 'ar' ? 'اختر محادثة أو ابدأ محادثة جديدة' : 'Select or start a conversation'}
            </p>
          </div>
        )}
      </div>

      {/* New Chat Bottom Sheet */}
      <BottomSheetDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        title={lang === 'ar' ? 'محادثة جديدة' : 'Start Conversation'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateConversation} className="p-5 space-y-4">
          <SegmentedTabs
            fullWidth
            value={newChatType}
            onChange={(id) => setNewChatType(id as any)}
            items={[
              { id: 'direct', label: lang === 'ar' ? 'مباشر' : 'Direct' },
              { id: 'secret', label: lang === 'ar' ? 'سري E2EE' : 'Secret E2EE' },
              { id: 'group', label: lang === 'ar' ? 'مجموعة' : 'Group' },
            ]}
          />

          {newChatType === 'group' && (
            <input
              type="text"
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم المجموعة' : 'Group name'}
              className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
            />
          )}

          <div className="max-h-60 overflow-y-auto divide-y divide-[#111426]/[0.06] dark:divide-white/[0.06]">
            {allUsers
              .filter((u) => u.id !== currentUser.id)
              .map((u) => {
                const checked = selectedUserIds.includes(u.id);
                return (
                  <label
                    key={u.id}
                    className="min-h-[54px] py-2.5 flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <MediaAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div>
                        <div className="text-sm font-semibold">{u.displayName}</div>
                        <div className="text-xs text-slate-500">
                          @{u.username}
                          {u.identityFingerprint ? ' · E2EE Ready' : ''}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        if (newChatType !== 'group') {
                          setSelectedUserIds([u.id]);
                        } else {
                          setSelectedUserIds((prev) =>
                            prev.includes(u.id)
                              ? prev.filter((id) => id !== u.id)
                              : [...prev, u.id]
                          );
                        }
                      }}
                      className="w-4 h-4 accent-[#725CFF]"
                    />
                  </label>
                );
              })}
          </div>

          <ActionButton type="submit" className="w-full">
            {lang === 'ar' ? 'بدء المحادثة' : 'Create Chat'}
          </ActionButton>
        </form>
      </BottomSheetDialog>

      {/* Verify Device Fingerprint Bottom Sheet */}
      <BottomSheetDialog
        open={verifyKeyOpen && Boolean(activeConv)}
        onClose={() => setVerifyKeyOpen(false)}
        title={lang === 'ar' ? 'التحقق من بصمة الجهاز' : 'Device Identity Verification'}
        maxWidthClass="sm:max-w-md"
      >
        {activeConv && (
          <div className="p-5 space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {lang === 'ar'
                ? 'قارن بصمات مفاتيح ECDH P-256 للتحقق من سلامة التشفير التام بين الأجهزة.'
                : 'Compare these SHA-256 ECDH P-256 public key fingerprints out-of-band with your contact to guarantee end-to-end encryption integrity.'}
            </p>
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426]">
                <div className="text-slate-400 mb-1">
                  {lang === 'ar' ? 'بصمة جهازك' : 'Your Device Fingerprint'}
                </div>
                <div className="font-mono font-semibold text-[#725CFF] break-all">
                  {deviceFingerprint || 'Generating...'}
                </div>
              </div>
              {activeConv.participants
                .filter((p) => p.id !== currentUser.id)
                .map((p) => (
                  <div key={p.id} className="p-3.5 rounded-xl bg-[#F4F5FA] dark:bg-[#111426]">
                    <div className="text-slate-400 mb-1">{p.displayName}</div>
                    <div className="font-mono font-semibold text-[#29D3C2] break-all">
                      {p.identityFingerprint || 'Peer has not initialized device key yet'}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </BottomSheetDialog>

      {/* Forward Message Bottom Sheet */}
      <BottomSheetDialog
        open={Boolean(forwardMsg)}
        onClose={() => {
          setForwardMsg(null);
          setForwardError('');
        }}
        title={lang === 'ar' ? 'إعادة توجيه الرسالة' : 'Forward Message'}
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 space-y-3">
          {forwardError && <ErrorBanner message={forwardError} />}
          <div className="max-h-72 overflow-y-auto divide-y divide-[#111426]/[0.06] dark:divide-white/[0.08]">
            {conversations
              .filter((c) => !c.isArchived)
              .map((c) => {
                const { name, peer } = getConversationDisplay(c);
                return (
                  <div
                    key={c.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MediaAvatar
                        src={peer?.avatarUrl}
                        name={name}
                        size="sm"
                        isOnline={peer?.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate flex items-center gap-1.5">
                          {c.type === 'secret' && (
                            <Lock className="w-3.5 h-3.5 text-[#29D3C2] shrink-0" />
                          )}
                          <span className="truncate">{name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.type === 'secret' ? 'ECDH E2EE' : c.type}
                        </div>
                      </div>
                    </div>
                    <ActionButton
                      size="sm"
                      variant="secondary"
                      disabled={forwardingId === c.id}
                      onClick={() => handleForwardTo(c)}
                    >
                      <Send className="w-3.5 h-3.5" />
                      {forwardingId === c.id
                        ? lang === 'ar'
                          ? 'إرسال...'
                          : 'Sending...'
                        : lang === 'ar'
                        ? 'إرسال'
                        : 'Send'}
                    </ActionButton>
                  </div>
                );
              })}
          </div>
        </div>
      </BottomSheetDialog>

      {/* New Channel Bottom Sheet */}
      <BottomSheetDialog
        open={newChannelOpen}
        onClose={() => setNewChannelOpen(false)}
        title={lang === 'ar' ? 'إنشاء قناة بث جديدة' : 'Create Broadcast Channel'}
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleCreateChannel} className="p-5 space-y-3.5">
          <input
            type="text"
            required
            value={newChannelName}
            onChange={(e) => setNewChannelName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم القناة' : 'Channel name'}
            className="w-full min-h-[44px] bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <textarea
            rows={3}
            value={newChannelDesc}
            onChange={(e) => setNewChannelDesc(e.target.value)}
            placeholder={lang === 'ar' ? 'وصف القناة' : 'Channel description'}
            className="w-full bg-[#F4F5FA] dark:bg-[#111426] border border-[#111426]/[0.08] dark:border-white/10 rounded-xl p-3.5 text-sm focus:outline-none focus:border-[#725CFF]"
          />
          <ActionButton type="submit" variant="turquoise" className="w-full">
            {lang === 'ar' ? 'إنشاء القناة' : 'Create Channel'}
          </ActionButton>
        </form>
      </BottomSheetDialog>
    </SurfaceCard>
  );
};
