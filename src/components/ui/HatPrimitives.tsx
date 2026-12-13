import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, X } from 'lucide-react';

export const SurfaceCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`min-w-0 max-w-full bg-white dark:bg-[#111216] border border-slate-900/[0.07] dark:border-white/[0.08] rounded-2xl transition-colors duration-150 ${className}`}
  >
    {children}
  </div>
);

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'turquoise';

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-[#EF4444] via-[#E11D48] to-[#9F1239] hover:brightness-110 text-white shadow-md shadow-[#E11D48]/25',
  secondary:
    'bg-[#F6F7FA] dark:bg-[#16181F] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] text-[#0B0C10] dark:text-[#F5F7FA] border border-slate-900/[0.08] dark:border-white/[0.12]',
  ghost:
    'bg-transparent hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.07] text-slate-600 dark:text-slate-300',
  danger:
    'bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-500/20',
  turquoise:
    'bg-[#CBD5E1] hover:bg-white text-[#050507]',
};

export const ActionButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: 'sm' | 'md';
  }
> = ({ variant = 'primary', size = 'md', className = '', children, ...rest }) => (
  <button
    type="button"
    {...rest}
    className={`inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap shrink-0 rounded-xl transition-all duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48] ${
      size === 'sm' ? 'min-h-[40px] px-3.5 text-xs' : 'min-h-[44px] px-4 text-sm'
    } ${BUTTON_STYLES[variant]} ${className}`}
  >
    {children}
  </button>
);

export interface SegmentedTabItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  count?: number;
}

export const SegmentedTabs: React.FC<{
  items: SegmentedTabItem[];
  value: string;
  onChange: (id: string) => void;
  fullWidth?: boolean;
}> = ({ items, value, onChange, fullWidth = false }) => (
  <div
    role="tablist"
    className={`max-w-full flex items-center gap-1.5 bg-[#F6F7FA] dark:bg-[#0C0D12] p-1 rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08] overflow-x-auto no-scrollbar ${
      fullWidth ? 'w-full' : ''
    }`}
  >
    {items.map((item) => {
      const Icon = item.icon;
      const active = item.id === value;
      return (
        <button
          key={item.id}
          role="tab"
          aria-selected={active}
          type="button"
          onClick={() => onChange(item.id)}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.98] ${
            fullWidth ? 'flex-1' : ''
          } ${
            active
              ? 'bg-gradient-to-r from-[#E11D48] to-[#9F1239] text-white shadow-sm shadow-[#E11D48]/30'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#0B0C10] dark:hover:text-white'
          }`}
        >
          {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
          <span>{item.label}</span>
          {typeof item.count === 'number' && (
            <span
              className={`text-[11px] font-mono tabular-nums ${
                active ? 'text-white/90' : 'opacity-70'
              }`}
            >
              {item.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const BottomSheetDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, maxWidthClass = 'sm:max-w-lg', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 pt-safe bg-[#050507]/75 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
        >
          <motion.div
            initial={{ y: 28, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`w-full ${maxWidthClass} bg-white dark:bg-[#111216] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[calc(92dvh-env(safe-area-inset-top,0px))] flex flex-col overflow-hidden pb-safe`}
          >
            {/* Mobile grab handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20" />
            </div>

            {title && (
              <div className="px-5 py-3.5 border-b border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#0B0C10] dark:text-[#F5F7FA] truncate">
                  {title}
                </h3>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-[#0B0C10] dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const EmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => (
  <SurfaceCard className="p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-3">
    <div className="w-12 h-12 rounded-2xl bg-[#E11D48]/12 border border-[#E11D48]/25 text-[#E11D48] flex items-center justify-center">
      <Icon className="w-6 h-6" />
    </div>
    <div className="space-y-1 max-w-sm">
      <h3 className="font-display font-bold text-base text-[#0B0C10] dark:text-[#F5F7FA]">
        {title}
      </h3>
      {description && (
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      )}
    </div>
    {action && <div className="pt-1">{action}</div>}
  </SurfaceCard>
);

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="space-y-4">
    {Array.from({ length: rows }).map((_, idx) => (
      <SurfaceCard key={idx} className="p-5 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-slate-200/80 dark:bg-white/[0.08] animate-pulse shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-36 rounded-md bg-slate-200/80 dark:bg-white/[0.08] animate-pulse" />
            <div className="h-2.5 w-24 rounded-md bg-slate-200/60 dark:bg-white/[0.05] animate-pulse" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-3 w-full rounded-md bg-slate-200/70 dark:bg-white/[0.06] animate-pulse" />
          <div className="h-3 w-4/5 rounded-md bg-slate-200/60 dark:bg-white/[0.05] animate-pulse" />
        </div>
        <div className="h-32 w-full rounded-xl bg-slate-200/50 dark:bg-white/[0.04] animate-pulse" />
      </SurfaceCard>
    ))}
  </div>
);

export const ErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}> = ({ message, onRetry, retryLabel = 'Retry' }) => (
  <div
    role="alert"
    className="w-full min-w-0 rounded-2xl border border-[#E11D48]/30 bg-[#E11D48]/10 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-rose-700 dark:text-rose-200"
  >
    <div className="flex items-start gap-2 min-w-0 flex-1">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E11D48]" />
      <span className="break-words leading-relaxed">{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 rounded-lg bg-[#E11D48] text-white text-xs font-semibold whitespace-nowrap shrink-0"
      >
        {retryLabel}
      </button>
    )}
  </div>
);
