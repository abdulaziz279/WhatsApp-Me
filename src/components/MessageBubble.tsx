import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  MapPin,
  Pencil,
  Pin,
  Reply,
  Star,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { AudioPlayer } from './AudioPlayer';
import { getLocalBlob } from '../lib/offlineDb';
import { formatFileSize, formatMessageTime, tsToDate } from '../lib/mediaUtils';
import type { Message } from '../types';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  isGroup: boolean;
  currentUid: string;
  otherParticipantCount: number;
  readReceiptsEnabled: boolean;
  canPin?: boolean;
  canReply?: boolean;
  onReply: (msg: Message) => void;
  onReact: (msg: Message, emoji: string) => void;
  onStar: (msg: Message) => void;
  onPin: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onDeleteForMe: (msg: Message) => void;
  onDeleteForEveryone: (msg: Message) => void;
  onOpenMedia: (src: string, type: 'image' | 'video', caption?: string, fileName?: string) => void;
}

function renderFormattedText(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (/^https?:\/\/\S+$/.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#027eb5] underline break-all hover:opacity-80 dark:text-[#53bdeb]"
        >
          {part}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function MessageBubbleInner({
  message,
  isOwn,
  isGroup,
  currentUid,
  otherParticipantCount,
  readReceiptsEnabled,
  canPin = true,
  canReply = true,
  onReply,
  onReact,
  onStar,
  onPin,
  onEdit,
  onForward,
  onDeleteForMe,
  onDeleteForEveryone,
  onOpenMedia,
}: MessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [swipeDx, setSwipeDx] = useState(0);
  const swipeRef = useRef<{ startX: number; startY: number; active: boolean } | null>(null);

  useEffect(() => {
    let revoked = false;
    let objUrl: string | null = null;
    if (!message.fileUrl && !message.fileInlineData && message._localBlobId) {
      void getLocalBlob(message._localBlobId).then((blob) => {
        if (blob && !revoked) {
          objUrl = URL.createObjectURL(blob);
          setLocalUrl(objUrl);
        }
      });
    } else if (!message.fileUrl && !message.fileInlineData && message.id) {
      void getLocalBlob(`blob_${message.id}`).then((blob) => {
        if (blob && !revoked) {
          objUrl = URL.createObjectURL(blob);
          setLocalUrl(objUrl);
        }
      });
    }
    return () => {
      revoked = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [message.id, message.fileUrl, message.fileInlineData, message._localBlobId]);

  if (message.type === 'system') {
    return (
      <div className="my-2 flex justify-center">
        <div className="max-w-md rounded-lg bg-white/90 px-3 py-1.5 text-center text-xs text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#8696a0]">
          {message.text}
        </div>
      </div>
    );
  }

  const mediaSrc = (message.fileUrl || message.fileInlineData || localUrl || '').trim();
  const createdDate = tsToDate(message.createdAt) || (message._createdAtMs ? new Date(message._createdAtMs) : null);
  const isStarred = (message.starredBy || []).includes(currentUid);
  const isDeleted = !!message.deletedForEveryone;

  // Read receipt logic
  const othersRead = (message.readBy || []).filter((id) => id !== currentUid).length;
  const othersDelivered = (message.deliveredTo || []).filter((id) => id !== currentUid).length;
  const isAllRead = readReceiptsEnabled && otherParticipantCount > 0 && othersRead >= 1;
  const isDelivered = otherParticipantCount === 0 || othersDelivered >= 1 || isAllRead;

  const reactionEntries = Object.entries(message.reactions || {}).filter(([, emoji]) => !!emoji);
  const groupedReactions = reactionEntries.reduce<Record<string, number>>((acc, [, emoji]) => {
    acc[emoji] = (acc[emoji] || 0) + 1;
    return acc;
  }, {});

  const handleCopy = () => {
    if (message.text) void navigator.clipboard?.writeText(message.text);
    setMenuOpen(false);
  };

  const handleSwipeStart = (e: React.PointerEvent) => {
    if (isDeleted || !canReply || (e.pointerType === 'mouse' && e.button !== 0)) return;
    swipeRef.current = { startX: e.clientX, startY: e.clientY, active: false };
  };
  const handleSwipeMove = (e: React.PointerEvent) => {
    const s = swipeRef.current;
    if (!s) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (!s.active) {
      if (Math.abs(dy) > 10) {
        swipeRef.current = null;
        setSwipeDx(0);
        return;
      }
      if (dx > 10) s.active = true;
    }
    if (s.active) {
      setSwipeDx(Math.max(0, Math.min(72, dx)));
    }
  };
  const handleSwipeEnd = () => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (s?.active && swipeDx >= 46 && canReply) {
      onReply(message);
    }
    setSwipeDx(0);
  };

  return (
    <div
      id={`msg-${message.id}`}
      className={`group animate-msg-in relative my-1 flex ${isOwn ? 'justify-end' : 'justify-start'} px-3 sm:px-6 touch-pan-y`}
      onMouseLeave={() => { setMenuOpen(false); if (swipeDx > 0) handleSwipeEnd(); }}
      onPointerDown={handleSwipeStart}
      onPointerMove={handleSwipeMove}
      onPointerUp={handleSwipeEnd}
      onPointerCancel={handleSwipeEnd}
    >
      {swipeDx > 10 && (
        <div
          className="pointer-events-none absolute top-1/2 left-2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-[#008069]/15 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]"
          style={{ opacity: Math.min(1, swipeDx / 46) }}
        >
          <Reply className="h-4 w-4" />
        </div>
      )}
      <div
        style={
          swipeDx > 0
            ? { transform: `translateX(${swipeDx}px)`, transition: 'none' }
            : { transform: 'translateX(0px)', transition: 'transform 160ms ease-out' }
        }
        className={`relative max-w-[85%] rounded-lg px-2.5 pt-1.5 pb-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] sm:max-w-[68%] ${
          isOwn
            ? 'rounded-tr-none bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]'
            : 'rounded-tl-none bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]'
        }`}
      >
        {/* Quick hover menu trigger */}
        {!isDeleted && (
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Message options"
            className={`absolute top-1 right-1 z-10 flex h-6 w-6 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 ${
              isOwn
                ? 'bg-[#d9fdd3]/95 text-[#54656f] dark:bg-[#005c4b]/95 dark:text-[#aebac1]'
                : 'bg-white/95 text-[#54656f] dark:bg-[#202c33]/95 dark:text-[#aebac1]'
            }`}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        )}

        {/* Context dropdown menu */}
        {menuOpen && (
          <div
            className={`absolute top-8 z-30 w-48 overflow-hidden rounded-xl border border-black/10 bg-white py-1.5 shadow-lg dark:border-white/10 dark:bg-[#233138] ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            <div className="flex items-center justify-between border-b border-black/6 px-2 pb-1.5 mb-1 dark:border-white/10">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(message, emoji);
                    setMenuOpen(false);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-base hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {emoji}
                </button>
              ))}
            </div>
            {canReply && (
              <button type="button" onClick={() => { onReply(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
                <Reply className="h-3.5 w-3.5" /> Reply
              </button>
            )}
            {message.text && (
              <button type="button" onClick={handleCopy} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
                <Copy className="h-3.5 w-3.5" /> Copy text
              </button>
            )}
            <button type="button" onClick={() => { onStar(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
              <Star className="h-3.5 w-3.5" /> {isStarred ? 'Unstar' : 'Star message'}
            </button>
            {canPin && (
              <button type="button" onClick={() => { onPin(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
                <Pin className="h-3.5 w-3.5" /> Pin message
              </button>
            )}
            <button type="button" onClick={() => { onForward(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
              <Forward className="h-3.5 w-3.5" /> Forward
            </button>
            {isOwn && message.type === 'text' && (
              <button type="button" onClick={() => { onEdit(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10">
                <Pencil className="h-3.5 w-3.5" /> Edit message
              </button>
            )}
            <button type="button" onClick={() => { onDeleteForMe(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
              <Trash2 className="h-3.5 w-3.5" /> Delete for me
            </button>
            {isOwn && (
              <button type="button" onClick={() => { onDeleteForEveryone(message); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
                <Trash2 className="h-3.5 w-3.5" /> Delete for everyone
              </button>
            )}
          </div>
        )}

        {/* Group sender name */}
        {isGroup && !isOwn && (
          <div className="mb-0.5 text-xs font-semibold text-[#008069] dark:text-[#00a884]">
            {message.senderName}
          </div>
        )}

        {/* Forwarded label */}
        {!isDeleted && message.forwarded && (
          <div className="mb-0.5 flex items-center gap-1 text-[11px] italic text-[#54656f] dark:text-[#aebac1]">
            <Forward className="h-3 w-3" /> Forwarded
          </div>
        )}

        {/* Quoted Reply */}
        {!isDeleted && message.replyToText && (
          <div className="mb-1.5 rounded-md bg-black/5 px-2.5 py-1.5 text-xs dark:bg-black/20">
            <div className="font-semibold text-[#008069] dark:text-[#00a884]">
              {message.replyToSender || 'Message'}
            </div>
            <div className="truncate text-[#54656f] dark:text-[#aebac1]">
              {message.replyToText}
            </div>
          </div>
        )}

        {/* Message Body */}
        {isDeleted ? (
          <p className="pr-14 text-[13.5px] italic text-[#667781] dark:text-[#8696a0]">
            This message was deleted
          </p>
        ) : (
          <>
            {message.type === 'image' && (
              <div className="mb-1 overflow-hidden rounded-md">
                {mediaSrc ? (
                  <img
                    src={mediaSrc}
                    alt={message.text || message.fileName || 'Shared image'}
                    referrerPolicy="no-referrer"
                    onClick={() => onOpenMedia(mediaSrc, 'image', message.text, message.fileName)}
                    className="max-h-72 w-full cursor-pointer rounded-md object-cover transition-opacity hover:opacity-95"
                  />
                ) : (
                  <div className="flex h-36 w-56 items-center justify-center rounded-md bg-black/5 text-xs text-[#54656f] dark:bg-white/5 dark:text-[#aebac1]">
                    Image stored on sender device ({formatFileSize(message.fileSize)})
                  </div>
                )}
              </div>
            )}

            {message.type === 'video' && (
              <div className="mb-1 overflow-hidden rounded-md">
                {mediaSrc ? (
                  <video
                    src={mediaSrc}
                    controls
                    preload="metadata"
                    className="max-h-72 w-full rounded-md bg-black"
                  />
                ) : (
                  <div className="flex h-36 w-56 flex-col items-center justify-center gap-1 rounded-md bg-black/5 px-3 text-center text-xs text-[#54656f] dark:bg-white/5 dark:text-[#aebac1]">
                    <span>Video ({message.fileName || 'video.mp4'})</span>
                    <span className="tabular-nums">{formatFileSize(message.fileSize)}</span>
                  </div>
                )}
              </div>
            )}

            {message.type === 'audio' && (
              mediaSrc ? (
                <AudioPlayer
                  src={mediaSrc}
                  durationHint={message.audioDuration}
                  fileName={message.fileName}
                  isOwn={isOwn}
                />
              ) : (
                <div className="py-1 pr-12 text-xs text-[#54656f] dark:text-[#aebac1]">
                  Voice note ({formatFileSize(message.fileSize)}) — syncing...
                </div>
              )
            )}

            {message.type === 'file' && (
              <div className="mb-1 flex min-w-[210px] items-center gap-3 rounded-md bg-black/5 p-2.5 dark:bg-black/20">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#008069]/15 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{message.fileName || 'Document'}</div>
                  <div className="text-[11px] text-[#54656f] tabular-nums dark:text-[#aebac1]">
                    {formatFileSize(message.fileSize)} · {(message.fileMime || 'file').split('/').pop()?.toUpperCase()}
                  </div>
                </div>
                {mediaSrc && (
                  <a
                    href={mediaSrc}
                    download={message.fileName || 'document'}
                    aria-label="Download file"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}

            {message.type === 'location' && (
              <a
                href={`https://www.google.com/maps?q=${message.locationLat},${message.locationLng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-1 flex min-w-[220px] items-center gap-3 rounded-md bg-black/5 p-2.5 hover:bg-black/10 dark:bg-black/20 dark:hover:bg-black/30"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  <MapPin className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{message.locationLabel || 'Shared Location'}</div>
                  <div className="font-mono text-[11px] text-[#54656f] tabular-nums dark:text-[#aebac1]">
                    {message.locationLat?.toFixed(4)}, {message.locationLng?.toFixed(4)}
                  </div>
                </div>
              </a>
            )}

            {message.type === 'contact' && (
              <div className="mb-1 flex min-w-[210px] items-center gap-3 rounded-md bg-black/5 p-2.5 dark:bg-black/20">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069]/15 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
                  <UserIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{message.contactName || 'Contact'}</div>
                  <div className="truncate text-xs text-[#54656f] dark:text-[#aebac1]">{message.contactInfo}</div>
                </div>
              </div>
            )}

            {message.text && message.type !== 'location' && (
              <p className="whitespace-pre-wrap break-words pr-14 text-[14.2px] leading-[1.42]">
                {renderFormattedText(message.text)}
              </p>
            )}
          </>
        )}

        {/* Meta footer: disappearing timer, star, edited, time, ticks */}
        <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-[#667781] tabular-nums dark:text-[#aebac1]">
          {message.expiresAt && !isDeleted && (
            <span title="Disappearing message"><Clock className="h-2.5 w-2.5" /></span>
          )}
          {isStarred && !isDeleted && <Star className="h-2.5 w-2.5 fill-current" />}
          {message.edited && !isDeleted && <span className="text-[10px]">Edited</span>}
          <span>{formatMessageTime(createdDate)}</span>
          {isOwn && !isDeleted && (
            message._pending ? (
              <Clock className="h-3.5 w-3.5 text-[#667781] dark:text-[#8696a0]" aria-label="Pending offline" />
            ) : isAllRead ? (
              <CheckCheck className="h-4 w-4 text-[#53bdeb]" aria-label="Read" />
            ) : isDelivered ? (
              <CheckCheck className="h-4 w-4 text-[#667781] dark:text-[#8696a0]" aria-label="Delivered" />
            ) : (
              <Check className="h-3.5 w-3.5 text-[#667781] dark:text-[#8696a0]" aria-label="Sent" />
            )
          )}
        </div>

        {/* Reactions pill cluster below bubble */}
        {Object.keys(groupedReactions).length > 0 && !isDeleted && (
          <div className={`absolute -bottom-3 flex items-center gap-0.5 rounded-full border border-black/8 bg-white px-1.5 py-0.5 text-xs shadow-sm dark:border-white/10 dark:bg-[#233138] ${isOwn ? 'right-2' : 'left-2'}`}>
            {Object.entries(groupedReactions).map(([emoji, count]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact(message, emoji)}
                className="flex items-center gap-0.5 px-0.5 hover:scale-110 transition-transform"
              >
                <span>{emoji}</span>
                {count > 1 && <span className="text-[10px] text-[#54656f] tabular-nums dark:text-[#aebac1]">{count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export const MessageBubble = memo(MessageBubbleInner);
