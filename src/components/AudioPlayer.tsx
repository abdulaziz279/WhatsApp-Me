import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/mediaUtils';

interface AudioPlayerProps {
  src: string;
  durationHint?: number;
  fileName?: string;
  isOwn: boolean;
}

const BARS = [28, 45, 70, 52, 84, 62, 38, 90, 58, 76, 44, 68, 92, 54, 40, 74, 86, 48, 60, 35, 72, 50, 64, 38];

export function AudioPlayer({ src, durationHint = 0, fileName, isOwn }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHint);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(durationHint);
  }, [src, durationHint]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) {
      el.pause();
    } else {
      el.playbackRate = speed;
      void el.play().catch(() => setPlaying(false));
    }
  };

  const cycleSpeed = () => {
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="flex min-w-[220px] max-w-[300px] items-center gap-2.5 py-1">
      {src?.trim() ? (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
        />
      ) : null}

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
          isOwn
            ? 'bg-[#008069] text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]'
            : 'bg-[#008069] text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]'
        }`}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>

      <div className="flex flex-1 flex-col gap-1">
        <div
          className="relative flex h-6 cursor-pointer items-center gap-[2px]"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            if (audioRef.current && duration > 0) {
              audioRef.current.currentTime = ratio * duration;
              setCurrentTime(ratio * duration);
            }
          }}
        >
          {BARS.map((h, i) => {
            const filled = i / BARS.length <= progress;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(20, h)}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  filled
                    ? 'bg-[#008069] dark:bg-[#53bdeb]'
                    : 'bg-[#111b21]/20 dark:bg-white/25'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#54656f] tabular-nums dark:text-[#aebac1]">
          <span>{playing || currentTime > 0 ? formatDuration(currentTime) : formatDuration(duration)}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleSpeed}
              className="rounded px-1 font-medium hover:bg-black/10 dark:hover:bg-white/10"
              title="Playback speed"
            >
              {speed}x
            </button>
            {src && (
              <a
                href={src}
                download={fileName || 'voice-note.webm'}
                aria-label="Download audio"
                className="hover:text-[#111b21] dark:hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
