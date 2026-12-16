import React from 'react';
import {
  BarChart2,
  Camera,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Images,
  MessageSquareText,
} from 'lucide-react';
import { ComposerPostType, Language } from '../types/hat';
import { BottomSheetDialog } from './ui/HatPrimitives';

interface CreateMenuSheetProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onSelectType: (type: ComposerPostType) => void;
  onOpenCamera?: () => void;
}

export const CreateMenuSheet: React.FC<CreateMenuSheetProps> = ({
  open,
  lang,
  onClose,
  onSelectType,
  onOpenCamera,
}) => {
  const isAr = lang === 'ar';

  const items: Array<{
    type: ComposerPostType | 'camera';
    title: string;
    subtitle: string;
    destination: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }> = [
    {
      type: 'camera',
      title: isAr ? 'كاميرا فورية' : 'Live Camera',
      subtitle: isAr ? 'التقاط صورة أو تصوير ريل مباشرة' : 'Snap a photo or record a Reel',
      destination: isAr ? 'كاميرا HATK' : 'HATK Camera',
      icon: Camera,
      accentClass: 'bg-gradient-to-br from-[#EF4444] via-[#E11D48] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/35',
    },
    {
      type: 'text',
      title: isAr ? 'منشور نصي' : 'Opinion Post',
      subtitle: isAr ? 'رأي أو نقاش أو وسوم' : 'Opinion, idea, or #topic',
      destination: isAr ? 'يظهر في رأي' : 'Appears in Voice',
      icon: MessageSquareText,
      accentClass: 'bg-[#E11D48]/15 text-[#E11D48]',
    },
    {
      type: 'photo',
      title: isAr ? 'صورة' : 'Photo',
      subtitle: isAr ? 'صورة عالية الدقة مع وصف' : 'Single photo with caption',
      destination: isAr ? 'يظهر في الرئيسية' : 'Appears in Home',
      icon: ImageIcon,
      accentClass: 'bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200',
    },
    {
      type: 'album',
      title: isAr ? 'ألبوم صور' : 'Photo Album',
      subtitle: isAr ? 'مجموعة صور حتى 6 لقطات' : 'Multi-photo gallery (up to 6)',
      destination: isAr ? 'يظهر في الرئيسية' : 'Appears in Home',
      icon: Images,
      accentClass: 'bg-[#E11D48]/15 text-[#E11D48]',
    },
    {
      type: 'video',
      title: isAr ? 'فيديو عادي' : 'Regular Video',
      subtitle: isAr ? 'فيديو قياسي بدون حد 120ث' : 'Standard horizontal or feed video',
      destination: isAr ? 'يظهر في الرئيسية' : 'Appears in Home',
      icon: Film,
      accentClass: 'bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200',
    },
    {
      type: 'moment',
      title: isAr ? 'ريل قصير (≤ 120ث)' : 'Reel (Max 120s)',
      subtitle: isAr ? 'فيديو عمودي بحد أقصى دقيقتين' : 'Vertical short video up to 2 min',
      destination: isAr ? 'يظهر في Reels' : 'Appears in Reels',
      icon: Clapperboard,
      accentClass: 'bg-gradient-to-br from-[#EF4444] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/30',
    },
    {
      type: 'poll',
      title: isAr ? 'استطلاع رأي' : 'Poll',
      subtitle: isAr ? 'سؤال تفاعلي مع خيارات' : 'Interactive community vote',
      destination: isAr ? 'يظهر في رأي' : 'Appears in Voice',
      icon: BarChart2,
      accentClass: 'bg-[#E11D48]/15 text-[#E11D48]',
    },
  ];

  return (
    <BottomSheetDialog
      open={open}
      onClose={onClose}
      title={isAr ? 'إنشاء على منصة HATK' : 'Create on HATK'}
      maxWidthClass="sm:max-w-lg"
    >
      <div className="p-4 sm:p-5 grid grid-cols-2 gap-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.type}
              type="button"
              onClick={() => {
                onClose();
                if (item.type === 'camera') {
                  if (onOpenCamera) {
                    onOpenCamera();
                  } else {
                    onSelectType('photo');
                  }
                } else {
                  onSelectType(item.type);
                }
              }}
              className="p-3.5 rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F6F7FA]/80 dark:bg-[#0C0D12]/90 hover:border-[#E11D48]/50 text-start transition-all active:scale-[0.98] flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.accentClass}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {item.destination}
                </span>
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-[#0B0C10] dark:text-[#F5F7FA] truncate">
                  {item.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                  {item.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </BottomSheetDialog>
  );
};
