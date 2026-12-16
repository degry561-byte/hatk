import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Phone,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { HatUser, Language } from '../types/hat';
import { MediaAvatar, VerifiedBadge } from './MediaAvatar';

export interface ActiveCallState {
  type: 'voice' | 'video';
  peer: HatUser;
  muted: boolean;
  camOff: boolean;
  speakerOn: boolean;
  minimized: boolean;
  seconds: number;
  connected: boolean;
}

export interface IncomingCallState {
  fromUserId: number;
  fromName: string;
  callType: 'voice' | 'video';
  sdp?: RTCSessionDescriptionInit;
  avatarUrl?: string;
  isVerified?: boolean;
}

interface CallOverlayProps {
  lang: Language;
  activeCall: ActiveCallState | null;
  incomingCall: IncomingCallState | null;
  callStream: MediaStream | null;
  allUsers: HatUser[];
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  callVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onToggleVideo: () => void;
  onToggleMinimize: () => void;
  onSwitchCamera?: () => void;
  onEndCall: () => void;
  onAnswerCall: () => void;
  onDeclineCall: () => void;
}

const WAVE_BASE = [
  0.12, 0.16, 0.22, 0.28, 0.36, 0.45, 0.58, 0.72, 0.88, 0.68, 0.98, 0.82, 0.66, 0.9, 0.72, 0.55,
  0.4, 0.32, 0.24, 0.18, 0.13,
];

