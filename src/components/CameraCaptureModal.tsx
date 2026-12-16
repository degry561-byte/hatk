import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FlipHorizontal2,
  ImagePlus,
  RotateCcw,
  Square,
  Video,
  X,
} from 'lucide-react';
import { compressImageFile, readFileAsDataUrl } from '../lib/mediaUtils';
import { Language } from '../types/hat';

interface CameraCaptureModalProps {
  open: boolean;
  lang: Language;
  initialMode?: 'photo' | 'video';
  maxVideoSeconds?: number;
  onClose: () => void;
  onCaptured: (result: { dataUrl: string; kind: 'photo' | 'video'; durationSec?: number }) => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  lang,
  initialMode = 'photo',
  maxVideoSeconds = 120,
  onClose,
  onCaptured,
}) => {
  const isAr = lang === 'ar';
  const [mode, setMode] = useState<'photo' | 'video'>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [preview, setPreview] = useState<{
    dataUrl: string;
    kind: 'photo' | 'video';
    durationSec?: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const recSecondsRef = useRef(0);

  const stopStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {}
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecording(false);
  };

  const startCamera = async (nextFacing: 'environment' | 'user', nextMode: 'photo' | 'video') => {
    stopStream();
    setError('');
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('NO_CAMERA_API');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 1920 } },
        audio: nextMode === 'video',
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setError(
        isAr
          ? 'تعذر فتح الكاميرا مباشرة. تأكد من منح الإذن أو استخدم زر الكاميرا السريع بالأسفل.'
          : 'Could not open live camera. Allow permission or use the native camera button below.'
      );
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setPreview(null);
      setRecSeconds(0);
      recSecondsRef.current = 0;
      startCamera(facingMode, initialMode);
    } else {
      stopStream();
      setPreview(null);
      setError('');
    }
    return () => {
      stopStream();
    };
  }, [open]);

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (!preview && !recording) {
      startCamera(next, mode);
    }
  };

  const handleModeChange = (nextMode: 'photo' | 'video') => {
    if (recording || nextMode === mode) return;
    setMode(nextMode);
    setPreview(null);
    startCamera(facingMode, nextMode);
  };

  const handleCapturePhoto = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopStream();
    setPreview({ dataUrl, kind: 'photo' });
  };

  const handleToggleRecord = () => {
    if (recording) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      return;
    }

    const stream = streamRef.current;
    if (!stream) return;
    chunksRef.current = [];
    setRecSeconds(0);
    recSecondsRef.current = 0;

    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || 'video/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (dataUrl) {
            stopStream();
            setPreview({
              dataUrl,
              kind: 'video',
              durationSec: Math.max(1, recSecondsRef.current),
            });
          }
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        recSecondsRef.current += 1;
        setRecSeconds(recSecondsRef.current);
        if (recSecondsRef.current >= maxVideoSeconds) {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
          if (timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setRecording(false);
        }
      }, 1000);
    } catch {
      setError(
        isAr
          ? 'تعذر بدء تسجيل الفيديو على هذا المتصفح.'
          : 'Unable to start video recording on this browser.'
      );
    }
  };

  const handleNativeCaptureFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type.startsWith('video/')) {
      const dataUrl = await readFileAsDataUrl(file);
      stopStream();
      setPreview({ dataUrl, kind: 'video' });
    } else {
      const dataUrl = await compressImageFile(file, 1600, 0.86);
      stopStream();
      setPreview({ dataUrl, kind: 'photo' });
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-[#050507] text-white flex flex-col justify-between overflow-hidden">
      {/* Top Bar */}
      <div className="relative z-10 px-4 pt-safe py-3 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent">
        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          className="w-11 h-11 rounded-full bg-white/10 border border-white/15 flex items-center justify-center hover:bg-white/20 transition-colors"
          aria-label={isAr ? 'إغلاق الكاميرا' : 'Close camera'}
        >
          <X className="w-5 h-5" />
        </button>

        {recording ? (
          <div className="px-3.5 py-1.5 rounded-full bg-[#E11D48] text-white text-xs font-mono font-bold tabular-nums flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <span>
              {String(Math.floor(recSeconds / 60)).padStart(2, '0')}:
              {String(recSeconds % 60).padStart(2, '0')}
            </span>
          </div>
        ) : (
          <span className="text-sm font-display font-bold tracking-wide text-white/90">
            {isAr ? 'كاميرا HATK' : 'HATK Camera'}
          </span>
        )}

        <button
          type="button"
          onClick={handleFlipCamera}
          disabled={recording || Boolean(preview)}
          className="w-11 h-11 rounded-full bg-white/10 border border-white/15 flex items-center justify-center hover:bg-white/20 disabled:opacity-40 transition-colors"
          aria-label={isAr ? 'تبديل الكاميرا' : 'Flip camera'}
        >
          <FlipHorizontal2 className="w-5 h-5" />
        </button>
      </div>

      {/* Viewfinder / Captured Preview */}
      <div className="relative flex-1 flex items-center justify-center bg-black overflow-hidden">
        {preview ? (
          preview.kind === 'video' ? (
            <video
              src={preview.dataUrl}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <img
              src={preview.dataUrl}
              alt="Captured preview"
              className="w-full h-full object-contain bg-black"
            />
          )
        ) : error ? (
          <div className="max-w-xs text-center space-y-4 px-5">
            <div className="w-16 h-16 mx-auto rounded-full bg-[#E11D48]/15 border border-[#E11D48]/30 flex items-center justify-center text-[#E11D48]">
              <Camera className="w-7 h-7" />
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">{error}</p>
            <label className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-[#EF4444] to-[#9F1239] text-white text-xs font-bold cursor-pointer shadow-lg shadow-[#E11D48]/30">
              <Camera className="w-4 h-4" />
              <span>{isAr ? 'فتح كاميرا الهاتف' : 'Open Device Camera'}</span>
              <input
                type="file"
                accept={mode === 'video' ? 'video/*' : 'image/*'}
                capture="environment"
                onChange={handleNativeCaptureFallback}
                className="sr-only"
              />
            </label>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
          />
        )}
        {starting && !preview && !error && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-xs text-slate-300">
            {isAr ? 'جارٍ تشغيل الكاميرا...' : 'Starting camera...'}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="relative z-10 px-5 pb-safe py-5 bg-gradient-to-t from-black via-black/90 to-transparent space-y-4">
        {preview ? (
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                startCamera(facingMode, mode);
              }}
              className="min-h-[48px] px-5 rounded-full bg-white/10 border border-white/15 text-sm font-semibold flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              {isAr ? 'إعادة التقاط' : 'Retake'}
            </button>
            <button
              type="button"
              onClick={() => {
                onCaptured(preview);
                onClose();
              }}
              className="min-h-[48px] px-6 rounded-full bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-sm font-bold flex items-center gap-2 shadow-lg shadow-[#E11D48]/35"
            >
              <Check className="w-4 h-4" />
              {isAr ? 'استخدام في النشر' : 'Use in Post'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handleModeChange('photo')}
                disabled={recording}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  mode === 'photo'
                    ? 'bg-[#E11D48] text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {isAr ? 'صورة' : 'Photo'}
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('video')}
                disabled={recording}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  mode === 'video'
                    ? 'bg-[#E11D48] text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {isAr ? 'فيديو' : 'Video'}
              </button>
            </div>

            <div className="flex items-center justify-around">
              <label
                className="w-12 h-12 rounded-full bg-white/10 border border-white/15 flex items-center justify-center cursor-pointer hover:bg-white/20"
                title={isAr ? 'كاميرا النظام / معرض' : 'System Camera'}
              >
                <ImagePlus className="w-5 h-5" />
                <input
                  type="file"
                  accept="image/*,video/*"
                  capture="environment"
                  onChange={handleNativeCaptureFallback}
                  className="sr-only"
                />
              </label>

              {mode === 'photo' ? (
                <button
                  type="button"
                  disabled={Boolean(error) || starting}
                  onClick={handleCapturePhoto}
                  className="w-[74px] h-[74px] rounded-full border-4 border-white p-1 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
                  aria-label={isAr ? 'التقاط صورة' : 'Capture Photo'}
                >
                  <span className="w-full h-full rounded-full bg-gradient-to-br from-[#EF4444] to-[#E11D48] flex items-center justify-center">
                    <Camera className="w-6 h-6 text-white" />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(error) || starting}
                  onClick={handleToggleRecord}
                  className="w-[74px] h-[74px] rounded-full border-4 border-white p-1 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
                  aria-label={recording ? 'Stop Recording' : 'Start Recording'}
                >
                  <span
                    className={`w-full h-full flex items-center justify-center transition-all ${
                      recording
                        ? 'rounded-2xl bg-[#E11D48] scale-75'
                        : 'rounded-full bg-gradient-to-br from-[#EF4444] to-[#E11D48]'
                    }`}
                  >
                    {recording ? (
                      <Square className="w-5 h-5 fill-white text-white" />
                    ) : (
                      <Video className="w-6 h-6 text-white" />
                    )}
                  </span>
                </button>
              )}

              <div className="w-12 h-12" />
            </div>
          </>
        )}
      </div>
    </div>
  );
};
