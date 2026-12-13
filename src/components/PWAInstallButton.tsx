import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Language } from '../types/hat';

export const PWAInstallButton: React.FC<{ lang: Language; compact?: boolean }> = ({
  lang,
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (Capacitor.isNativePlatform() || isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setGuideOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'min-h-[40px] px-2.5 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/25 text-[#E11D48] text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0'
            : 'w-full py-2.5 px-3 rounded-xl bg-[#E11D48]/12 hover:bg-[#E11D48]/20 border border-[#E11D48]/25 text-[#E11D48] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors'
        }
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>
          {lang === 'ar'
            ? compact
              ? 'تثبيت'
              : 'تثبيت تطبيق HATK (Android / iOS)'
            : compact
            ? 'Install'
            : 'Install HATK App'}
        </span>
      </button>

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
                    ? 'على أندرويد (Chrome): افتح قائمة المتصفح (⋮) واختر «تثبيت التطبيق» (Install App) ليتم تثبيت HATK كتطبيق مستقل بشاشة كاملة وأيقونة على هاتفك.'
                    : 'On Android (Chrome): Open the browser menu (⋮) and tap "Install App" to install HATK directly onto your home screen in standalone mode.'}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white text-sm font-semibold"
            >
              {lang === 'ar' ? 'حسناً' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
