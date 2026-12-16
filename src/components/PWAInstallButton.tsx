import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { apiFetch, resolveMediaUrl } from '../lib/apiClient';
import { Language } from '../types/hat';

interface ApkReleaseInfo {
  available: boolean;
  source: 'local' | 'external' | null;
  downloadUrl: string;
  fileName: string;
  sizeBytes: number | null;
  version: string;
  notes: string;
}

export const PWAInstallButton: React.FC<{ lang: Language; compact?: boolean }> = ({
  lang,
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [apkInfo, setApkInfo] = useState<ApkReleaseInfo | null>(null);

  const loadApkInfo = async () => {
    try {
      const info = await apiFetch<ApkReleaseInfo>('/api/app/apk-info');
      setApkInfo(info);
    } catch {
      // ignore if offline
    }
  };

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    loadApkInfo();
    const handler = () => {
      loadApkInfo();
    };
    window.addEventListener('hatk:apk-updated', handler);
    return () => window.removeEventListener('hatk:apk-updated', handler);
  }, []);

  if (Capacitor.isNativePlatform()) return null;

  const hasApk = Boolean(apkInfo?.available && apkInfo?.downloadUrl);
  if (isInstalled && !hasApk) return null;

  const apkHref = hasApk ? resolveMediaUrl(apkInfo!.downloadUrl) : '';
  const sizeLabel = apkInfo?.sizeBytes
    ? `${(apkInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
    : '';

  const handleClick = async () => {
    if (hasApk) {
      setGuideOpen(true);
      return;
    }
    if (isInstallable) {
      await install();
    } else {
      setGuideOpen(true);
    }
  };

  return (
    <>
      {!compact && hasApk ? (
        <div className="space-y-2">
          <a
            href={apkHref}
            download="HATK.apk"
            target={apkInfo?.source === 'external' ? '_blank' : undefined}
            rel="noreferrer"
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-[#E11D48]/25 hover:opacity-95 transition-opacity"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>
              {lang === 'ar'
                ? `تحميل HATK للأندرويد (APK)${sizeLabel ? ` · ${sizeLabel}` : ''}`
                : `Download HATK APK${sizeLabel ? ` · ${sizeLabel}` : ''}`}
            </span>
          </a>
          {!isInstalled && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setGuideOpen(true))}
              className="w-full py-2 px-3 rounded-xl bg-[#E11D48]/10 hover:bg-[#E11D48]/18 border border-[#E11D48]/25 text-[#E11D48] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تثبيت نسخة الويب (PWA)' : 'Install Web App (PWA)'}</span>
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className={
            compact
              ? 'min-h-[40px] px-2.5 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/25 text-[#E11D48] text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0'
              : 'w-full py-2.5 px-3 rounded-xl bg-[#E11D48]/12 hover:bg-[#E11D48]/20 border border-[#E11D48]/25 text-[#E11D48] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors'
          }
        >
          {isIOS && !hasApk ? (
            <Smartphone className="w-3.5 h-3.5" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>
            {lang === 'ar'
              ? compact
                ? hasApk
                  ? 'APK'
                  : 'تثبيت'
                : 'تثبيت تطبيق HATK (Android / iOS)'
              : compact
              ? hasApk
                ? 'APK'
                : 'Install'
              : 'Install HATK App'}
          </span>
        </button>
      )}

      {guideOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#111216] border border-slate-200 dark:border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#0B0C10] dark:text-[#F5F7FA]">
                {lang === 'ar' ? 'تثبيت تطبيق HATK على هاتفك' : 'Install HATK on Your Device'}
              </h3>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {hasApk && (
              <div className="p-4 rounded-xl bg-[#E11D48]/10 border border-[#E11D48]/25 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0B0C10] dark:text-[#F5F7FA]">
                    {lang === 'ar'
                      ? `تطبيق أندرويد الأصلي (v${apkInfo?.version || '1.0.0'})`
                      : `Native Android APK (v${apkInfo?.version || '1.0.0'})`}
                  </span>
                  {sizeLabel && (
                    <span className="text-slate-500 font-mono">{sizeLabel}</span>
                  )}
                </div>
                {apkInfo?.notes && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {apkInfo.notes}
                  </p>
                )}
                <a
                  href={apkHref}
                  download="HATK.apk"
                  target={apkInfo?.source === 'external' ? '_blank' : undefined}
                  rel="noreferrer"
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#E11D48]/30"
                >
                  <Download className="w-4 h-4" />
                  {lang === 'ar' ? 'تحميل ملف HATK.apk للأندرويد' : 'Download HATK.apk for Android'}
                </a>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'بعد اكتمال التحميل افتح الملف على هاتفك واضغط «تثبيت».'
                    : 'After downloading, open the file on your Android phone and tap Install.'}
                </p>
              </div>
            )}

            {isIOS ? (
              <div className="text-sm text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? '1. افتح هذا الرابط في متصفح Safari على الآيفون أو الآيباد.'
                    : '1. Open this page in Safari on your iPhone or iPad.'}
                </p>
                <p>
                  {lang === 'ar'
                    ? '2. اضغط على زر المشاركة (Share) ثم اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).'
                    : '2. Tap the Share icon and select "Add to Home Screen".'}
                </p>
              </div>
            ) : (
              <div className="text-sm text-slate-600 dark:text-slate-300 space-y-2.5 leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? 'أو للتثبيت السريع عبر المتصفح (PWA): افتح قائمة Chrome (⋮) واختر «تثبيت التطبيق» (Install App).'
                    : 'Or install via browser (PWA): Open Chrome menu (⋮) and tap "Install App".'}
                </p>
                {isInstallable && (
                  <button
                    type="button"
                    onClick={() => install()}
                    className="w-full py-2 rounded-xl bg-slate-900 dark:bg-white/10 text-white text-xs font-semibold"
                  >
                    {lang === 'ar' ? 'تثبيت نسخة الويب الآن (PWA)' : 'Install PWA Now'}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-200 text-sm font-semibold"
            >
              {lang === 'ar' ? 'إغلاق' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
