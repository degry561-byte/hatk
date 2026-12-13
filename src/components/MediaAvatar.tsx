import React, { useState } from 'react';
import { BadgeCheck, Image as ImageIcon } from 'lucide-react';
import { resolveMediaUrl } from '../lib/apiClient';

interface MediaAvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  crimsonRing?: boolean;
}

const SIZE_CLASSES = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

export const MediaAvatar: React.FC<MediaAvatarProps> = ({
  src,
  name,
  size = 'md',
  isOnline,
  crimsonRing = false,
}) => {
  const [errored, setErrored] = useState(false);
  const initials = name
    .split(/\s+/)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]}`}>
      {src && !errored ? (
        <img
          src={resolveMediaUrl(src)}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setErrored(true)}
          className={`w-full h-full rounded-full object-cover bg-slate-100 dark:bg-[#0C0D12] ${
            crimsonRing
              ? 'ring-2 ring-[#E11D48] ring-offset-2 ring-offset-white dark:ring-offset-[#050507]'
              : 'border border-slate-900/10 dark:border-white/15'
          }`}
        />
      ) : (
        <div
          className={`w-full h-full rounded-full bg-gradient-to-br from-[#E11D48]/20 via-[#16181F] to-[#050507] text-slate-900 dark:text-slate-100 font-bold flex items-center justify-center ${
            crimsonRing
              ? 'ring-2 ring-[#E11D48] ring-offset-2 ring-offset-white dark:ring-offset-[#050507]'
              : 'border border-[#E11D48]/30'
          }`}
        >
          {initials || 'H'}
        </div>
      )}
      {isOnline && (
        <span
          title="Online"
          className="absolute bottom-0 end-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#050507]"
        />
      )}
    </div>
  );
};

export const VerifiedBadge: React.FC<{ verified?: boolean }> = ({ verified }) => {
  if (!verified) return null;
  return (
    <BadgeCheck
      className="w-4 h-4 text-[#38BDF8] shrink-0 inline-block"
      aria-label="Verified account"
    />
  );
};

export const ResilientMediaImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = '' }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#E11D48]/10 via-slate-100 to-slate-200/60 dark:from-[#E11D48]/15 dark:via-[#111216] dark:to-[#050507] text-slate-500 dark:text-slate-400 text-xs font-medium p-4 text-center ${className}`}
      >
        <ImageIcon className="w-5 h-5 opacity-60" />
        <span className="line-clamp-1">{alt || 'Media attachment'}</span>
      </div>
    );
  }

  return (
    <img
      src={resolveMediaUrl(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
};
