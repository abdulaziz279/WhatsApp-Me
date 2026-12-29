import { useEffect } from 'react';
import { Download, X } from 'lucide-react';

interface MediaLightboxProps {
  src: string;
  type: 'image' | 'video';
  caption?: string;
  fileName?: string;
  onClose: () => void;
}

export function MediaLightbox({ src, type, caption, fileName, onClose }: MediaLightboxProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!src?.trim()) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex flex-col bg-black/92 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="truncate text-sm font-medium">{fileName || (type === 'video' ? 'Video' : 'Photo')}</span>
        <div className="flex items-center gap-2">
          <a
            href={src}
            download={fileName || (type === 'video' ? 'video.mp4' : 'image.jpg')}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
            aria-label="Download media"
          >
            <Download className="h-5 w-5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
            aria-label="Close viewer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-hidden p-4" onClick={(e) => e.stopPropagation()}>
        {type === 'video' ? (
          <video src={src} controls autoPlay className="max-h-full max-w-full rounded-lg" />
        ) : (
          <img
            src={src}
            alt={caption || fileName || 'Image preview'}
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        )}
      </div>

      {caption && (
        <div className="px-6 py-4 text-center text-sm text-white/90" onClick={(e) => e.stopPropagation()}>
          {caption}
        </div>
      )}
    </div>
  );
}
