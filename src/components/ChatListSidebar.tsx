import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  BellOff,
  CheckCheck,
  Contact2,
  FileText,
  Image as ImageIcon,
  MapPin,
  MessageSquarePlus,
  Mic,
  Pin,
  Reply,
  Search,
  Trash2,
  User as UserIcon,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import type { ProfilePreviewTarget } from './ProfilePreviewModal';
import { formatChatListTime, tsToDate } from '../lib/mediaUtils';
import type { Chat, ChatFilter, PublicUser, UserProfile } from '../types';

interface ChatListSidebarProps {
  chats: Chat[];
  publicUsers: Record<string, PublicUser>;
  typingMap: Record<string, string>; // chatId -> "typing..." | "recording audio..."
  unreadCounts: Record<string, number>;
  currentUid: string;
  profile: UserProfile | null;
  selectedChatId: string | null;
  isOnline: boolean;
  pendingOutboxCount: number;
  showNotifBanner?: boolean;
  onEnableNotifications?: () => void;
  onOpenPermissions?: () => void;
  onDismissNotifBanner?: () => void;
  onSelectChat: (chatId: string) => void;
  onOpenNewChat: (mode?: 'direct' | 'device' | 'group' | 'broadcast') => void;
  onTogglePin: (chatId: string) => void;
  onToggleArchive: (chatId: string) => void;
  onToggleMute: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onPreviewProfile: (target: ProfilePreviewTarget) => void;
}

export function getChatDisplayInfo(
  chat: Chat,
  currentUid: string,
  publicUsers: Record<string, PublicUser>
) {
  if (chat.type === 'group') {
    return {
      title: chat.name || 'Group chat',
      photoURL: chat.photoURL || '',
      isOnline: false,
      isSelf: false,
      otherUser: null as PublicUser | null,
    };
  }
  const otherUid = chat.participantIds.find((id) => id !== currentUid);
  if (!otherUid) {
    return {
      title: 'Saved Messages',
      photoURL: '',
      isOnline: true,
      isSelf: true,
      otherUser: null as PublicUser | null,
    };
  }
  const other = publicUsers[otherUid] || null;
  return {
    title: other?.displayName || 'Contact',
    photoURL: other?.photoURL || '',
    isOnline: !!other?.isOnline,
    isSelf: false,
    otherUser: other,
  };
}

function renderLastTypeIcon(type?: string) {
  switch (type) {
    case 'image': return <ImageIcon className="h-3.5 w-3.5 shrink-0" />;
    case 'video': return <Video className="h-3.5 w-3.5 shrink-0" />;
    case 'audio': return <Mic className="h-3.5 w-3.5 shrink-0" />;
    case 'file': return <FileText className="h-3.5 w-3.5 shrink-0" />;
    case 'location': return <MapPin className="h-3.5 w-3.5 shrink-0" />;
    case 'contact': return <UserIcon className="h-3.5 w-3.5 shrink-0" />;
    default: return null;
  }
}

