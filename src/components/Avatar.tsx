import { useEffect, useState } from 'react';
import { Clock, Users } from 'lucide-react';
import { getInitials } from '../lib/mediaUtils';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  isGroup?: boolean;
  hasDisappearing?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-24 w-24 text-2xl',
};

const BG_PALETTES = [
  'bg-[#008069]/15 text-[#006d59] dark:bg-[#00a884]/25 dark:text-[#5eead4]',
  'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
];

function pickColor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return BG_PALETTES[sum % BG_PALETTES.length];
}

export function Avatar({ src, name, size = 'md', isOnline, isGroup, hasDisappearing, className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const cleanSrc = typeof src === 'string' && src.trim().length > 0 ? src : null;

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  const showImg = !!cleanSrc && !failed;

  return (
    <div className={`relative shrink-0 ${className}`}>
      <div
        className={`flex items-center justify-center overflow-hidden rounded-full font-semibold select-none ${SIZE_MAP[size]} ${
          showImg ? 'bg-slate-200 dark:bg-slate-700' : pickColor(name || '?')
        }`}
      >
        {showImg ? (
          <img
            src={cleanSrc}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : isGroup ? (
          <Users className={size === 'xl' ? 'h-10 w-10' : 'h-5 w-5'} />
        ) : (
          <span>{getInitials(name)}</span>
        )}
      </div>
      {isOnline && (
        <span
          title="Online"
          className="absolute right-0 bottom-0 h-3 w-3 rounded-full border-2 border-white bg-[#00a884] dark:border-[#202c33]"
        />
      )}
      {hasDisappearing && !isOnline && (
        <span
          title="Disappearing messages on"
          className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#54656f] text-white dark:border-[#202c33] dark:bg-[#8696a0] dark:text-[#111b21]"
        >
          <Clock className="h-2.5 w-2.5" />
        </span>
      )}
    </div>
  );
}
