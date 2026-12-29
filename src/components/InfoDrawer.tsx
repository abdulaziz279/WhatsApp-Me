import { useMemo, useState } from 'react';
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Clock,
  FileText,
  Image as ImageIcon,
  Pin,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { getChatDisplayInfo } from './ChatListSidebar';
import { formatFileSize } from '../lib/mediaUtils';
import {
  DISAPPEARING_LABELS,
  WALLPAPERS,
  type Chat,
  type DisappearingOption,
  type Message,
  type PublicUser,
  type UserProfile,
} from '../types';

interface InfoDrawerProps {
  chat: Chat;
  messages: Message[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  profile: UserProfile | null;
  onClose: () => void;
  onSetDisappearing: (seconds: DisappearingOption) => void;
  onSetWallpaper: (wallpaper: string) => void;
  onTogglePinChat: () => void;
  onToggleMuteChat: () => void;
  onToggleArchiveChat: () => void;
  onToggleBlockUser: (targetUid: string) => void;
  onClearChat: () => void;
  onDeleteChat: () => void;
  onAddGroupMember: (uid: string) => void;
  onRemoveGroupMember: (uid: string) => void;
  onToggleGroupAdmin: (uid: string) => void;
  onOpenMedia: (src: string, type: 'image' | 'video', caption?: string, fileName?: string) => void;
}

export function InfoDrawer({
  chat,
  messages,
  publicUsers,
  currentUid,
  profile,
  onClose,
  onSetDisappearing,
  onSetWallpaper,
  onTogglePinChat,
  onToggleMuteChat,
  onToggleArchiveChat,
  onToggleBlockUser,
  onClearChat,
  onDeleteChat,
  onAddGroupMember,
  onRemoveGroupMember,
  onToggleGroupAdmin,
  onOpenMedia,
}: InfoDrawerProps) {
  const [mediaTab, setMediaTab] = useState<'media' | 'docs'>('media');
  const [showAddMember, setShowAddMember] = useState(false);

  const info = useMemo(() => getChatDisplayInfo(chat, currentUid, publicUsers), [chat, currentUid, publicUsers]);
  const isAdmin = chat.adminIds.includes(currentUid);
  const canEditChatSettings = chat.type === 'direct' || isAdmin;
  const isPinned = (profile?.pinnedChats || []).includes(chat.id);
  const isMuted = (profile?.mutedChats || []).includes(chat.id);
  const isArchived = (profile?.archivedChats || []).includes(chat.id);
  const otherUid = info.otherUser?.uid;
  const isBlocked = otherUid ? (profile?.blockedUsers || []).includes(otherUid) : false;

  const mediaItems = useMemo(
    () => messages.filter((m) => !m.deletedForEveryone && (m.type === 'image' || m.type === 'video') && (m.fileUrl || m.fileInlineData)),
    [messages]
  );
  const docItems = useMemo(
    () => messages.filter((m) => !m.deletedForEveryone && m.type === 'file'),
    [messages]
  );

  const availableUsersToAdd = useMemo(
    () => Object.values(publicUsers).filter((u) => !chat.participantIds.includes(u.uid)),
    [publicUsers, chat.participantIds]
  );

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[360px] flex-col border-l border-black/8 bg-[#f0f2f5] shadow-xl lg:static lg:shadow-none dark:border-white/10 dark:bg-[#111b21]">
      <header className="flex h-[60px] shrink-0 items-center gap-3 bg-[#f0f2f5] px-4 dark:bg-[#202c33]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat info"
          className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>
        <h2 className="text-[15px] font-semibold">
          {chat.type === 'group' ? 'Group info' : 'Contact info'}
        </h2>
      </header>

      <div className="wa-scroll flex-1 space-y-2.5 overflow-y-auto pb-8">
        {/* Identity Card */}
        <div className="flex flex-col items-center bg-white px-6 py-6 text-center dark:bg-[#111b21]">
          <Avatar src={info.photoURL} name={info.title} size="xl" isGroup={chat.type === 'group'} />
          <h3 className="mt-4 text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">{info.title}</h3>
          <p className="mt-1 text-sm text-[#54656f] dark:text-[#8696a0]">
            {chat.type === 'group'
              ? chat.description || `${chat.participantIds.length} members`
              : info.isSelf
              ? 'Your personal space for notes and files'
              : info.otherUser?.about || 'Hey there! I am using WhatsApp Me.'}
          </p>
        </div>

        {/* Disappearing messages & Wallpaper */}
        <div className="bg-white px-5 py-4 dark:bg-[#111b21]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-sm font-medium">
              <Clock className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
              Disappearing messages
            </div>
            <select
              disabled={!canEditChatSettings}
              value={chat.disappearingSeconds}
              onChange={(e) => onSetDisappearing(Number(e.target.value) as DisappearingOption)}
              className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1 text-xs focus:border-[#008069] focus:outline-none disabled:opacity-50 dark:border-white/15 dark:bg-[#202c33]"
            >
              {([0, 86400, 604800, 7776000] as DisappearingOption[]).map((sec) => (
                <option key={sec} value={sec}>
                  {DISAPPEARING_LABELS[sec]}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4">
            <div className="mb-2 text-xs font-medium text-[#54656f] dark:text-[#8696a0]">Chat wallpaper</div>
            <div className="grid grid-cols-5 gap-2">
              {WALLPAPERS.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  disabled={!canEditChatSettings}
                  onClick={() => onSetWallpaper(wp.id)}
                  title={wp.label}
                  className={`h-9 rounded-lg border transition-all ${wp.className} ${
                    (chat.wallpaper || 'doodle') === wp.id
                      ? 'border-2 border-[#008069] dark:border-[#00a884]'
                      : 'border-black/15 dark:border-white/15'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Media & Documents */}
        <div className="bg-white px-5 py-4 dark:bg-[#111b21]">
          <div className="flex items-center gap-4 border-b border-black/8 pb-2 text-xs font-medium dark:border-white/10">
            <button
              type="button"
              onClick={() => setMediaTab('media')}
              className={`flex items-center gap-1.5 pb-1 ${mediaTab === 'media' ? 'border-b-2 border-[#008069] text-[#008069] dark:border-[#00a884] dark:text-[#00a884]' : 'text-[#54656f] dark:text-[#8696a0]'}`}
            >
              <ImageIcon className="h-3.5 w-3.5" /> Media ({mediaItems.length})
            </button>
            <button
              type="button"
              onClick={() => setMediaTab('docs')}
              className={`flex items-center gap-1.5 pb-1 ${mediaTab === 'docs' ? 'border-b-2 border-[#008069] text-[#008069] dark:border-[#00a884] dark:text-[#00a884]' : 'text-[#54656f] dark:text-[#8696a0]'}`}
            >
              <FileText className="h-3.5 w-3.5" /> Docs ({docItems.length})
            </button>
          </div>

          {mediaTab === 'media' ? (
            mediaItems.length === 0 ? (
              <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">No shared photos or videos yet</p>
            ) : (
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {mediaItems.slice(-12).reverse().map((m) => {
                  const src = (m.fileUrl || m.fileInlineData || '').trim();
                  if (!src) return null;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMedia(src, m.type === 'video' ? 'video' : 'image', m.text, m.fileName)}
                      className="aspect-square overflow-hidden rounded-md bg-black/5 dark:bg-white/5"
                    >
                      {m.type === 'video' ? (
                        <video src={src} className="h-full w-full object-cover" />
                      ) : (
                        <img src={src} alt={m.fileName || 'Shared'} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                      )}
                    </button>
                  );
                })}
              </div>
            )
          ) : docItems.length === 0 ? (
            <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">No shared documents yet</p>
          ) : (
            <div className="mt-3 space-y-2">
              {docItems.slice(-10).reverse().map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium">{m.fileName || 'Document'}</span>
                  <span className="shrink-0 text-[#667781] tabular-nums dark:text-[#8696a0]">{formatFileSize(m.fileSize)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Group members */}
        {chat.type === 'group' && (
          <div className="bg-white px-5 py-4 dark:bg-[#111b21]">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-[#54656f] dark:text-[#8696a0]">
                {chat.participantIds.length} Members
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#008069] dark:text-[#00a884]"
                >
                  <UserPlus className="h-3.5 w-3.5" /> Add
                </button>
              )}
            </div>

            {showAddMember && isAdmin && (
              <div className="mb-3 space-y-1.5 rounded-lg bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
                {availableUsersToAdd.length === 0 ? (
                  <p className="px-2 py-1 text-xs text-[#667781] dark:text-[#8696a0]">No other contacts to add</p>
                ) : (
                  availableUsersToAdd.map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => { onAddGroupMember(u.uid); setShowAddMember(false); }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Avatar src={u.photoURL} name={u.displayName} size="xs" />
                      <span className="truncate font-medium">{u.displayName}</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {chat.participantIds.map((uid) => {
                const u = publicUsers[uid];
                const memberIsAdmin = chat.adminIds.includes(uid);
                const label = uid === currentUid ? 'You' : (u?.displayName || 'Member');
                return (
                  <div key={uid} className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar src={u?.photoURL} name={label} size="sm" isOnline={!!u?.isOnline && uid !== currentUid} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{label}</div>
                        {memberIsAdmin && (
                          <div className="text-[11px] text-[#008069] dark:text-[#00a884]">Group admin</div>
                        )}
                      </div>
                    </div>
                    {isAdmin && uid !== currentUid && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleGroupAdmin(uid)}
                          title={memberIsAdmin ? 'Dismiss admin' : 'Make admin'}
                          className="rounded p-1.5 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveGroupMember(uid)}
                          title="Remove member"
                          className="rounded p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Chat actions */}
        <div className="bg-white py-1.5 dark:bg-[#111b21]">
          <button type="button" onClick={onTogglePinChat} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5">
            <Pin className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" />
            {isPinned ? 'Unpin chat' : 'Pin chat'}
          </button>
          <button type="button" onClick={onToggleMuteChat} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5">
            {isMuted ? <Bell className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" /> : <BellOff className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" />}
            {isMuted ? 'Unmute notifications' : 'Mute notifications'}
          </button>
          <button type="button" onClick={onToggleArchiveChat} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5">
            <Archive className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" />
            {isArchived ? 'Unarchive chat' : 'Archive chat'}
          </button>
          {otherUid && (
            <button type="button" onClick={() => onToggleBlockUser(otherUid)} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
              <Ban className="h-4 w-4" />
              {isBlocked ? `Unblock ${info.title}` : `Block ${info.title}`}
            </button>
          )}
          <button type="button" onClick={onClearChat} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
            <Trash2 className="h-4 w-4" /> Clear messages
          </button>
          {canEditChatSettings && (
            <button type="button" onClick={onDeleteChat} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
              <Trash2 className="h-4 w-4" /> Delete chat
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