export const CallOverlay: React.FC<CallOverlayProps> = ({
  lang,
  activeCall,
  incomingCall,
  callStream,
  allUsers,
  remoteVideoRef,
  callVideoRef,
  remoteAudioRef,
  onToggleMute,
  onToggleSpeaker,
  onToggleVideo,
  onToggleMinimize,
  onSwitchCamera,
  onEndCall,
  onAnswerCall,
  onDeclineCall,
}) => {
  const isAr = lang === 'ar';
  const [waveLevels, setWaveLevels] = useState<number[]>(WAVE_BASE);
  const [moreOpen, setMoreOpen] = useState(false);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [invitedNotice, setInvitedNotice] = useState('');
  const animFrameRef = useRef<number | null>(null);

  // Sync audio volume when speaker toggle changes
  useEffect(() => {
    if (remoteAudioRef.current && activeCall) {
      remoteAudioRef.current.volume = activeCall.speakerOn ? 1 : 0.35;
    }
    if (remoteVideoRef.current && activeCall) {
      remoteVideoRef.current.volume = activeCall.speakerOn ? 1 : 0.35;
    }
  }, [activeCall?.speakerOn, activeCall?.connected]);

  // Live audio waveform analyser (real microphone energy + gentle rhythmic fallback)
  useEffect(() => {
    if (!activeCall || activeCall.minimized) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let dataArray: Uint8Array<ArrayBuffer> | null = null;
    let cancelled = false;

    try {
      if (callStream && callStream.getAudioTracks().length > 0 && !activeCall.muted) {
        const AudioContextCtor =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioContextCtor) {
          audioCtx = new AudioContextCtor();
          const source = audioCtx.createMediaStreamSource(callStream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const buf = new ArrayBuffer(analyser.frequencyBinCount);
          dataArray = new Uint8Array(buf);
        }
      }
    } catch {
      analyser = null;
    }

    let tick = 0;
    const step = () => {
      if (cancelled) return;
      tick += 0.14;

      if (analyser && dataArray && !activeCall.muted) {
        analyser.getByteFrequencyData(dataArray);
        const next = WAVE_BASE.map((base, idx) => {
          const sample = dataArray ? dataArray[idx % dataArray.length] / 255 : 0;
          const boosted = Math.max(0.12, Math.min(1, base * 0.45 + sample * 0.95));
          return boosted;
        });
        setWaveLevels(next);
      } else {
        const next = WAVE_BASE.map((base, idx) => {
          if (activeCall.muted) return Math.max(0.1, base * 0.35);
          const pulse = 0.72 + Math.sin(tick + idx * 0.45) * 0.28;
          return Math.max(0.12, Math.min(1, base * pulse));
        });
        setWaveLevels(next);
      }

      animFrameRef.current = requestAnimationFrame(step);
    };

    animFrameRef.current = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
    };
  }, [Boolean(activeCall), activeCall?.muted, activeCall?.minimized, callStream]);

  const formattedTimer = useMemo(() => {
    if (!activeCall) return '00:00';
    const mins = String(Math.floor(activeCall.seconds / 60)).padStart(2, '0');
    const secs = String(activeCall.seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }, [activeCall?.seconds]);

  // Incoming Call Overlay (Obsidian & Crimson luxury theme)
  if (incomingCall && !activeCall) {
    return (
      <div className="fixed inset-0 z-[75] bg-[#050507] text-white flex flex-col items-center justify-between py-14 px-6 overflow-hidden">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-56 opacity-70"
          style={{
            background:
              'radial-gradient(ellipse at 50% 100%, rgba(225,29,72,0.55) 0%, rgba(159,18,57,0.18) 45%, transparent 75%)',
          }}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 400 800"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
          preserveAspectRatio="none"
        >
          <path d="M-40,260 Q180,180 440,320" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
          <path d="M-40,680 Q220,610 440,730" fill="none" stroke="rgba(225,29,72,0.55)" strokeWidth="2" />
        </svg>

        <div className="relative z-10 text-xs font-semibold tracking-wide text-slate-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#E11D48]" />
          <span>{isAr ? 'مكالمة HATK مشفرة' : 'Encrypted HATK Call'}</span>
        </div>

        <div className="relative z-10 flex flex-col items-center text-center gap-5">
          <div className="relative flex items-center justify-center">
            <div className="absolute -inset-3 rounded-full bg-gradient-to-tr from-[#E11D48] via-[#FF2A4D] to-transparent opacity-80 blur-md animate-pulse" />
            <div className="relative p-1 rounded-full bg-gradient-to-tr from-[#EF4444] via-[#E11D48] to-white/25 shadow-[0_0_32px_rgba(225,29,72,0.55)]">
              <div className="w-36 h-36 rounded-full overflow-hidden bg-[#0E1015] flex items-center justify-center">
                {incomingCall.avatarUrl ? (
                  <img
                    src={incomingCall.avatarUrl}
                    alt={incomingCall.fromName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <PhoneIncoming className="w-12 h-12 text-[#E11D48]" />
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-3xl text-white flex items-center justify-center gap-2">
              <span>{incomingCall.fromName}</span>
              <VerifiedBadge verified={incomingCall.isVerified} />
            </h2>
            <p className="text-sm text-slate-300">
              {incomingCall.callType === 'video'
                ? isAr
                  ? 'مكالمة فيديو واردة...'
                  : 'Incoming video call...'
                : isAr
                ? 'مكالمة صوتية واردة...'
                : 'Incoming voice call...'}
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-center gap-10">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onDeclineCall}
              className="w-16 h-16 rounded-full bg-gradient-to-br from-[#EF4444] to-[#991B1B] shadow-[0_8px_28px_rgba(225,29,72,0.55)] flex items-center justify-center active:scale-95 transition-transform"
              aria-label={isAr ? 'رفض' : 'Decline'}
            >
              <PhoneOff className="w-7 h-7 text-white" />
            </button>
            <span className="text-xs font-medium text-slate-300">{isAr ? 'رفض' : 'Decline'}</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onAnswerCall}
              className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-[0_8px_28px_rgba(16,185,129,0.45)] flex items-center justify-center active:scale-95 transition-transform"
              aria-label={isAr ? 'رد' : 'Accept'}
            >
              <Phone className="w-7 h-7 text-white" />
            </button>
            <span className="text-xs font-medium text-slate-300">{isAr ? 'رد' : 'Accept'}</span>
          </div>
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  // Compact Minimized Floating Call Bar
  if (activeCall.minimized) {
    return (
      <div className="fixed top-16 end-3 z-[75] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[#0B0C10]/95 backdrop-blur-xl border border-[#E11D48]/50 text-white shadow-2xl shadow-black/60">
        <MediaAvatar
          src={activeCall.peer.avatarUrl}
          name={activeCall.peer.displayName}
          size="sm"
          crimsonRing
        />
        <div className="min-w-0">
          <div className="text-xs font-bold truncate max-w-[120px]">{activeCall.peer.displayName}</div>
          <div className="text-[11px] font-mono tabular-nums text-[#E11D48] flex items-center gap-1">
            {!activeCall.connected ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48] animate-ping" />
                <span>{isAr ? 'يرن...' : 'Ringing...'}</span>
              </>
            ) : (
              formattedTimer
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleMute}
          className={`w-9 h-9 rounded-full flex items-center justify-center ${
            activeCall.muted ? 'bg-[#E11D48] text-white' : 'bg-white/10 text-white'
          }`}
          aria-label="Mute"
        >
          {activeCall.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onToggleMinimize}
          className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center"
          aria-label="Expand call"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onEndCall}
          className="w-9 h-9 rounded-full bg-[#DC2626] flex items-center justify-center"
          aria-label="End call"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[75] bg-[#050507] text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Hidden audio output element for voice calls */}
      <audio ref={remoteAudioRef} autoPlay className="hidden" />

      {/* Video Call Remote Background Feed */}
      {activeCall.type === 'video' && (
        <div className="absolute inset-0 bg-black">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/25 to-black/85 pointer-events-none" />
        </div>
      )}

      {/* Obsidian Curved Wave Backdrop + Bottom Crimson Glow */}
      {activeCall.type === 'voice' && (
        <>
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 80% 18%, rgba(255,255,255,0.03) 0%, transparent 45%), radial-gradient(ellipse at 50% 102%, rgba(225,29,72,0.58) 0%, rgba(159,18,57,0.18) 42%, transparent 72%)',
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 400 840"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-50"
            preserveAspectRatio="none"
          >
            <path
              d="M-60,320 Q160,180 460,260"
              fill="none"
              stroke="rgba(255,255,255,0.05)"
              strokeWidth="48"
            />
            <path
              d="M-40,760 Q200,640 440,770"
              fill="none"
              stroke="rgba(225,29,72,0.45)"
              strokeWidth="3"
            />
          </svg>
        </>
      )}

      {/* Top Controls: Minimize (start) & Add Participant (end) */}
      <div className="relative z-10 px-5 pt-safe pt-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onToggleMinimize}
          aria-label={isAr ? 'تصغير واجهة الاتصال' : 'Minimize call'}
          className="w-11 h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] flex items-center justify-center transition-colors"
        >
          <Minimize2 className="w-5 h-5 text-white/90" />
        </button>

        {activeCall.type === 'video' && (
          <video
            ref={callVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-24 h-32 rounded-2xl object-cover border border-white/25 bg-[#0E1015] shadow-xl ${
              activeCall.camOff ? 'opacity-25' : ''
            }`}
          />
        )}

        <button
          type="button"
          onClick={() => setParticipantsOpen(true)}
          aria-label={isAr ? 'إضافة مشارك' : 'Add participant'}
          className="w-11 h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] flex items-center justify-center transition-colors"
        >
          <UserPlus className="w-5 h-5 text-white/90" />
        </button>
      </div>

      {/* Center Portrait, Name, Status, Timer & Live Equalizer */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center gap-6">
        {activeCall.type === 'voice' && (
          <div className="relative flex items-center justify-center">
            <div className="absolute -inset-2.5 rounded-full bg-gradient-to-tr from-[#E11D48] via-[#FF2A4D] to-transparent opacity-70 blur-md" />
            <div className="relative p-[3px] rounded-full bg-gradient-to-tr from-[#EF4444] via-[#E11D48] to-white/20 shadow-[0_0_30px_rgba(225,29,72,0.55)]">
              <div className="w-36 h-36 sm:w-40 sm:h-40 rounded-full overflow-hidden bg-[#0E1015] border-2 border-[#050507] flex items-center justify-center">
                {activeCall.peer.avatarUrl ? (
                  <img
                    src={activeCall.peer.avatarUrl}
                    alt={activeCall.peer.displayName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-4xl font-display font-bold text-white">
                    {activeCall.peer.displayName.slice(0, 2).toUpperCase()}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <h2 className="font-display font-bold text-3xl sm:text-4xl text-white flex items-center justify-center gap-2">
            <span>{activeCall.peer.displayName}</span>
            <VerifiedBadge verified={activeCall.peer.isVerified} />
          </h2>
          <p className="text-sm text-slate-300 font-medium flex items-center justify-center gap-2">
            {!activeCall.connected && (
              <span className="w-2 h-2 rounded-full bg-[#E11D48] animate-ping" />
            )}
            <span>
              {activeCall.connected
                ? activeCall.type === 'video'
                  ? isAr
                    ? 'مكالمة فيديو جارية...'
                    : 'Video call in progress...'
                  : isAr
                  ? 'مكالمة صوتية جارية...'
                  : 'Voice call in progress...'
                : isAr
                ? 'يرن الآن... في انتظار الرد'
                : 'Ringing... waiting for answer'}
            </span>
          </p>
          <div
            className={`text-xl font-mono tabular-nums tracking-wider pt-1 ${
              activeCall.connected ? 'text-white/95' : 'text-slate-400 animate-pulse'
            }`}
          >
            {activeCall.connected ? formattedTimer : '00:00'}
          </div>
        </div>

        {/* Center Crimson & Silver Live Waveform */}
        <div
          aria-hidden="true"
          className="h-16 w-full max-w-[300px] flex items-center justify-center gap-1.5"
        >
          {waveLevels.map((lvl, idx) => {
            const isCenterCrimson = idx >= 7 && idx <= 13;
            const heightPx = Math.max(4, Math.round(lvl * 56));
            return (
              <span
                key={idx}
                style={{ height: `${heightPx}px` }}
                className={`w-[3px] rounded-full transition-[height] duration-75 ${
                  isCenterCrimson
                    ? 'bg-gradient-to-b from-[#FF3B5C] via-[#E11D48] to-[#9F1239]'
                    : 'bg-white/85'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Bottom Action Controls */}
      <div className="relative z-10 px-6 pb-safe pb-8 space-y-7 max-w-md w-full mx-auto">
        <div className="grid grid-cols-4 gap-3 text-center">
          {/* Speaker */}
          <button
            type="button"
            onClick={onToggleSpeaker}
            className="flex flex-col items-center gap-2 group"
          >
            <div
              className={`w-14 h-14 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                activeCall.speakerOn
                  ? 'bg-white text-[#050507] border-white'
                  : 'bg-white/[0.08] border-white/[0.14] text-white group-hover:bg-white/[0.14]'
              }`}
            >
              {activeCall.speakerOn ? (
                <Volume2 className="w-6 h-6" />
              ) : (
                <VolumeX className="w-6 h-6" />
              )}
            </div>
            <span className="text-[11px] sm:text-xs font-medium text-slate-200 whitespace-nowrap">
              {isAr ? 'مكبر الصوت' : 'Speaker'}
            </span>
          </button>

          {/* Video */}
          <button
            type="button"
            onClick={onToggleVideo}
            className="flex flex-col items-center gap-2 group"
          >
            <div
              className={`w-14 h-14 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                activeCall.type === 'video' && !activeCall.camOff
                  ? 'bg-white text-[#050507] border-white'
                  : 'bg-white/[0.08] border-white/[0.14] text-white group-hover:bg-white/[0.14]'
              }`}
            >
              {activeCall.type === 'video' && activeCall.camOff ? (
                <VideoOff className="w-6 h-6" />
              ) : (
                <Video className="w-6 h-6" />
              )}
            </div>
            <span className="text-[11px] sm:text-xs font-medium text-slate-200 whitespace-nowrap">
              {isAr ? 'فيديو' : 'Video'}
            </span>
          </button>

          {/* Mute */}
          <button
            type="button"
            onClick={onToggleMute}
            className="flex flex-col items-center gap-2 group"
          >
            <div
              className={`w-14 h-14 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                activeCall.muted
                  ? 'bg-[#E11D48] border-[#E11D48] text-white shadow-lg shadow-[#E11D48]/35'
                  : 'bg-white/[0.08] border-white/[0.14] text-white group-hover:bg-white/[0.14]'
              }`}
            >
              {activeCall.muted ? (
                <MicOff className="w-6 h-6" />
              ) : (
                <Mic className="w-6 h-6" />
              )}
            </div>
            <span className="text-[11px] sm:text-xs font-medium text-slate-200 whitespace-nowrap">
              {isAr ? 'كتم الصوت' : 'Mute'}
            </span>
          </button>

          {/* More */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="w-14 h-14 rounded-full bg-white/[0.08] border border-white/[0.14] text-white group-hover:bg-white/[0.14] flex items-center justify-center transition-all active:scale-95">
              <MoreHorizontal className="w-6 h-6" />
            </div>
            <span className="text-[11px] sm:text-xs font-medium text-slate-200 whitespace-nowrap">
              {isAr ? 'المزيد' : 'More'}
            </span>
          </button>
        </div>

        {/* End Call CTA */}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onEndCall}
            aria-label={isAr ? 'إنهاء المكالمة' : 'End Call'}
            className="w-[68px] h-[68px] rounded-full bg-gradient-to-br from-[#EF4444] via-[#DC2626] to-[#991B1B] shadow-[0_8px_30px_rgba(225,29,72,0.55)] flex items-center justify-center active:scale-95 transition-transform"
          >
            <PhoneOff className="w-7 h-7 text-white" />
          </button>
          <span className="text-xs font-semibold text-slate-200">
            {isAr ? 'إنهاء المكالمة' : 'End Call'}
          </span>
        </div>
      </div>

      {/* More Options Sheet */}
      {moreOpen && (
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#111216] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm">
                {isAr ? 'خيارات المكالمة' : 'Call Options'}
              </h3>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-between">
                <span className="text-slate-400">{isAr ? 'حالة التشفير' : 'Encryption'}</span>
                <span className="font-semibold text-emerald-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  DTLS-SRTP WebRTC
                </span>
              </div>
              {onSwitchCamera && activeCall.type === 'video' && (
                <button
                  type="button"
                  onClick={() => {
                    onSwitchCamera();
                    setMoreOpen(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-between font-semibold"
                >
                  <span>{isAr ? 'تبديل الكاميرا (أمامية/خلفية)' : 'Switch Front / Back Camera'}</span>
                  <RefreshCw className="w-4 h-4 text-[#E11D48]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onToggleMinimize();
                }}
                className="w-full p-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-between font-semibold"
              >
                <span>{isAr ? 'تصغير والعودة للدردشة' : 'Minimize to Chat'}</span>
                <Minimize2 className="w-4 h-4 text-slate-300" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Participant Sheet */}
      {participantsOpen && (
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#111216] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm">
                {isAr ? 'إضافة مشارك للمكالمة' : 'Add Participant'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setParticipantsOpen(false);
                  setInvitedNotice('');
                }}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {invitedNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-medium">
                {invitedNotice}
              </div>
            )}
            <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
              {allUsers
                .filter((u) => u.id !== activeCall.peer.id)
                .slice(0, 12)
                .map((u) => (
                  <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MediaAvatar src={u.avatarUrl} name={u.displayName} size="sm" isOnline={u.isOnline} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{u.displayName}</div>
                        <div className="text-[11px] text-slate-400 truncate">@{u.username}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setInvitedNotice(
                          isAr
                            ? `تم إرسال دعوة انضمام إلى ${u.displayName}`
                            : `Call invitation sent to ${u.displayName}`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-[#E11D48]/15 text-[#E11D48] text-xs font-semibold shrink-0"
                    >
                      {isAr ? 'دعوة' : 'Invite'}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
