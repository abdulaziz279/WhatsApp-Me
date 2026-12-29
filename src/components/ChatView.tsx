import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Clock,
  FileText,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Phone,
  Pin,
  Search,
  Send,
  Smile,
  User as UserIcon,
  Users,
  Video,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { MessageBubble } from './MessageBubble';
import type { ProfilePreviewTarget } from './ProfilePreviewModal';
import { VoiceRecorder } from './VoiceRecorder';
import { getChatDisplayInfo } from './ChatListSidebar';
import { formatDateDivider, formatLastSeen, tsToDate } from '../lib/mediaUtils';
import { WALLPAPERS, type Chat, type Message, type PublicUser } from '../types';

const EMOJI_SET = [
  '😀','😂','🥹','😍','🤩','😎','🥳','😊','🙏','👍','👎','❤️','🔥','🎉','✨','💯',
  '😮','😢','😭','😡','🤔','😴','🤝','👏','💪','🎯','⚡','🌟','💬','📷','🎧','📎',
  '✅','❌','⏰','📍','🚀','💡','🎁','☕','🍕','🌍','🏆','🙌','😅','🤗','😉','🫡',
];

interface ChatViewProps {
  chat: Chat;
  messages: Message[];
  publicUsers: Record<string, PublicUser>;
  typingLabel: string | null;
  currentUid: string;
  enterToSend: boolean;
  readReceiptsEnabled: boolean;
  uploadingPct: number | null;
  onBack: () => void;
  onOpenInfo: () => void;
  onStartCall: (type: 'audio' | 'video') => void;
  onSendText: (text: string, replyTo?: Message | null) => void;
  onEditMessage: (msg: Message, newText: string) => void;
  onSendFile: (file: File, caption?: string) => void;
  onSendVoice: (blob: Blob, durationSec: number, mime: string) => void;
  onSendLocation: () => void;
  onSendContact: (name: string, info: string) => void;
  onTypingChange: (mode: 'typing' | 'recording' | 'idle') => void;
  onReact: (msg: Message, emoji: string) => void;
  onStar: (msg: Message) => void;
  onPin: (msg: Message) => void;
  onUnpin: () => void;
  onForward: (msg: Message) => void;
  onDeleteForMe: (msg: Message) => void;
  onDeleteForEveryone: (msg: Message) => void;
  onOpenMedia: (src: string, type: 'image' | 'video', caption?: string, fileName?: string) => void;
  onToggleAdminOnlySend?: (onlyAdmins: boolean) => void;
  customWallpaperUrl?: string | null;
  onPreviewProfile?: (target: ProfilePreviewTarget) => void;
}