export function ChatListSidebar({
  chats,
  publicUsers,
  typingMap,
  unreadCounts,
  currentUid,
  profile,
  selectedChatId,
  isOnline,
  pendingOutboxCount,
  showNotifBanner,
  onEnableNotifications,
  onOpenPermissions,
  onDismissNotifBanner,
  onSelectChat,
  onOpenNewChat,
  onTogglePin,
  onToggleArchive,
  onToggleMute,
  onDeleteChat,
  onPreviewProfile,
}: ChatListSidebarProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [actionChat, setActionChat] = useState<Chat | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Swipe & long-press state per row
  const [swipeState, setSwipeState] = useState<{ id: string; dx: number } | null>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    dx: number;
    dragging: boolean;
    longPressFired: boolean;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const archivedIds = useMemo(() => new Set(profile?.archivedChats || []), [profile?.archivedChats]);
  const pinnedIds = useMemo(() => new Set(profile?.pinnedChats || []), [profile?.pinnedChats]);
  const mutedIds = useMemo(() => new Set(profile?.mutedChats || []), [profile?.mutedChats]);

  const unreadChatsCount = useMemo(
    () => chats.filter((c) => !archivedIds.has(c.id) && (unreadCounts[c.id] || 0) > 0).length,
    [chats, archivedIds, unreadCounts]
  );

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = chats.filter((chat) => {
      const isArchived = archivedIds.has(chat.id);
      if (filter === 'archived') return isArchived;
      if (isArchived) return false;
      if (filter === 'unread' && (unreadCounts[chat.id] || 0) === 0) return false;
      if (filter === 'groups' && chat.type !== 'group') return false;
      if (q) {
        const info = getChatDisplayInfo(chat, currentUid, publicUsers);
        return (
          info.title.toLowerCase().includes(q) ||
          (chat.lastMessageText || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return list.sort((a, b) => {
      const ap = pinnedIds.has(a.id) ? 1 : 0;
      const bp = pinnedIds.has(b.id) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      const at = tsToDate(a.lastMessageTime || a.updatedAt)?.getTime() || 0;
      const bt = tsToDate(b.lastMessageTime || b.updatedAt)?.getTime() || 0;
      return bt - at;
    });
  }, [chats, search, filter, archivedIds, pinnedIds, unreadCounts, currentUid, publicUsers]);

  const archivedCount = archivedIds.size;

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = (chat: Chat, e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    suppressClickRef.current = false;
    dragRef.current = {
      id: chat.id,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dragging: false,
      longPressFired: false,
    };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      if (dragRef.current && dragRef.current.id === chat.id && !dragRef.current.dragging) {
        dragRef.current.longPressFired = true;
        suppressClickRef.current = true;
        setConfirmDelete(false);
        setActionChat(chat);
        try {
          navigator.vibrate?.(30);
        } catch {
          // ignore
        }
      }
    }, 500);
  };

  const handlePointerMove = (chat: Chat, e: React.PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.id !== chat.id) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.dragging) {
      if (Math.abs(dy) > 12) {
        clearLongPress();
        dragRef.current = null;
        setSwipeState(null);
        return;
      }
      if (Math.abs(dx) > 12) {
        state.dragging = true;
        clearLongPress();
      }
    }
    if (state.dragging) {
      const clamped = Math.max(-105, Math.min(105, dx));
      state.dx = clamped;
      setSwipeState({ id: chat.id, dx: clamped });
    }
  };

  const handlePointerUpOrCancel = (chat: Chat) => {
    clearLongPress();
    const state = dragRef.current;
    dragRef.current = null;
    if (!state || state.id !== chat.id) {
      setSwipeState(null);
      return;
    }
    if (state.dragging) {
      suppressClickRef.current = true;
      if (state.dx <= -68) {
        // Swipe left -> archive / unarchive
        onToggleArchive(chat.id);
      } else if (state.dx >= 68) {
        // Swipe right -> open chat to reply immediately
        onSelectChat(chat.id);
      }
    }
    setSwipeState(null);
  };

  const actionInfo = actionChat ? getChatDisplayInfo(actionChat, currentUid, publicUsers) : null;
  const actionIsArchived = actionChat ? archivedIds.has(actionChat.id) : false;
  const actionIsPinned = actionChat ? pinnedIds.has(actionChat.id) : false;
  const actionIsMuted = actionChat ? mutedIds.has(actionChat.id) : false;
  const actionCanDelete =
    !!actionChat &&
    (actionChat.type === 'direct' ||
      actionChat.createdBy === currentUid ||
      actionChat.adminIds.includes(currentUid));

  return (
    <aside className="flex h-full w-full flex-col border-r border-black/8 bg-white md:w-[340px] lg:w-[380px] shrink-0 dark:border-white/10 dark:bg-[#111b21]">
      {/* Header */}
      <header className="flex h-[60px] shrink-0 items-center justify-between px-4">
        <h1 className="text-xl font-bold tracking-tight text-[#111b21] dark:text-[#e9edef]">Chats</h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenNewChat('device')}
            aria-label="Device and Gmail contacts"
            title="SIM & Gmail contacts"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <Contact2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenNewChat('direct')}
            aria-label="New chat or group"
            title="New chat or group"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <MessageSquarePlus className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Device permissions prompt (mic, camera, notifications) */}
      {showNotifBanner && (onOpenPermissions || onEnableNotifications) && (
        <div className="mx-3 mb-2 flex items-center gap-2.5 rounded-xl bg-[#e7fce3] px-3 py-2 text-xs text-[#0b3b2c] dark:bg-[#0a332c] dark:text-[#d9fdd3]">
          <Bell className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
          <span className="min-w-0 flex-1 leading-snug">
            Allow mic, camera &amp; notification panel access.
          </span>
          <button
            type="button"
            onClick={onOpenPermissions || onEnableNotifications}
            className="shrink-0 rounded-full bg-[#008069] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
          >
            Allow
          </button>
          {onDismissNotifBanner && (
            <button
              type="button"
              onClick={onDismissNotifBanner}
              aria-label="Dismiss permission prompt"
              className="shrink-0 text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Offline banner */}
      {(!isOnline || pendingOutboxCount > 0) && (
        <div className="mx-3 mb-2 flex items-center gap-2.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {!isOnline
              ? pendingOutboxCount > 0
                ? `Offline · ${pendingOutboxCount} message${pendingOutboxCount === 1 ? '' : 's'} queued`
                : 'Offline mode · Using cached chats'
              : `Syncing ${pendingOutboxCount} queued message${pendingOutboxCount === 1 ? '' : 's'}...`}
          </span>
        </div>
      )}

      {/* Search bar */}
      <div className="px-3 pb-2">
        <div className="flex h-9 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 dark:bg-[#202c33]">
          <Search className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#8696a0]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search or start new chat"
            className="w-full bg-transparent text-sm text-[#111b21] placeholder:text-[#667781] focus:outline-none dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="text-[#54656f] hover:text-[#111b21] dark:text-[#8696a0] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-3 pb-2">
        {(['all', 'unread', 'groups', 'archived'] as ChatFilter[]).map((tab) => {
          const active = filter === tab;
          const label =
            tab === 'all'
              ? 'All'
              : tab === 'unread'
              ? `Unread${unreadChatsCount ? ` (${unreadChatsCount})` : ''}`
              : tab === 'groups'
              ? 'Groups'
              : `Archived${archivedCount ? ` (${archivedCount})` : ''}`;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-[32px] rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]'
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e5e8eb] dark:bg-[#202c33] dark:text-[#aebac1] dark:hover:bg-[#2a3942]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Chat rows */}
      <div className="wa-scroll flex-1 overflow-y-auto overflow-x-hidden">
        {filteredChats.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f2f5] text-[#54656f] dark:bg-[#202c33] dark:text-[#8696a0]">
              {filter === 'archived' ? <Archive className="h-5 w-5" /> : <MessageSquarePlus className="h-5 w-5" />}
            </div>
            <p className="text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
              {search
                ? 'No matching chats'
                : filter === 'unread'
                ? 'No unread messages'
                : filter === 'archived'
                ? 'No archived chats'
                : 'No conversations yet'}
            </p>
            {!search && filter === 'all' && (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => onOpenNewChat('device')}
                  className="min-h-[40px] rounded-lg border border-[#008069]/30 px-3.5 text-xs font-semibold text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                >
                  Sync contacts
                </button>
                <button
                  type="button"
                  onClick={() => onOpenNewChat('direct')}
                  className="min-h-[40px] rounded-lg bg-[#008069] px-4 text-xs font-semibold text-white hover:bg-[#006d59]"
                >
                  Start a chat
                </button>
              </div>
            )}
          </div>
        ) : (
          filteredChats.map((chat) => {
            const info = getChatDisplayInfo(chat, currentUid, publicUsers);
            const selected = chat.id === selectedChatId;
            const liveTyping = typingMap[chat.id];
            const isPinned = pinnedIds.has(chat.id);
            const isMuted = mutedIds.has(chat.id);
            const isArchived = archivedIds.has(chat.id);
            const unread = selected ? 0 : unreadCounts[chat.id] || 0;
            const lastDate = tsToDate(chat.lastMessageTime || chat.updatedAt);
            const dx = swipeState?.id === chat.id ? swipeState.dx : 0;

            return (
              <div key={chat.id} className="relative overflow-hidden select-none">
                {/* Swipe reveal action backgrounds */}
                {dx > 6 && (
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex w-full items-center bg-[#008069] pl-5 text-white">
                    <Reply className="h-5 w-5" />
                    <span className="ml-2 text-xs font-semibold">Reply</span>
                  </div>
                )}
                {dx < -6 && (
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex w-full items-center justify-end bg-[#008069] pr-5 text-white">
                    <span className="mr-2 text-xs font-semibold">
                      {isArchived ? 'Unarchive' : 'Archive'}
                    </span>
                    <Archive className="h-5 w-5" />
                  </div>
                )}

                <div
                  role="button"
                  tabIndex={0}
                  onPointerDown={(e) => handlePointerDown(chat, e)}
                  onPointerMove={(e) => handlePointerMove(chat, e)}
                  onPointerUp={() => handlePointerUpOrCancel(chat)}
                  onPointerCancel={() => handlePointerUpOrCancel(chat)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setConfirmDelete(false);
                    setActionChat(chat);
                  }}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    onSelectChat(chat.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectChat(chat.id);
                    }
                  }}
                  style={
                    dx !== 0
                      ? { transform: `translateX(${dx}px)`, transition: 'none' }
                      : { transform: 'translateX(0px)', transition: 'transform 180ms ease-out' }
                  }
                  className={`relative flex min-h-[70px] w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors touch-pan-y ${
                    selected
                      ? 'bg-[#f0f2f5] dark:bg-[#2a3942]'
                      : 'bg-white hover:bg-[#f5f6f6] dark:bg-[#111b21] dark:hover:bg-[#202c33]'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={`View ${info.title}'s profile photo`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreviewProfile({
                        name: info.title,
                        photoURL: info.photoURL,
                        subtitle:
                          chat.type === 'group'
                            ? `${chat.participantIds.length} member${chat.participantIds.length === 1 ? '' : 's'}`
                            : info.otherUser?.about || (info.isSelf ? 'Saved Messages' : undefined),
                      });
                    }}
                    className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#008069]"
                  >
                    <Avatar
                      src={info.photoURL}
                      name={info.title}
                      size="lg"
                      isOnline={info.isOnline && !info.isSelf}
                      isGroup={chat.type === 'group'}
                      hasDisappearing={chat.disappearingSeconds > 0}
                    />
                  </button>

                  <div className="min-w-0 flex-1 border-b border-black/6 pb-2.5 dark:border-white/6">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-[15px] text-[#111b21] dark:text-[#e9edef] ${
                          unread > 0 ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {info.title}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] tabular-nums ${
                          unread > 0
                            ? 'font-semibold text-[#00a884]'
                            : 'text-[#667781] dark:text-[#8696a0]'
                        }`}
                      >
                        {formatChatListTime(lastDate)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <div
                        className={`flex min-w-0 items-center gap-1 text-[13px] ${
                          unread > 0
                            ? 'font-medium text-[#111b21] dark:text-[#e9edef]'
                            : 'text-[#54656f] dark:text-[#8696a0]'
                        }`}
                      >
                        {liveTyping ? (
                          <span className="truncate font-medium text-[#008069] dark:text-[#00a884]">
                            {liveTyping}
                          </span>
                        ) : (
                          <>
                            {chat.lastMessageSenderId === currentUid && chat.lastMessageType && chat.lastMessageType !== 'system' && (
                              <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#53bdeb]" />
                            )}
                            {renderLastTypeIcon(chat.lastMessageType)}
                            <span className="truncate">
                              {chat.lastMessageText || (info.isSelf ? 'Message yourself' : 'Tap to start chatting')}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 text-[#8696a0]">
                        {isMuted && <BellOff className="h-3.5 w-3.5" />}
                        {isPinned && <Pin className="h-3.5 w-3.5" />}
                        {unread > 0 && (
                          <span
                            aria-label={`${unread} unread message${unread === 1 ? '' : 's'}`}
                            className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#25d366] px-1.5 text-[11px] font-bold leading-none text-white tabular-nums dark:bg-[#00a884] dark:text-[#111b21]"
                          >
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Long-press / context menu action modal (WhatsApp-style Delete chat) */}
      {actionChat && actionInfo && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => { setActionChat(null); setConfirmDelete(false); }}
        >
          <div
            className="w-full max-w-xs overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-[#202c33]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-black/8 px-4 py-3.5 dark:border-white/10">
              <Avatar
                src={actionInfo.photoURL}
                name={actionInfo.title}
                size="sm"
                isGroup={actionChat.type === 'group'}
              />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
                  {actionInfo.title}
                </h3>
                <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                  Chat options
                </p>
              </div>
            </div>

            {confirmDelete ? (
              <div className="p-5">
                <p className="text-sm text-[#111b21] dark:text-[#e9edef]">
                  Delete {actionChat.type === 'group' ? 'group' : 'chat'} with{' '}
                  <span className="font-semibold">{actionInfo.title}</span>?
                </p>
                <p className="mt-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
                  This removes the conversation permanently.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = actionChat.id;
                      setActionChat(null);
                      setConfirmDelete(false);
                      onDeleteChat(targetId);
                    }}
                    className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-1.5">
                <button
                  type="button"
                  onClick={() => { onTogglePin(actionChat.id); setActionChat(null); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Pin className="h-4 w-4 text-[#54656f] dark:text-[#aebac1]" />
                  {actionIsPinned ? 'Unpin chat' : 'Pin chat'}
                </button>
                <button
                  type="button"
                  onClick={() => { onToggleMute(actionChat.id); setActionChat(null); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
                >
                  {actionIsMuted ? (
                    <Bell className="h-4 w-4 text-[#54656f] dark:text-[#aebac1]" />
                  ) : (
                    <BellOff className="h-4 w-4 text-[#54656f] dark:text-[#aebac1]" />
                  )}
                  {actionIsMuted ? 'Unmute notifications' : 'Mute notifications'}
                </button>
                <button
                  type="button"
                  onClick={() => { onToggleArchive(actionChat.id); setActionChat(null); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Archive className="h-4 w-4 text-[#54656f] dark:text-[#aebac1]" />
                  {actionIsArchived ? 'Unarchive chat' : 'Archive chat'}
                </button>
                {actionCanDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete {actionChat.type === 'group' ? 'group' : 'chat'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
