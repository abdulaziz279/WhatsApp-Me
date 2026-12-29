import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Image as ImageIcon,
  Pause,
  Plus,
  Send,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { getLocalBlob } from '../lib/offlineDb';
import { formatChatListTime, formatDuration, readVideoDurationSec, tsToDate } from '../lib/mediaUtils';
import { LIMITS, type PublicUser, type StatusPost } from '../types';

const STATUS_COLORS = ['#008069', '#ea580c', '#dc2626', '#16a34a', '#0f4c81', '#1e293b'];
const TEXT_IMAGE_DURATION_MS = 6500;
const MIN_VIDEO_MS = LIMITS.VIDEO_STATUS_MIN_SECONDS * 1000;
const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|mkv|avi|3gp|3g2|ogv|ogg|wmv|flv|ts|mts|m2ts)$/i;

function isVideoLikeFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_REGEX.test(file.name || '');
}

interface StatusViewProps {
  statuses: StatusPost[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  onPostTextStatus: (text: string, bgColor: string) => Promise<void>;
  onPostMediaStatus: (file: File, caption: string, durationMs?: number) => Promise<void>;
  onMarkViewed: (statusId: string) => void;
  onDeleteStatus: (statusId: string) => void;
  onReplyToStatus: (status: StatusPost, text: string) => void;
}

export function StatusView({
  statuses,
  publicUsers,
  currentUid,
  onPostTextStatus,
  onPostMediaStatus,
  onMarkViewed,
  onDeleteStatus,
  onReplyToStatus,
}: StatusViewProps) {
  const [creatingText, setCreatingText] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [bgColor, setBgColor] = useState(STATUS_COLORS[0]);
  const [caption, setCaption] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [pendingVideoDurationSec, setPendingVideoDurationSec] = useState<number>(0);
  const [pendingDecodeError, setPendingDecodeError] = useState(false);
  const [allowLoopTo30s, setAllowLoopTo30s] = useState(false);
  const [posting, setPosting] = useState(false);

  const [viewerGroup, setViewerGroup] = useState<StatusPost[] | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [progress, setProgress] = useState(0); // 0..1
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [viewerVideoError, setViewerVideoError] = useState(false);
  const [resolvedLocalUrl, setResolvedLocalUrl] = useState<string | null>(null);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [replyText, setReplyText] = useState('');

  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const elapsedMsRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef<number>(0);
  const replyFocusedRef = useRef(false);

  const activeStatuses = useMemo(() => {
    const nowMs = Date.now();
    return statuses.filter((s) => {
      const exp = tsToDate(s.expiresAt);
      return !exp || exp.getTime() > nowMs;
    });
  }, [statuses]);

  const myStatuses = useMemo(
    () => activeStatuses.filter((s) => s.userId === currentUid),
    [activeStatuses, currentUid]
  );

  const groupedOthers = useMemo(() => {
    const map = new Map<string, StatusPost[]>();
    for (const s of activeStatuses) {
      if (s.userId === currentUid) continue;
      const list = map.get(s.userId) || [];
      list.push(s);
      map.set(s.userId, list);
    }
    return Array.from(map.entries()).map(([uid, items]) => ({
      uid,
      items: items.sort((a, b) => (tsToDate(a.createdAt)?.getTime() || 0) - (tsToDate(b.createdAt)?.getTime() || 0)),
      hasUnviewed: items.some((s) => !s.viewerIds.includes(currentUid)),
      latest: items[items.length - 1],
    }));
  }, [activeStatuses, currentUid]);

  const rawActiveItem = viewerGroup ? viewerGroup[viewerIndex] : null;
  const activeItem = useMemo(() => {
    if (!rawActiveItem) return null;
    return statuses.find((s) => s.id === rawActiveItem.id) || rawActiveItem;
  }, [rawActiveItem, statuses]);
  const activeItemId = activeItem?.id ?? null;

  const activeDurationMs = activeItem
    ? activeItem.type === 'video'
      ? Math.max(MIN_VIDEO_MS, activeItem.durationMs || MIN_VIDEO_MS)
      : TEXT_IMAGE_DURATION_MS
    : TEXT_IMAGE_DURATION_MS;

  const advanceNext = useCallback(() => {
    if (!viewerGroup) return;
    if (viewerIndex < viewerGroup.length - 1) {
      setViewerIndex((i) => i + 1);
    } else {
      setViewerGroup(null);
      setShowViewersSheet(false);
    }
  }, [viewerGroup, viewerIndex]);

  const goPrev = useCallback(() => {
    if (viewerIndex > 0) {
      setViewerIndex((i) => i - 1);
    } else {
      elapsedMsRef.current = 0;
      setProgress(0);
      if (videoRef.current) videoRef.current.currentTime = 0;
    }
  }, [viewerIndex]);

  // Resolve IndexedDB local blob fallback when a status has no remote URL/inline data
  useEffect(() => {
    let revoked = false;
    let objUrl: string | null = null;
    setResolvedLocalUrl(null);
    if (!activeItemId || !activeItem) return;
    const direct = (activeItem.mediaUrl || activeItem.mediaInlineData || '').trim();
    if (direct || activeItem.type === 'text') return;

    void getLocalBlob(`status_${activeItemId}`).then((blob) => {
      if (blob && !revoked) {
        objUrl = URL.createObjectURL(blob);
        setResolvedLocalUrl(objUrl);
      }
    });

    return () => {
      revoked = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItemId]);

  const activeMediaSrc = activeItem
    ? (activeItem.mediaUrl || activeItem.mediaInlineData || resolvedLocalUrl || '').trim()
    : '';

  // Reset elapsed progress & error flags only when switching to a different status item
  useEffect(() => {
    elapsedMsRef.current = 0;
    lastFrameRef.current = null;
    setProgress(0);
    setShowViewersSheet(false);
    setViewerVideoError(false);
    setNeedsSoundTap(false);
    if (activeItem && activeItem.userId !== currentUid && !activeItem.id.startsWith('local_') && !activeItem.viewerIds.includes(currentUid)) {
      onMarkViewed(activeItem.id);
    }
    // Intentionally depend on activeItemId so live viewerIds updates do not reset playback
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItemId, currentUid, onMarkViewed]);

  // Sync mute state + smart unmuted autoplay fallback for sound-enabled status playback
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeItemId || activeItem?.type !== 'video' || !activeMediaSrc) return;
    el.muted = isMuted;
    el.volume = 1;
    if (!isPaused && !showViewersSheet && !replyFocusedRef.current) {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'NotAllowedError' && !el.muted) {
            el.muted = true;
            setIsMuted(true);
            setNeedsSoundTap(true);
            void el.play().catch(() => undefined);
          }
        });
      }
    }
  }, [activeItemId, activeItem?.type, activeMediaSrc, isMuted, isPaused, showViewersSheet]);

  // Smooth requestAnimationFrame progress ticker supporting true hold-to-pause
  useEffect(() => {
    if (!activeItemId) return;
    let rafId = 0;

    const tick = (now: number) => {
      if (isPaused || showViewersSheet || replyFocusedRef.current) {
        lastFrameRef.current = null;
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (videoRef.current && videoRef.current.paused && !viewerVideoError) {
        void videoRef.current.play().catch(() => undefined);
      }

      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const delta = Math.min(250, now - lastFrameRef.current);
      lastFrameRef.current = now;
      elapsedMsRef.current += delta;

      const pct = Math.min(1, elapsedMsRef.current / activeDurationMs);
      setProgress(pct);

      if (pct >= 1) {
        advanceNext();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeItemId, activeDurationMs, isPaused, showViewersSheet, viewerVideoError, advanceNext]);

  const handleToggleSound = (e: React.MouseEvent | React.PointerEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    setNeedsSoundTap(false);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      videoRef.current.volume = 1;
      if (!isPaused && videoRef.current.paused) {
        void videoRef.current.play().catch(() => undefined);
      }
    }
  };

  const handleHoldStart = () => {
    holdStartedAtRef.current = Date.now();
    setIsPaused(true);
  };

  const handleHoldEnd = (e?: React.PointerEvent<HTMLDivElement>) => {
    const heldMs = Date.now() - holdStartedAtRef.current;
    setIsPaused(false);
    // Only navigate on crisp short taps (not long holds)
    if (heldMs < 220 && e) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.32) goPrev();
      else if (relX > 0.68) advanceNext();
    }
  };

  const handleFilePick = async (file: File) => {
    setAllowLoopTo30s(false);
    setPendingVideoDurationSec(0);
    setPendingDecodeError(false);
    const isVid = isVideoLikeFile(file);
    if (isVid) {
      const dur = await readVideoDurationSec(file);
      setPendingVideoDurationSec(dur);
    }
    setPendingFile(file);
    setPendingPreview(URL.createObjectURL(file));
  };

  const pendingIsVideo = !!pendingFile && isVideoLikeFile(pendingFile);
  const isVideoTooShort =
    pendingIsVideo &&
    pendingVideoDurationSec > 0 &&
    pendingVideoDurationSec < LIMITS.VIDEO_STATUS_MIN_SECONDS;

  const handlePublishText = async () => {
    if (!statusText.trim()) return;
    setPosting(true);
    await onPostTextStatus(statusText.trim(), bgColor);
    setStatusText('');
    setCreatingText(false);
    setPosting(false);
  };

  const handlePublishMedia = async () => {
    if (!pendingFile) return;
    if (isVideoTooShort && !allowLoopTo30s) return;
    setPosting(true);
    const durationMs = pendingIsVideo
      ? Math.max(MIN_VIDEO_MS, Math.round((pendingVideoDurationSec || LIMITS.VIDEO_STATUS_MIN_SECONDS) * 1000))
      : undefined;
    await onPostMediaStatus(pendingFile, caption.trim(), durationMs);
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setPendingFile(null);
    setPendingPreview(null);
    setPendingVideoDurationSec(0);
    setPendingDecodeError(false);
    setAllowLoopTo30s(false);
    setCaption('');
    setPosting(false);
  };

  return (
    <div className="flex h-full flex-1 flex-col bg-white md:flex-row dark:bg-[#111b21]">
      {/* Left status list */}
      <div className="flex h-full w-full flex-col border-r border-black/8 md:w-[360px] shrink-0 dark:border-white/10">
        <header className="flex h-[60px] items-center justify-between px-4">
          <h1 className="text-xl font-bold tracking-tight">Status</h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCreatingText(true)}
              aria-label="New text status"
              title="New text status"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <Type className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="New photo or video status"
              title="New photo or video status"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*,.mp4,.webm,.mov,.m4v,.mkv,.avi,.3gp,.3g2,.ogv,.ogg,.wmv,.flv,.ts,.mts,.m2ts"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFilePick(f);
              e.target.value = '';
            }}
          />
        </header>

        <div className="wa-scroll flex-1 overflow-y-auto px-3 pb-6">
          <button
            type="button"
            onClick={() => {
              if (myStatuses.length > 0) {
                setViewerGroup(myStatuses);
                setViewerIndex(0);
              } else {
                setCreatingText(true);
              }
            }}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
          >
            <div className="relative">
              <Avatar
                src={publicUsers[currentUid]?.photoURL}
                name={publicUsers[currentUid]?.displayName || 'Me'}
                size="lg"
              />
              {myStatuses.length === 0 && (
                <span className="absolute right-0 bottom-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#008069] text-white dark:border-[#111b21] dark:bg-[#00a884]">
                  <Plus className="h-3 w-3" />
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">My status</div>
              <div className="text-xs text-[#667781] dark:text-[#8696a0]">
                {myStatuses.length > 0
                  ? `${myStatuses.length} update${myStatuses.length === 1 ? '' : 's'} · Tap to view`
                  : 'Tap to add a 24-hour status update'}
              </div>
            </div>
          </button>

          {myStatuses.length > 0 && (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#008069] hover:bg-[#008069]/8 dark:text-[#00a884]"
            >
              <Plus className="h-3.5 w-3.5" /> Add photo or video status
            </button>
          )}

          {groupedOthers.length > 0 && (
            <div className="mt-4">
              <p className="px-2 pb-1.5 text-xs font-medium text-[#54656f] dark:text-[#8696a0]">Recent updates</p>
              {groupedOthers.map(({ uid, items, hasUnviewed, latest }) => {
                const u = publicUsers[uid];
                const name = u?.displayName || latest.userName;
                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => { setViewerGroup(items); setViewerIndex(0); }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <div className={`rounded-full p-[2px] ${hasUnviewed ? 'ring-2 ring-[#00a884]' : 'ring-2 ring-black/20 dark:ring-white/25'}`}>
                      <Avatar src={u?.photoURL || latest.userPhoto} name={name} size="md" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{name}</div>
                      <div className="text-xs text-[#667781] tabular-nums dark:text-[#8696a0]">
                        {formatChatListTime(tsToDate(latest.createdAt))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right desktop placeholder */}
      <div className="hidden flex-1 flex-col items-center justify-center bg-[#f0f2f5] p-8 text-center md:flex dark:bg-[#0b141a]">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
          <Eye className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">Share updates for 24 hours</h2>
        <p className="mt-1.5 max-w-sm text-sm text-[#54656f] dark:text-[#8696a0]">
          Preview and watch video statuses with full sound. Click and hold while viewing to pause any update. Video statuses run for at least 30 seconds.
        </p>
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={() => setCreatingText(true)}
            className="min-h-[42px] rounded-lg bg-[#008069] px-4 text-sm font-medium text-white hover:bg-[#006d59]"
          >
            Text status
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="min-h-[42px] rounded-lg border border-black/15 bg-white px-4 text-sm font-medium hover:bg-black/5 dark:border-white/15 dark:bg-[#202c33]"
          >
            Photo / Video
          </button>
        </div>
      </div>

      {/* Create text status */}
      {creatingText && (
        <div className="fixed inset-0 z-[100] flex flex-col p-6 text-white" style={{ backgroundColor: bgColor }}>
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setCreatingText(false)} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/20">
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              {STATUS_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBgColor(c)}
                  className={`h-7 w-7 rounded-full border-2 ${bgColor === c ? 'border-white scale-110' : 'border-white/40'}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center">
            <textarea
              autoFocus
              value={statusText}
              maxLength={500}
              onChange={(e) => setStatusText(e.target.value)}
              placeholder="Type a status..."
              className="w-full max-w-xl resize-none bg-transparent text-center text-3xl font-semibold text-white placeholder:text-white/60 focus:outline-none"
              rows={4}
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={posting || !statusText.trim()}
              onClick={() => void handlePublishText()}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#008069] shadow-lg disabled:opacity-40"
            >
              <Send className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}

      {/* Create media status preview (with sound enabled) */}
      {pendingFile && pendingPreview && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black p-4 text-white">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(pendingPreview);
                setPendingFile(null);
                setPendingPreview(null);
                setPendingVideoDurationSec(0);
                setPendingDecodeError(false);
                setAllowLoopTo30s(false);
                setCaption('');
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3 text-xs text-white/90">
              {pendingIsVideo && (
                <span className="truncate max-w-[180px] font-medium">{pendingFile.name}</span>
              )}
              {pendingIsVideo && pendingVideoDurationSec > 0 && (
                <span className="font-mono tabular-nums">
                  {formatDuration(pendingVideoDurationSec)}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center overflow-hidden py-4">
            {pendingIsVideo ? (
              pendingDecodeError ? (
                <div className="max-w-md rounded-2xl bg-white/10 p-6 text-center text-sm text-white/90">
                  <p className="font-semibold">Video ready to post</p>
                  <p className="mt-1.5 text-xs text-white/75">
                    Your browser cannot natively preview this video codec ({pendingFile.name}), though it can still be posted and downloaded with original sound intact.
                  </p>
                  <a
                    href={pendingPreview}
                    download={pendingFile.name}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white/20 px-4 py-2 text-xs font-medium hover:bg-white/30"
                  >
                    <Download className="h-4 w-4" /> Download original file
                  </a>
                </div>
              ) : (
                <video
                  ref={previewVideoRef}
                  src={pendingPreview}
                  controls
                  autoPlay
                  playsInline
                  onLoadedMetadata={(e) => {
                    e.currentTarget.volume = 1;
                    e.currentTarget.muted = false;
                  }}
                  onError={() => setPendingDecodeError(true)}
                  className="max-h-[65vh] max-w-full rounded-xl bg-black"
                />
              )
            ) : (
              <img src={pendingPreview} alt="Status preview" className="max-h-[65vh] max-w-full rounded-xl object-contain" />
            )}

            {isVideoTooShort && (
              <div className="mt-4 max-w-md rounded-xl bg-amber-500/20 px-4 py-3 text-center text-xs text-amber-100">
                <p>
                  Video statuses should be at least <strong>30 seconds</strong> long (this video is{' '}
                  <strong>{Math.round(pendingVideoDurationSec)}s</strong>).
                </p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 font-medium text-white">
                  <input
                    type="checkbox"
                    checked={allowLoopTo30s}
                    onChange={(e) => setAllowLoopTo30s(e.target.checked)}
                    className="h-4 w-4 accent-[#00a884]"
                  />
                  Loop playback to hold for 30 seconds
                </label>
              </div>
            )}

            {pendingIsVideo && !isVideoTooShort && !pendingDecodeError && (
              <p className="mt-2 text-[11px] text-white/65">
                Audio is enabled by default for video previews and viewers.
              </p>
            )}
          </div>

          <div className="mx-auto flex w-full max-w-xl items-center gap-3 pb-4">
            <input
              type="text"
              value={caption}
              maxLength={300}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption..."
              className="flex-1 rounded-full bg-white/15 px-4 py-2.5 text-sm text-white placeholder:text-white/60 focus:outline-none"
            />
            <button
              type="button"
              disabled={posting || (isVideoTooShort && !allowLoopTo30s)}
              onClick={() => void handlePublishMedia()}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#00a884] text-white disabled:opacity-40"
            >
              <Send className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* Full-screen Status Viewer with hold-to-pause + sound controls */}
      {viewerGroup && activeItem && (
        <div
          className="fixed inset-0 z-[105] flex flex-col select-none bg-black text-white touch-none"
          style={activeItem.type === 'text' ? { backgroundColor: activeItem.bgColor || '#008069' } : undefined}
        >
          {/* Animated progress bars */}
          <div className={`flex gap-1.5 px-4 pt-4 transition-opacity duration-150 ${isPaused ? 'opacity-40' : 'opacity-100'}`}>
            {viewerGroup.map((s, idx) => (
              <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full bg-white"
                  style={{
                    width:
                      idx < viewerIndex
                        ? '100%'
                        : idx === viewerIndex
                        ? `${Math.round(progress * 1000) / 10}%`
                        : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Header */}
          <div className={`flex items-center justify-between px-4 py-3 transition-opacity duration-150 ${isPaused ? 'opacity-40' : 'opacity-100'}`}>
            <div className="flex items-center gap-3">
              <Avatar src={activeItem.userPhoto} name={activeItem.userName} size="sm" />
              <div>
                <div className="text-sm font-semibold">{activeItem.userName}</div>
                <div className="text-[11px] text-white/75 tabular-nums">
                  {formatChatListTime(tsToDate(activeItem.createdAt))}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isPaused && (
                <span className="flex items-center gap-1 rounded-full bg-black/40 px-2.5 py-1 text-[11px] font-medium">
                  <Pause className="h-3 w-3 fill-current" /> Paused
                </span>
              )}
              {activeItem.type === 'video' && activeMediaSrc && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={handleToggleSound}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/30 hover:bg-black/50"
                  aria-label={isMuted ? 'Unmute video sound' : 'Mute video sound'}
                  title={isMuted ? 'Unmute sound' : 'Mute sound'}
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}
              {activeItem.userId === currentUid && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowViewersSheet((v) => !v)}
                    className="flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-1 text-xs tabular-nums hover:bg-black/40"
                  >
                    <Eye className="h-3.5 w-3.5" /> {activeItem.viewerIds.length}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteStatus(activeItem.id);
                      setViewerGroup(null);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/25 hover:bg-black/40"
                    aria-label="Delete status"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => { setViewerGroup(null); setShowViewersSheet(false); }}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/25 hover:bg-black/40"
                aria-label="Close status"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Interactive hold-to-pause / tap-to-navigate stage */}
          <div
            className="relative flex flex-1 items-center justify-center overflow-hidden px-6"
            onPointerDown={handleHoldStart}
            onPointerUp={handleHoldEnd}
            onPointerLeave={() => setIsPaused(false)}
            onPointerCancel={() => setIsPaused(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            {viewerIndex > 0 && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={goPrev}
                className="absolute left-4 z-10 hidden h-10 w-10 items-center justify-center rounded-full bg-black/30 sm:flex"
                aria-label="Previous status"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            {viewerIndex < viewerGroup.length - 1 && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={advanceNext}
                className="absolute right-4 z-10 hidden h-10 w-10 items-center justify-center rounded-full bg-black/30 sm:flex"
                aria-label="Next status"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}

            {activeItem.type === 'text' ? (
              <p className="pointer-events-none max-w-xl text-center text-3xl font-semibold leading-snug text-balance">
                {activeItem.text}
              </p>
            ) : !activeMediaSrc ? (
              <div className="rounded-xl bg-white/10 px-6 py-8 text-center text-sm text-white/80">
                Media unavailable for this status.
              </div>
            ) : activeItem.type === 'video' ? (
              viewerVideoError ? (
                <div className="max-w-sm rounded-2xl bg-white/10 p-6 text-center text-sm text-white/90">
                  <p className="font-semibold">This video codec isn&apos;t supported inline by your browser.</p>
                  <p className="mt-1 text-xs text-white/75">Download the file to watch it with full sound in your media player.</p>
                  <a
                    href={activeMediaSrc}
                    download={activeItem.caption || 'status-video'}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#00a884] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Download className="h-4 w-4" /> Download video
                  </a>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    src={activeMediaSrc}
                    autoPlay
                    muted={isMuted}
                    loop
                    playsInline
                    onError={() => setViewerVideoError(true)}
                    className="pointer-events-none max-h-full max-w-full rounded-xl"
                  />
                  {needsSoundTap && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
                      onClick={handleToggleSound}
                      className="absolute bottom-6 z-20 inline-flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-xs font-semibold text-white shadow-lg ring-1 ring-white/25 hover:bg-black/90"
                    >
                      <Volume2 className="h-4 w-4 text-[#4ade80]" />
                      Tap for sound
                    </button>
                  )}
                </>
              )
            ) : (
              <img
                src={activeMediaSrc}
                alt={activeItem.caption || 'Status'}
                referrerPolicy="no-referrer"
                draggable={false}
                className="pointer-events-none max-h-full max-w-full rounded-xl object-contain"
              />
            )}
          </div>

          {activeItem.caption && (
            <p className={`px-6 py-2 text-center text-sm text-white/95 transition-opacity ${isPaused ? 'opacity-40' : 'opacity-100'}`}>
              {activeItem.caption}
            </p>
          )}

          {/* Viewers list drawer for status owner */}
          {showViewersSheet && activeItem.userId === currentUid && (
            <div className="fixed inset-x-0 bottom-0 z-[110] mx-auto max-h-[50vh] w-full max-w-md rounded-t-2xl bg-[#202c33] p-5 text-white shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Viewed by ({activeItem.viewerIds.length})</h3>
                <button type="button" onClick={() => setShowViewersSheet(false)} className="rounded-full p-1 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {activeItem.viewerIds.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#aebac1]">No views yet</p>
              ) : (
                <div className="wa-scroll max-h-60 space-y-2.5 overflow-y-auto">
                  {activeItem.viewerIds.map((vid) => {
                    const u = publicUsers[vid];
                    return (
                      <div key={vid} className="flex items-center gap-3">
                        <Avatar src={u?.photoURL} name={u?.displayName || 'Viewer'} size="sm" />
                        <span className="text-sm">{u?.displayName || 'Contact'}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Reply to status */}
          {activeItem.userId !== currentUid && (
            <form
              className={`mx-auto flex w-full max-w-md items-center gap-2 px-4 pb-6 pt-2 transition-opacity ${isPaused ? 'opacity-40' : 'opacity-100'}`}
              onSubmit={(e) => {
                e.preventDefault();
                if (!replyText.trim()) return;
                onReplyToStatus(activeItem, replyText.trim());
                setReplyText('');
                setViewerGroup(null);
              }}
            >
              <input
                type="text"
                value={replyText}
                onFocus={() => { replyFocusedRef.current = true; setIsPaused(true); }}
                onBlur={() => { replyFocusedRef.current = false; setIsPaused(false); }}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply to status..."
                className="flex-1 rounded-full bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/70 focus:outline-none"
              />
              <button type="submit" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884]">
                <Send className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
