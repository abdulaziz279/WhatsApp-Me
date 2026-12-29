import { useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  BellOff,
  CheckCheck,
  FileText,
  Image as ImageIcon,
  MapPin,
  MessageSquarePlus,
  Mic,
  Pin,
  Search,
  User as UserIcon,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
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
  onDismissNotifBanner?: () => void;
  onSelectChat: (chatId: string) => void;
  onOpenNewChat: () => void;
  onTogglePin: (chatId: string) => void;
  onToggleArchive: (chatId: string) => void;
  onToggleMute: (chatId: string) => void;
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
  onDismissNotifBanner,
  onSelectChat,
  onOpenNewChat,
}: ChatListSidebarProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');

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

  return (
    <aside className="flex h-full w-full flex-col border-r border-black/8 bg-white md:w-[340px] lg:w-[380px] shrink-0 dark:border-white/10 dark:bg-[#111b21]">
      {/* Header */}
      <header className="flex h-[60px] shrink-0 items-center justify-between px-4">
        <h1 className="text-xl font-bold tracking-tight text-[#111b21] dark:text-[#e9edef]">Chats</h1>
        <button
          type="button"
          onClick={onOpenNewChat}
          aria-label="New chat or group"
          title="New chat or group"
          className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
        >
          <MessageSquarePlus className="h-5 w-5" />
        </button>
      </header>

      {/* Notification permission prompt */}
      {showNotifBanner && onEnableNotifications && (
        <div className="mx-3 mb-2 flex items-center gap-2.5 rounded-xl bg-[#e7fce3] px-3 py-2 text-xs text-[#0b3b2c] dark:bg-[#0a332c] dark:text-[#d9fdd3]">
          <Bell className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
          <span className="min-w-0 flex-1 leading-snug">
            Get message alerts in your notification panel.
          </span>
          <button
            type="button"
            onClick={onEnableNotifications}
            className="shrink-0 rounded-full bg-[#008069] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
          >
            Enable
          </button>
          {onDismissNotifBanner && (
            <button
              type="button"
              onClick={onDismissNotifBanner}
              aria-label="Dismiss notification prompt"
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
      <div className="wa-scroll flex-1 overflow-y-auto">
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
              <button
                type="button"
                onClick={onOpenNewChat}
                className="mt-4 min-h-[40px] rounded-lg bg-[#008069] px-4 text-xs font-semibold text-white hover:bg-[#006d59]"
              >
                Start a chat
              </button>
            )}
          </div>
        ) : (
          filteredChats.map((chat) => {
            const info = getChatDisplayInfo(chat, currentUid, publicUsers);
            const selected = chat.id === selectedChatId;
            const liveTyping = typingMap[chat.id];
            const isPinned = pinnedIds.has(chat.id);
            const isMuted = mutedIds.has(chat.id);
            const unread = selected ? 0 : unreadCounts[chat.id] || 0;
            const lastDate = tsToDate(chat.lastMessageTime || chat.updatedAt);

            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className={`flex min-h-[70px] w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                  selected
                    ? 'bg-[#f0f2f5] dark:bg-[#2a3942]'
                    : 'hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]'
                }`}
              >
                <Avatar
                  src={info.photoURL}
                  name={info.title}
                  size="lg"
                  isOnline={info.isOnline && !info.isSelf}
                  isGroup={chat.type === 'group'}
                  hasDisappearing={chat.disappearingSeconds > 0}
                />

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
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
