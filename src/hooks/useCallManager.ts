import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  playCallConnectedChime,
  playCallEndedTone,
  startIncomingRingtone,
  startOutgoingRingback,
} from '../lib/callSounds';
import { ActiveCallState, IncomingCallState } from '../components/CallOverlay';
import { HatUser, Language } from '../types/hat';

interface UseCallManagerOptions {
  currentUser: HatUser | null;
  lang: Language;
  wsLastEvent: any;
  onSendWs: (payload: Record<string, unknown>) => void;
  onNotice?: (message: string) => void;
}

export function useCallManager({
  currentUser,
  lang,
  wsLastEvent,
  onSendWs,
  onNotice,
}: UseCallManagerOptions) {
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallState | null>(null);
  const [callStream, setCallStream] = useState<MediaStream | null>(null);
  const [allUsers, setAllUsers] = useState<HatUser[]>([]);
  const [camFacing, setCamFacing] = useState<'user' | 'environment'>('user');

  const callVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const prevConnectedRef = useRef(false);

  // Load user directory so caller avatars and verified badges resolve on any tab
  useEffect(() => {
    if (!currentUser) {
      setAllUsers([]);
      return;
    }
    apiFetch<{ users?: HatUser[] }>('/api/users')
      .then((res) => setAllUsers(res?.users || []))
      .catch(() => {});
  }, [currentUser?.id]);

  const cleanupCallMedia = () => {
    pcRef.current?.close();
    pcRef.current = null;
    pendingCandidatesRef.current = [];
    callStreamRef.current?.getTracks().forEach((t) => t.stop());
    callStreamRef.current = null;
    setCallStream(null);
  };

  useEffect(() => {
    return () => {
      cleanupCallMedia();
    };
  }, []);

  // Audio ringtone for incoming call
  useEffect(() => {
    if (!incomingCall || activeCall) return;
    const stopRing = startIncomingRingtone();
    return () => {
      stopRing();
    };
  }, [Boolean(incomingCall), Boolean(activeCall)]);

  // Audio ringback for outgoing call while waiting for answer (connected === false)
  useEffect(() => {
    if (!activeCall || activeCall.connected) return;
    const stopRingback = startOutgoingRingback();
    return () => {
      stopRingback();
    };
  }, [Boolean(activeCall), activeCall?.connected]);

  // Soft chime on transition from ringing -> connected (answered)
  useEffect(() => {
    const isNowConnected = Boolean(activeCall?.connected);
    if (isNowConnected && !prevConnectedRef.current) {
      playCallConnectedChime();
    }
    prevConnectedRef.current = isNowConnected;
  }, [activeCall?.connected]);

  // Call duration timer: ONLY runs once the call is answered (connected === true)
  useEffect(() => {
    if (!activeCall || !activeCall.connected) return;
    const timer = window.setInterval(() => {
      setActiveCall((prev) =>
        prev && prev.connected ? { ...prev, seconds: prev.seconds + 1 } : prev
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [Boolean(activeCall), activeCall?.connected]);

  // Handle global call signaling events on ANY screen
  useEffect(() => {
    if (!wsLastEvent || wsLastEvent.type !== 'call:signal') return;
    const sig = wsLastEvent.signal || {};

    if (sig.status === 'ringing') {
      const callerUser = allUsers.find((u) => u.id === wsLastEvent.fromUserId);
      setIncomingCall({
        fromUserId: wsLastEvent.fromUserId,
        fromName: wsLastEvent.fromName || callerUser?.displayName || 'HATK User',
        callType: wsLastEvent.callType === 'video' ? 'video' : 'voice',
        sdp: sig.sdp,
        avatarUrl: callerUser?.avatarUrl,
        isVerified: callerUser?.isVerified,
      });
    } else if (sig.status === 'accepted') {
      const markAnswered = () => {
        setActiveCall((prev) =>
          prev
            ? {
                ...prev,
                connected: true,
                seconds: prev.connected ? prev.seconds : 0,
              }
            : prev
        );
      };

      if (sig.sdp && pcRef.current) {
        pcRef.current
          .setRemoteDescription(new RTCSessionDescription(sig.sdp))
          .then(async () => {
            for (const c of pendingCandidatesRef.current) {
              await pcRef.current?.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
            pendingCandidatesRef.current = [];
            markAnswered();
          })
          .catch(() => {
            markAnswered();
          });
      } else {
        markAnswered();
      }
    } else if (sig.candidate) {
      if (pcRef.current && pcRef.current.remoteDescription) {
        pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
      } else {
        pendingCandidatesRef.current.push(sig.candidate);
      }
    } else if (sig.status === 'declined' || sig.status === 'ended') {
      cleanupCallMedia();
      setActiveCall(null);
      setIncomingCall(null);
      playCallEndedTone();
      if (sig.status === 'declined') {
        onNotice?.(lang === 'ar' ? 'تم رفض المكالمة.' : 'Call was declined.');
      }
    }
  }, [wsLastEvent]);

  const createPeerConnection = (targetUserId: number, callType: 'voice' | 'video') => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        onSendWs({
          type: 'call:signal',
          targetUserId,
          callType,
          signal: { candidate: event.candidate.toJSON() },
        });
      }
    };
    pc.ontrack = (event) => {
      const remoteStream = event.streams[0];
      if (!remoteStream) return;
      if (callType === 'video' && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      } else if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              connected: true,
              seconds: prev.connected ? prev.seconds : 0,
            }
          : prev
      );
    };
    pcRef.current = pc;
    return pc;
  };

  const startCall = async (peer: HatUser, type: 'voice' | 'video') => {
    if (!currentUser || !peer) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'video',
      });
      callStreamRef.current = stream;
      setCallStream(stream);
      const pc = createPeerConnection(peer.id, type);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      setActiveCall({
        type,
        peer,
        muted: false,
        camOff: false,
        speakerOn: true,
        minimized: false,
        seconds: 0,
        connected: false,
      });
      onSendWs({
        type: 'call:signal',
        targetUserId: peer.id,
        callType: type,
        signal: { status: 'ringing', sdp: offer },
      });
      setTimeout(() => {
        if (callVideoRef.current && stream) {
          callVideoRef.current.srcObject = stream;
        }
      }, 100);
    } catch {
      cleanupCallMedia();
      onNotice?.(
        lang === 'ar'
          ? 'يرجى السماح بالوصول إلى الميكروفون والكاميرا لإجراء المكالمة.'
          : 'Microphone and camera access is required for calls.'
      );
    }
  };

  const answerCall = async () => {
    if (!incomingCall) return;
    const caller =
      allUsers.find((u) => u.id === incomingCall.fromUserId) ||
      ({
        id: incomingCall.fromUserId,
        displayName: incomingCall.fromName,
        username: 'user',
        avatarUrl: incomingCall.avatarUrl || '',
        bio: '',
        websiteUrl: '',
        coverUrl: '',
        voiceIntroData: '',
        voiceIntroDuration: 0,
        isPrivate: false,
        isVerified: Boolean(incomingCall.isVerified),
        role: 'user',
        lastSeenAt: '',
        createdAt: '',
      } as HatUser);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: incomingCall.callType === 'video',
      });
      callStreamRef.current = stream;
      setCallStream(stream);
      const pc = createPeerConnection(incomingCall.fromUserId, incomingCall.callType);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      if (incomingCall.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(incomingCall.sdp));
        for (const c of pendingCandidatesRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingCandidatesRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        onSendWs({
          type: 'call:signal',
          targetUserId: incomingCall.fromUserId,
          callType: incomingCall.callType,
          signal: { status: 'accepted', sdp: answer },
        });
      } else {
        onSendWs({
          type: 'call:signal',
          targetUserId: incomingCall.fromUserId,
          callType: incomingCall.callType,
          signal: { status: 'accepted' },
        });
      }

      setActiveCall({
        type: incomingCall.callType,
        peer: caller,
        muted: false,
        camOff: false,
        speakerOn: true,
        minimized: false,
        seconds: 0,
        connected: true,
      });
      setIncomingCall(null);
      setTimeout(() => {
        if (callVideoRef.current && stream) {
          callVideoRef.current.srcObject = stream;
        }
      }, 100);
    } catch {
      cleanupCallMedia();
      setIncomingCall(null);
      onNotice?.(
        lang === 'ar'
          ? 'تعذر قبول المكالمة: تحقق من أذونات الكاميرا والميكروفون.'
          : 'Failed to accept call: check camera/microphone permissions.'
      );
    }
  };

  const declineCall = () => {
    if (!incomingCall) return;
    onSendWs({
      type: 'call:signal',
      targetUserId: incomingCall.fromUserId,
      callType: incomingCall.callType,
      signal: { status: 'declined' },
    });
    setIncomingCall(null);
    playCallEndedTone();
  };

  const endCall = () => {
    if (activeCall) {
      onSendWs({
        type: 'call:signal',
        targetUserId: activeCall.peer.id,
        callType: activeCall.type,
        signal: { status: 'ended' },
      });
    }
    cleanupCallMedia();
    setActiveCall(null);
    playCallEndedTone();
  };

  const toggleMute = () => {
    if (!activeCall) return;
    const nextMuted = !activeCall.muted;
    callStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setActiveCall((prev) => (prev ? { ...prev, muted: nextMuted } : null));
  };

  const toggleSpeaker = () => {
    setActiveCall((prev) => (prev ? { ...prev, speakerOn: !prev.speakerOn } : null));
  };

  const toggleMinimize = () => {
    setActiveCall((prev) => (prev ? { ...prev, minimized: !prev.minimized } : null));
  };

  const toggleVideo = async () => {
    if (!activeCall) return;
    const existingVideoTracks = callStreamRef.current?.getVideoTracks() || [];
    if (existingVideoTracks.length > 0) {
      const nextOff = !activeCall.camOff;
      existingVideoTracks.forEach((t) => {
        t.enabled = !nextOff;
      });
      setActiveCall((prev) =>
        prev ? { ...prev, type: 'video', camOff: nextOff } : null
      );
      return;
    }
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: camFacing },
      });
      const videoTrack = camStream.getVideoTracks()[0];
      if (videoTrack) {
        if (callStreamRef.current) {
          callStreamRef.current.addTrack(videoTrack);
        } else {
          callStreamRef.current = camStream;
          setCallStream(camStream);
        }
        if (pcRef.current && callStreamRef.current) {
          pcRef.current.addTrack(videoTrack, callStreamRef.current);
        }
        setActiveCall((prev) => (prev ? { ...prev, type: 'video', camOff: false } : null));
        setTimeout(() => {
          if (callVideoRef.current && callStreamRef.current) {
            callVideoRef.current.srcObject = callStreamRef.current;
          }
        }, 80);
      }
    } catch {
      onNotice?.(
        lang === 'ar'
          ? 'تعذر تشغيل الكاميرا أثناء المكالمة.'
          : 'Unable to activate camera during the call.'
      );
    }
  };

  const switchCamera = async () => {
    if (!activeCall || activeCall.type !== 'video') return;
    const nextFacing = camFacing === 'user' ? 'environment' : 'user';
    setCamFacing(nextFacing);
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTracks = callStreamRef.current?.getVideoTracks() || [];
      oldTracks.forEach((t) => {
        t.stop();
        callStreamRef.current?.removeTrack(t);
      });
      callStreamRef.current?.addTrack(newTrack);
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      if (callVideoRef.current && callStreamRef.current) {
        callVideoRef.current.srcObject = callStreamRef.current;
      }
    } catch {
      // keep existing track
    }
  };

  return {
    activeCall,
    incomingCall,
    callStream,
    allUsers,
    remoteVideoRef,
    callVideoRef,
    remoteAudioRef,
    startCall,
    answerCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    toggleMinimize,
    toggleVideo,
    switchCamera,
  };
}