export function ChatView({
  chat,
  messages,
  publicUsers,
  typingLabel,
  currentUid,
  enterToSend,
  readReceiptsEnabled,
  uploadingPct,
  onBack,
  onOpenInfo,
  onStartCall,
  onSendText,
  onEditMessage,
  onSendFile,
  onSendVoice,
  onSendLocation,
  onSendContact,
  onTypingChange,
  onReact,
  onStar,
  onPin,
  onUnpin,
  onForward,
  onDeleteForMe,
  onDeleteForEveryone,
  onOpenMedia,
  onToggleAdminOnlySend,
  customWallpaperUrl,
  onPreviewProfile,
}: ChatViewProps) {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showContactDialog, setShowContactDialog] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [recording, setRecording] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  const info = useMemo(() => getChatDisplayInfo(chat, currentUid, publicUsers), [chat, currentUid, publicUsers]);
  const otherParticipantCount = chat.participantIds.filter((id) => id !== currentUid).length;
  const isGroup = chat.type === 'group';
  const isGroupAdmin = isGroup && (chat.createdBy === currentUid || chat.adminIds.includes(currentUid));
  const onlyAdminsSend = isGroup && !!chat.onlyAdminsSendMessages;
  const canSendMessages = !onlyAdminsSend || isGroupAdmin;
  const canPinMessages = !isGroup || isGroupAdmin;

  const wallpaperClass = useMemo(() => {
    const found = WALLPAPERS.find((w) => w.id === chat.wallpaper);
    return found ? found.className : 'chat-doodle-bg';
  }, [chat.wallpaper]);

  const visibleMessages = useMemo(() => {
    const nowMs = Date.now();
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if ((m.deletedFor || []).includes(currentUid)) return false;
      const exp = tsToDate(m.expiresAt);
      if (exp && exp.getTime() <= nowMs) return false;
      if (q && !(m.text || '').toLowerCase().includes(q) && !(m.fileName || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [messages, currentUid, searchQuery]);

  // Auto-scroll to bottom on new messages when near bottom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!showScrollBottom) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleMessages.length, showScrollBottom]);

  useEffect(() => {
    // Reset scroll & drafts when switching chats
    setReplyTo(null);
    setEditingMsg(null);
    setRecording(false);
    setShowAttach(false);
    setShowEmoji(false);
    setSearchOpen(false);
    setSearchQuery('');
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.id]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(dist > 260);
  };

  const handleTextChange = (val: string) => {
    setText(val);
    const now = Date.now();
    if (val.trim().length > 0) {
      if (now - lastTypingEmitRef.current > 2400) {
        lastTypingEmitRef.current = now;
        onTypingChange('typing');
      }
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        onTypingChange('idle');
      }, 3200);
    } else {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      onTypingChange('idle');
    }
  };

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (editingMsg) {
      onEditMessage(editingMsg, trimmed);
      setEditingMsg(null);
    } else {
      onSendText(trimmed, replyTo);
      setReplyTo(null);
    }
    setText('');
    setShowEmoji(false);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    onTypingChange('idle');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && enterToSend) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (!canSendMessages) return;
    const files = Array.from(e.dataTransfer.files || []);
    files.forEach((f) => onSendFile(f));
  };

  const subtitle = typingLabel
    ? typingLabel
    : chat.type === 'group'
    ? `${chat.participantIds.length} member${chat.participantIds.length === 1 ? '' : 's'}`
    : info.isSelf
    ? 'Message yourself'
    : info.otherUser?.showLastSeen === false
    ? info.isOnline ? 'online' : ''
    : formatLastSeen(tsToDate(info.otherUser?.lastSeen), info.isOnline);

  const groupedByDate = useMemo(() => {
    const items: Array<{ kind: 'date'; key: string; label: string } | { kind: 'msg'; msg: Message }> = [];
    let lastDay = '';
    for (const m of visibleMessages) {
      const d = tsToDate(m.createdAt) || (m._createdAtMs ? new Date(m._createdAtMs) : new Date());
      const dayKey = d.toDateString();
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        items.push({ kind: 'date', key: `d_${dayKey}`, label: formatDateDivider(d) });
      }
      items.push({ kind: 'msg', msg: m });
    }
    return items;
  }, [visibleMessages]);

  return (
    <section
      className="relative flex h-full min-w-0 flex-1 flex-col bg-[#efeae2] dark:bg-[#0b141a]"
      onDragOver={(e) => {
        e.preventDefault();
        if (canSendMessages) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Header */}
      <header className="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-black/8 bg-[#f0f2f5] px-2 sm:px-4 dark:border-white/10 dark:bg-[#202c33]">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 md:hidden dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() =>
                onPreviewProfile?.({
                  name: info.title,
                  photoURL: info.photoURL,
                  subtitle:
                    chat.type === 'group'
                      ? `${chat.participantIds.length} member${chat.participantIds.length === 1 ? '' : 's'}`
                      : info.otherUser?.about || undefined,
                })
              }
              aria-label={`View ${info.title}'s profile photo`}
              className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#008069]"
            >
              <Avatar
                src={info.photoURL}
                name={info.title}
                size="sm"
                isOnline={info.isOnline && !info.isSelf}
                isGroup={chat.type === 'group'}
                hasDisappearing={chat.disappearingSeconds > 0}
              />
            </button>
            <button
              type="button"
              onClick={onOpenInfo}
              className="min-w-0 flex-1 rounded-lg py-1 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
            >
              <div className="truncate text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                {info.title}
              </div>
              {subtitle && (
                <div className={`truncate text-xs ${typingLabel ? 'font-medium text-[#008069] dark:text-[#00a884]' : 'text-[#667781] dark:text-[#8696a0]'}`}>
                  {subtitle}
                </div>
              )}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {!info.isSelf && chat.type === 'direct' && (
            <>
              <button
                type="button"
                onClick={() => onStartCall('video')}
                aria-label="Video call"
                title="Video call"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              >
                <Video className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall('audio')}
                aria-label="Audio call"
                title="Audio call"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              >
                <Phone className="h-5 w-5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search in chat"
            title="Search in chat"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onOpenInfo}
            aria-label="Chat info"
            title="Chat info"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <Info className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Search in chat bar */}
      {searchOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-black/8 bg-white px-4 py-2 dark:border-white/10 dark:bg-[#111b21]">
          <Search className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages in this chat"
            className="flex-1 bg-transparent text-sm focus:outline-none dark:text-[#e9edef]"
          />
          <button
            type="button"
            onClick={() => { setSearchQuery(''); setSearchOpen(false); }}
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Pinned message bar */}
      {chat.pinnedMessageText && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 bg-white/95 px-4 py-2 text-xs backdrop-blur-sm dark:border-white/10 dark:bg-[#182229]/95">
          <button
            type="button"
            onClick={() => {
              if (chat.pinnedMessageId) {
                document.getElementById(`msg-${chat.pinnedMessageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <Pin className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
            <span className="truncate text-[#111b21] dark:text-[#e9edef]">{chat.pinnedMessageText}</span>
          </button>
          {canPinMessages && (
            <button
              type="button"
              onClick={onUnpin}
              aria-label="Unpin message"
              className="text-[#667781] hover:text-[#111b21] dark:text-[#8696a0] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Message stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        style={
          customWallpaperUrl
            ? {
                backgroundImage: `linear-gradient(rgba(11,20,26,0.18), rgba(11,20,26,0.18)), url("${customWallpaperUrl}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
        className={`wa-scroll relative flex-1 overflow-y-auto py-4 ${customWallpaperUrl ? '' : wallpaperClass}`}
      >
        {chat.disappearingSeconds > 0 && (
          <div className="mb-3 flex justify-center px-4">
            <div className="flex items-center gap-1.5 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#aebac1]">
              <Clock className="h-3.5 w-3.5 text-[#008069] dark:text-[#00a884]" />
              <span>Disappearing messages are turned on</span>
            </div>
          </div>
        )}

        {groupedByDate.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="max-w-xs rounded-xl bg-white/90 px-5 py-4 text-xs text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#aebac1]">
              {searchQuery
                ? 'No messages match your search.'
                : 'Send a message, voice note, photo, video, or any file to start the conversation.'}
            </div>
          </div>
        ) : (
          groupedByDate.map((item) =>
            item.kind === 'date' ? (
              <div key={item.key} className="my-3 flex justify-center">
                <span className="rounded-lg bg-white/90 px-3 py-1 text-[11px] font-medium text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#aebac1]">
                  {item.label}
                </span>
              </div>
            ) : (
              <MessageBubble
                key={item.msg.id}
                message={item.msg}
                isOwn={item.msg.senderId === currentUid}
                isGroup={chat.type === 'group'}
                currentUid={currentUid}
                otherParticipantCount={otherParticipantCount}
                readReceiptsEnabled={readReceiptsEnabled}
                canPin={canPinMessages}
                canReply={canSendMessages}
                onReply={(m) => { setEditingMsg(null); setReplyTo(m); }}
                onReact={onReact}
                onStar={onStar}
                onPin={onPin}
                onEdit={(m) => { setReplyTo(null); setEditingMsg(m); setText(m.text); }}
                onForward={onForward}
                onDeleteForMe={onDeleteForMe}
                onDeleteForEveryone={onDeleteForEveryone}
                onOpenMedia={onOpenMedia}
              />
            )
          )
        )}
      </div>

      {/* Scroll to bottom button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => {
            if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            setShowScrollBottom(false);
          }}
          aria-label="Scroll to latest message"
          className="absolute right-5 bottom-20 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-black/8 bg-white text-[#54656f] shadow-md hover:bg-[#f0f2f5] dark:border-white/10 dark:bg-[#202c33] dark:text-[#aebac1]"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      )}

      {/* Upload progress bar */}
      {uploadingPct !== null && (
        <div className="shrink-0 bg-[#f0f2f5] px-4 py-1.5 text-xs text-[#54656f] dark:bg-[#202c33] dark:text-[#aebac1]">
          <div className="mb-1 flex justify-between tabular-nums">
            <span>Uploading attachment...</span>
            <span>{uploadingPct}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full bg-[#008069] transition-all dark:bg-[#00a884]" style={{ width: `${uploadingPct}%` }} />
          </div>
        </div>
      )}

      {/* Reply / Edit preview strip */}
      {(replyTo || editingMsg) && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-black/8 bg-[#f0f2f5] px-4 py-2 dark:border-white/10 dark:bg-[#202c33]">
          <div className="min-w-0 flex-1 rounded-lg bg-white px-3 py-1.5 text-xs dark:bg-[#2a3942]">
            <div className="font-semibold text-[#008069] dark:text-[#00a884]">
              {editingMsg ? 'Editing message' : replyTo?.senderName}
            </div>
            <div className="truncate text-[#54656f] dark:text-[#aebac1]">
              {editingMsg ? editingMsg.text : (replyTo?.text || replyTo?.fileName || replyTo?.type)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setReplyTo(null); setEditingMsg(null); if (editingMsg) setText(''); }}
            aria-label="Cancel reply or edit"
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Emoji picker popover */}
      {showEmoji && (
        <div className="absolute bottom-[68px] left-3 z-30 grid w-72 grid-cols-8 gap-1 rounded-xl border border-black/10 bg-white p-2.5 shadow-lg dark:border-white/10 dark:bg-[#233138]">
          {EMOJI_SET.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => setText((t) => t + emoji)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-lg hover:bg-black/5 dark:hover:bg-white/10"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Attachment popover */}
      {showAttach && (
        <div className="absolute bottom-[68px] left-12 z-30 w-52 overflow-hidden rounded-xl border border-black/10 bg-white py-1.5 shadow-lg dark:border-white/10 dark:bg-[#233138]">
          <button
            type="button"
            onClick={() => { setShowAttach(false); mediaInputRef.current?.click(); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
          >
            <ImageIcon className="h-4 w-4 text-sky-600 dark:text-sky-400" /> Photos &amp; Videos
          </button>
          <button
            type="button"
            onClick={() => { setShowAttach(false); fileInputRef.current?.click(); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
          >
            <FileText className="h-4 w-4 text-indigo-600 dark:text-indigo-400" /> Document / Any File
          </button>
          <button
            type="button"
            onClick={() => { setShowAttach(false); onSendLocation(); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
          >
            <MapPin className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Location
          </button>
          <button
            type="button"
            onClick={() => { setShowAttach(false); setShowContactDialog(true); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
          >
            <UserIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" /> Contact Card
          </button>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          Array.from(e.target.files || []).forEach((f) => onSendFile(f));
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          Array.from(e.target.files || []).forEach((f) => onSendFile(f));
          e.target.value = '';
        }}
      />

      {/* In-chat Group Admin Messaging Toggle */}
      {isGroup && isGroupAdmin && onToggleAdminOnlySend && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-black/8 bg-[#e7fce3]/80 px-3.5 py-2 text-xs dark:border-white/10 dark:bg-[#0a332c]/80">
          <div className="flex min-w-0 items-center gap-2 text-[#111b21] dark:text-[#e9edef]">
            {onlyAdminsSend ? (
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
            ) : (
              <Users className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
            )}
            <span className="truncate font-medium">
              {onlyAdminsSend ? 'Only admins can send messages' : 'All members can send messages'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onToggleAdminOnlySend(!onlyAdminsSend)}
            className="shrink-0 rounded-full border border-[#008069]/30 bg-white px-3 py-1 text-[11px] font-semibold text-[#008069] transition-colors hover:bg-[#008069] hover:text-white dark:border-[#00a884]/40 dark:bg-[#202c33] dark:text-[#00a884] dark:hover:bg-[#00a884] dark:hover:text-[#111b21]"
          >
            {onlyAdminsSend ? 'Allow all members' : 'Only admins'}
          </button>
        </div>
      )}

      {/* Composer Footer */}
      {!canSendMessages ? (
        <footer className="pb-safe flex min-h-[56px] shrink-0 items-center justify-center gap-2 border-t border-black/8 bg-[#f0f2f5] px-4 py-3 text-center text-xs font-medium text-[#54656f] dark:border-white/10 dark:bg-[#202c33] dark:text-[#aebac1]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
          <span>
            Only <span className="font-semibold text-[#008069] dark:text-[#00a884]">admins</span> can send messages
          </span>
        </footer>
      ) : (
        <footer className="pb-safe flex shrink-0 items-end gap-2 bg-[#f0f2f5] px-2.5 py-2 sm:px-3 dark:bg-[#202c33]">
          {recording ? (
            <VoiceRecorder
              onSend={(blob, dur, mime) => {
                setRecording(false);
                onSendVoice(blob, dur, mime);
              }}
              onCancel={() => setRecording(false)}
              onRecordingState={(active) => onTypingChange(active ? 'recording' : 'idle')}
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => { setShowEmoji((v) => !v); setShowAttach(false); }}
                aria-label="Emoji"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              >
                <Smile className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => { setShowAttach((v) => !v); setShowEmoji(false); }}
                aria-label="Attach file"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              >
                <Paperclip className="h-5 w-5" />
              </button>

              <div className="flex min-h-[44px] flex-1 items-center rounded-xl bg-white px-3.5 py-1.5 dark:bg-[#2a3942]">
                <textarea
                  rows={1}
                  value={text}
                  onChange={(e) => handleTextChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Type a message"
                  className="max-h-28 w-full resize-none bg-transparent text-[15px] text-[#111b21] placeholder:text-[#667781] focus:outline-none dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
                />
              </div>

              {text.trim() ? (
                <button
                  type="button"
                  onClick={handleSubmit}
                  aria-label="Send message"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition-colors hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
                >
                  <Send className="h-5 w-5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setShowEmoji(false); setShowAttach(false); setRecording(true); }}
                  aria-label="Record voice note"
                  title="Record voice note"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                >
                  <Mic className="h-5 w-5" />
                </button>
              )}
            </>
          )}
        </footer>
      )}

      {/* Drag & drop overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-[#008069]/15 backdrop-blur-xs">
          <div className="rounded-2xl border-2 border-dashed border-[#008069] bg-white px-8 py-6 text-center shadow-lg dark:bg-[#202c33]">
            <Paperclip className="mx-auto mb-2 h-8 w-8 text-[#008069] dark:text-[#00a884]" />
            <p className="text-sm font-semibold">Drop any file to send</p>
            <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">Photos, videos, audio, or documents</p>
          </div>
        </div>
      )}

      {/* Share contact card modal */}
      {showContactDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-[#202c33]">
            <h3 className="text-base font-semibold">Share Contact Card</h3>
            <div className="mt-4 space-y-3">
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name"
                className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
              />
              <input
                type="text"
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="Phone number or email"
                className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowContactDialog(false)}
                className="rounded-lg px-4 py-2 text-sm hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (contactName.trim() && contactInfo.trim()) {
                    onSendContact(contactName.trim(), contactInfo.trim());
                    setContactName('');
                    setContactInfo('');
                    setShowContactDialog(false);
                  }
                }}
                className="rounded-lg bg-[#008069] px-4 py-2 text-sm font-medium text-white hover:bg-[#006d59]"
              >
                Share
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
