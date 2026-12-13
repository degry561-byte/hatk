import React from 'react';

interface HatLogoProps {
  size?: number;
  className?: string;
  variant?: 'emblem' | 'mono';
}

/**
 * Official HATK emblem:
 * Uses the obsidian/silver/crimson HA emblem asset in emblem mode,
 * or crisp SVG mark in mono mode.
 */
export const HatLogo: React.FC<HatLogoProps> = ({
  size = 32,
  className = '',
  variant = 'emblem',
}) => {
  if (variant === 'emblem') {
    return (
      <img
        src="/pwa-192x192.png"
        alt="HATK"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`rounded-[22%] object-cover ring-1 ring-[#E11D48]/50 shadow-sm shadow-[#E11D48]/25 shrink-0 ${className}`}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="HATK Symbol"
    >
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="15"
        stroke="currentColor"
        strokeWidth="3.2"
      />
      <circle cx="32" cy="32" r="17" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
      <path
        d="M17 22V42M17 32H28M28 22V42"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M33 42L40 22L47 42M35.5 35.5H44.5"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14 39C22 43 37 36 50 24"
        stroke="#E11D48"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const HatkWordmark: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ size = 'md', className = '' }) => {
  const sizeClass =
    size === 'sm'
      ? 'text-lg tracking-[0.14em]'
      : size === 'lg'
      ? 'text-3xl tracking-[0.16em]'
      : 'text-xl tracking-[0.14em]';

  return (
    <span
      dir="ltr"
      className={`inline-flex items-center gap-1.5 font-display font-extrabold select-none ${sizeClass} ${className}`}
    >
      <span className="bg-gradient-to-b from-[#0F172A] via-[#334155] to-[#64748B] dark:from-white dark:via-slate-200 dark:to-slate-400 bg-clip-text text-transparent">
        HATK
      </span>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="w-4 h-4 -mt-2.5 text-[#E11D48] shrink-0 drop-shadow-[0_0_8px_rgba(225,29,72,0.55)]"
        aria-hidden="true"
      >
        <path
          d="M21 3L9.5 13.5M21 3L14.5 21L9.5 13.5M21 3L3 9.5L9.5 13.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="currentColor"
          fillOpacity="0.22"
        />
      </svg>
    </span>
  );
};

export const HAT_LOGO_SVG_STRING = (colorHex: string) => `<svg width="512" height="512" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="4" y="4" width="56" height="56" rx="15" stroke="${colorHex}" stroke-width="3.2"/>
  <circle cx="32" cy="32" r="17" stroke="${colorHex}" stroke-opacity="0.45" stroke-width="2"/>
  <path d="M17 22V42M17 32H28M28 22V42" stroke="${colorHex}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M33 42L40 22L47 42M35.5 35.5H44.5" stroke="${colorHex}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 39C22 43 37 36 50 24" stroke="#E11D48" stroke-width="3.2" stroke-linecap="round"/>
</svg>`;

export function downloadHatSvg(variant: 'light' | 'dark') {
  const color = variant === 'light' ? '#0B0C10' : '#F5F7FA';
  const svg = HAT_LOGO_SVG_STRING(color);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hatk-symbol-${variant}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadHatPng(variant: 'light' | 'dark') {
  const a = document.createElement('a');
  a.href = '/hatk-icon.png';
  a.download = `hatk-app-icon-${variant}-1024.png`;
  a.click();
}
