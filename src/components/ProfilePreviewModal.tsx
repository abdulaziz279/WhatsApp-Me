import { useEffect } from 'react';
import { X } from 'lucide-react';
import { getInitials } from '../lib/mediaUtils';

export interface ProfilePreviewTarget {
  name: string;
  photoURL?: string;
  subtitle?: string;
}

interface ProfilePreviewModalProps {
  target: ProfilePreviewTarget;
  onClose: () => void;
}

export function ProfilePreviewModal({ target, onClose }: ProfilePreviewModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const cleanPhoto = (target.photoURL || '').trim();

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${target.name} profile picture`}
    >
      <div
        className="w-full max-w-[300px] overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/8 px-4 py-3 dark:border-white/10">
          <div className="min-w-0 pr-2">
            <h3 className="truncate text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
              {target.name}
            </h3>
            {target.subtitle && (
              <p className="truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                {target.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-center bg-[#f0f2f5] p-5 dark:bg-[#111b21]">
          <div className="h-[250px] w-[250px] overflow-hidden rounded-xl bg-[#dfe5e7] shadow-md dark:bg-[#2a3942]">
            {cleanPhoto ? (
              <img
                src={cleanPhoto}
                alt={target.name}
                referrerPolicy="no-referrer"
                className="h-[250px] w-[250px] object-cover"
              />
            ) : (
              <div className="flex h-[250px] w-[250px] items-center justify-center bg-[#008069] text-6xl font-semibold text-white select-none dark:bg-[#005c4b]">
                {getInitials(target.name)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
