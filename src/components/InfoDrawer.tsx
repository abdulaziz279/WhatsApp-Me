import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Camera,
  Check,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  Link2,
  LogOut,
  Mail,
  MessageSquareText,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { getChatDisplayInfo } from './ChatListSidebar';
import type { ProfilePreviewTarget } from './ProfilePreviewModal';
import { buildGroupInviteUrl } from '../lib/countries';
import {
  blobToDataURL,
  compressImageBlob,
  formatFileSize,
  uploadMediaWithFallback,
} from '../lib/mediaUtils';
import {
  DISAPPEARING_LABELS,
  LIMITS,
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
  onExitGroup: () => void;
  onUpdateGroupInfo: (patch: { name?: string; description?: string; photoURL?: string }) => Promise<void>;
  onUpdateGroupPermissions: (patch: {
    onlyAdminsEditInfo?: boolean;
    onlyAdminsSendMessages?: boolean;
    onlyAdminsAddMembers?: boolean;
  }) => Promise<void>;
  onGenerateGroupInvite: (reset?: boolean) => Promise<string | null>;
  onAddGroupMember: (uid: string) => void;
  onRemoveGroupMember: (uid: string) => void;
  onToggleGroupAdmin: (uid: string) => void;
  onOpenMedia: (src: string, type: 'image' | 'video', caption?: string, fileName?: string) => void;
  customWallpaperUrl?: string | null;
  onPickCustomWallpaper?: (file: File) => void;
  onRemoveCustomWallpaper?: () => void;
  onPreviewProfile?: (target: ProfilePreviewTarget) => void;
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
  onExitGroup,
  onUpdateGroupInfo,
  onUpdateGroupPermissions,
  onGenerateGroupInvite,
  onAddGroupMember,
  onRemoveGroupMember,
  onToggleGroupAdmin,
  onOpenMedia,
  customWallpaperUrl,
  onPickCustomWallpaper,
  onRemoveCustomWallpaper,
  onPreviewProfile,
}: InfoDrawerProps) {
  const [mediaTab, setMediaTab] = useState<'media' | 'docs'>('media');
  const [showAddMember, setShowAddMember] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [showInvitePanel, setShowInvitePanel] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [showPermissions, setShowPermissions] = useState(false);

  // Editable group identity state
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(chat.name || '');
  const [editingDesc, setEditingDesc] = useState(false);
  const [draftDesc, setDraftDesc] = useState(chat.description || '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const groupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  const info = useMemo(() => getChatDisplayInfo(chat, currentUid, publicUsers), [chat, currentUid, publicUsers]);
  const isGroup = chat.type === 'group';
  const isCreator = chat.createdBy === currentUid;
  const isAdmin = isGroup && (isCreator || chat.adminIds.includes(currentUid));
  // Strictly only the group creator or admins can edit info, icon, settings, invites, or add/remove members
  const canEditGroupInfo = !isGroup || isAdmin;
  const canAddMembers = isGroup && isAdmin;
  const canEditChatSettings = !isGroup || isAdmin;

  const isPinned = (profile?.pinnedChats || []).includes(chat.id);
  const isMuted = (profile?.mutedChats || []).includes(chat.id);
  const isArchived = (profile?.archivedChats || []).includes(chat.id);
  const otherUid = info.otherUser?.uid;
  const isBlocked = otherUid ? (profile?.blockedUsers || []).includes(otherUid) : false;

  const inviteUrl = chat.inviteCode ? buildGroupInviteUrl(chat.inviteCode) : '';

  const flashNotice = (text: string) => {
    setCopiedNotice(text);
    window.setTimeout(() => setCopiedNotice((curr) => (curr === text ? null : curr)), 2400);
  };

  const mediaItems = useMemo(
    () => messages.filter((m) => !m.deletedForEveryone && (m.type === 'image' || m.type === 'video') && (m.fileUrl || m.fileInlineData)),
    [messages]
  );
  const docItems = useMemo(
    () => messages.filter((m) => !m.deletedForEveryone && m.type === 'file'),
    [messages]
  );

  const availableUsersToAdd = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return Object.values(publicUsers)
      .filter((u) => !chat.participantIds.includes(u.uid))
      .filter((u) => !q || u.displayName.toLowerCase().includes(q) || (u.about || '').toLowerCase().includes(q));
  }, [publicUsers, chat.participantIds, addSearch]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = [...chat.participantIds].sort((a, b) => {
      if (a === currentUid) return -1;
      if (b === currentUid) return 1;
      const aa = chat.adminIds.includes(a) ? 1 : 0;
      const ba = chat.adminIds.includes(b) ? 1 : 0;
      if (aa !== ba) return ba - aa;
      return (publicUsers[a]?.displayName || '').localeCompare(publicUsers[b]?.displayName || '');
    });
    if (!q) return list;
    return list.filter((uid) => {
      const label = uid === currentUid ? 'you' : (publicUsers[uid]?.displayName || '').toLowerCase();
      return label.includes(q);
    });
  }, [chat.participantIds, chat.adminIds, currentUid, publicUsers, memberSearch]);

  const handleGroupPhotoChange = async (file: File) => {
    if (!isGroup || !canEditGroupInfo) return;
    setPhotoBusy(true);
    try {
      const uploaded = await uploadMediaWithFallback(
        `groups/${chat.id}/avatar_${Date.now()}.jpg`,
        file,
        file.type || 'image/jpeg'
      );
      if (uploaded.fileUrl && uploaded.fileUrl.length <= LIMITS.PHOTO_URL_MAX) {
        await onUpdateGroupInfo({ photoURL: uploaded.fileUrl });
        flashNotice('Group icon updated');
        return;
      }
      const compressed = await compressImageBlob(file, 160, 0.72);
      const dataUrl = await blobToDataURL(compressed);
      if (dataUrl.length <= LIMITS.PHOTO_URL_MAX) {
        await onUpdateGroupInfo({ photoURL: dataUrl });
        flashNotice('Group icon updated');
      } else {
        const smaller = await compressImageBlob(file, 112, 0.56);
        const smallUrl = await blobToDataURL(smaller);
        await onUpdateGroupInfo({ photoURL: smallUrl.slice(0, LIMITS.PHOTO_URL_MAX) });
        flashNotice('Group icon updated');
      }
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSaveName = async () => {
    const clean = draftName.trim().slice(0, LIMITS.GROUP_NAME_MAX);
    if (!clean) return;
    await onUpdateGroupInfo({ name: clean });
    setEditingName(false);
    flashNotice('Group subject updated');
  };

  const handleSaveDesc = async () => {
    const clean = draftDesc.trim().slice(0, LIMITS.GROUP_DESC_MAX);
    await onUpdateGroupInfo({ description: clean });
    setEditingDesc(false);
    flashNotice('Group description updated');
  };

  const handleOpenInvite = async () => {
    setShowInvitePanel((v) => !v);
    if (!chat.inviteCode && isAdmin) {
      setInviteBusy(true);
      await onGenerateGroupInvite(false);
      setInviteBusy(false);
    }
  };

  const handleResetInvite = async () => {
    if (!isAdmin) return;
    setInviteBusy(true);
    await onGenerateGroupInvite(true);
    setInviteBusy(false);
    flashNotice('New invite link generated (old link revoked)');
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard?.writeText(inviteUrl);
    flashNotice('Invite link copied');
  };

  const handleShareInvite = async () => {
    if (!inviteUrl) return;
    const text = `Join my group "${info.title}" on WhatsApp Me: ${inviteUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: info.title, text, url: inviteUrl });
        return;
      } catch {
        // fallback copy
      }
    }
    await navigator.clipboard?.writeText(text);
    flashNotice('Invite message copied');
  };

  return (
    <>
      {/* Translucent backdrop so details sidebar always works as an overlay */}
      <div
        className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[380px] flex-col border-l border-black/10 bg-[#f0f2f5] shadow-2xl dark:border-white/10 dark:bg-[#111b21]">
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
          {isGroup ? 'Group info' : 'Contact info'}
        </h2>
      </header>

      <div className="wa-scroll flex-1 space-y-2.5 overflow-y-auto pb-8">
        {copiedNotice && (
          <div className="mx-3 mt-2 rounded-lg bg-[#e7fce3] px-3 py-2 text-center text-xs font-medium text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]">
            {copiedNotice}
          </div>
        )}

        {/* Identity Card (with editable group icon, name & description) */}
        <div className="flex flex-col items-center bg-white px-6 py-6 text-center dark:bg-[#111b21]">
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                onPreviewProfile?.({
                  name: info.title,
                  photoURL: info.photoURL,
                  subtitle: isGroup
                    ? `${chat.participantIds.length} member${chat.participantIds.length === 1 ? '' : 's'}`
                    : info.otherUser?.about || undefined,
                })
              }
              aria-label={`Preview ${info.title}'s photo`}
              className="rounded-full focus-visible:outline-2 focus-visible:outline-[#008069]"
            >
              <Avatar src={info.photoURL} name={info.title} size="xl" isGroup={isGroup} />
            </button>
            {isGroup && canEditGroupInfo && (
              <>
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => groupPhotoInputRef.current?.click()}
                  title="Change group icon"
                  aria-label="Change group icon"
                  className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#008069] text-white shadow-md hover:bg-[#006d59] disabled:opacity-50 dark:border-[#111b21] dark:bg-[#00a884] dark:text-[#111b21]"
                >
                  {photoBusy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                </button>
                <input
                  ref={groupPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleGroupPhotoChange(f);
                    e.target.value = '';
                  }}
                />
              </>
            )}
          </div>

          {isGroup && canEditGroupInfo && info.photoURL && (
            <button
              type="button"
              onClick={() => void onUpdateGroupInfo({ photoURL: '' }).then(() => flashNotice('Group icon removed'))}
              className="mt-2 text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
            >
              Remove group icon
            </button>
          )}

          {/* Editable Group Name */}
          {isGroup && editingName ? (
            <div className="mt-4 flex w-full items-center gap-2">
              <input
                type="text"
                autoFocus
                maxLength={LIMITS.GROUP_NAME_MAX}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveName();
                  if (e.key === 'Escape') setEditingName(false);
                }}
                className="min-w-0 flex-1 border-b-2 border-[#008069] bg-transparent px-1 py-1 text-center text-base font-semibold focus:outline-none dark:border-[#00a884]"
              />
              <button
                type="button"
                onClick={() => void handleSaveName()}
                aria-label="Save group name"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#008069] text-white"
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setEditingName(false)}
                aria-label="Cancel editing group name"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="mt-4 flex items-center justify-center gap-2">
              <h3 className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">{info.title}</h3>
              {isGroup && canEditGroupInfo && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(chat.name || '');
                    setEditingName(true);
                  }}
                  title="Edit group name"
                  aria-label="Edit group name"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {isGroup && (
            <p className="mt-0.5 text-xs text-[#667781] dark:text-[#8696a0]">
              Group · {chat.participantIds.length} member{chat.participantIds.length === 1 ? '' : 's'}
            </p>
          )}

          {!isGroup && (
            <p className="mt-1 text-sm text-[#54656f] dark:text-[#8696a0]">
              {info.isSelf
                ? 'Your personal space for notes and files'
                : info.otherUser?.about || 'Hey there! I am using WhatsApp Me.'}
            </p>
          )}
        </div>

        {/* Group Description Card */}
        {isGroup && (
          <div className="bg-white px-5 py-3.5 dark:bg-[#111b21]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#008069] dark:text-[#00a884]">Group description</span>
              {canEditGroupInfo && !editingDesc && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftDesc(chat.description || '');
                    setEditingDesc(true);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  aria-label="Edit group description"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {editingDesc ? (
              <div className="mt-2 space-y-2">
                <textarea
                  rows={3}
                  autoFocus
                  maxLength={LIMITS.GROUP_DESC_MAX}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  placeholder="Describe this group's purpose..."
                  className="w-full resize-none rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingDesc(false)}
                    className="rounded-lg px-3 py-1.5 text-xs hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveDesc()}
                    className="rounded-lg bg-[#008069] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#006d59]"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-sm text-[#3b4a54] dark:text-[#d1d7db]">
                {chat.description || (canEditGroupInfo ? 'Add group description' : 'No description')}
              </p>
            )}
          </div>
        )}

        {/* Group Permissions (WhatsApp Group Settings — Admin only) */}
        {isGroup && isAdmin && (
          <div className="bg-white dark:bg-[#111b21]">
            <button
              type="button"
              onClick={() => setShowPermissions((v) => !v)}
              className="flex w-full items-center justify-between px-5 py-3.5 text-left text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span className="flex items-center gap-2.5">
                <Settings2 className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
                Group permissions
              </span>
              <span className="text-xs text-[#667781] dark:text-[#8696a0]">
                {showPermissions ? 'Hide' : 'Manage'}
              </span>
            </button>
            {showPermissions && (
              <div className="space-y-3 border-t border-black/6 px-5 py-3.5 text-xs dark:border-white/6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111b21] dark:text-[#e9edef]">Send messages</div>
                    <div className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                      Switch between only admins or all group members
                    </div>
                  </div>
                  <select
                    value={chat.onlyAdminsSendMessages ? 'admins' : 'all'}
                    onChange={(e) =>
                      void onUpdateGroupPermissions({ onlyAdminsSendMessages: e.target.value === 'admins' })
                    }
                    className="rounded-lg border border-black/15 bg-transparent px-2 py-1 text-xs focus:border-[#008069] focus:outline-none dark:border-white/15 dark:bg-[#202c33]"
                  >
                    <option value="admins">Only admins</option>
                    <option value="all">All members</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111b21] dark:text-[#e9edef]">Edit group info &amp; settings</div>
                    <div className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                      Name, icon, description, timer, wallpaper, pins
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#e7fce3] px-2.5 py-1 text-[11px] font-medium text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]">
                    Admin only
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111b21] dark:text-[#e9edef]">Add &amp; remove members</div>
                    <div className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                      Manage participants and group invite links
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#e7fce3] px-2.5 py-1 text-[11px] font-medium text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]">
                    Admin only
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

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
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-[#54656f] dark:text-[#8696a0]">Chat wallpaper</span>
              {customWallpaperUrl && onRemoveCustomWallpaper && (
                <button
                  type="button"
                  onClick={onRemoveCustomWallpaper}
                  className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
                >
                  Remove photo
                </button>
              )}
            </div>
            <div className="grid grid-cols-5 gap-2">
              {WALLPAPERS.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  disabled={!canEditChatSettings}
                  onClick={() => onSetWallpaper(wp.id)}
                  title={wp.label}
                  className={`h-9 rounded-lg border transition-all ${wp.className} ${
                    !customWallpaperUrl && (chat.wallpaper || 'doodle') === wp.id
                      ? 'border-2 border-[#008069] dark:border-[#00a884]'
                      : 'border-black/15 dark:border-white/15'
                  }`}
                />
              ))}
            </div>

            {onPickCustomWallpaper && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#008069]/40 bg-[#008069]/5 px-3 text-xs font-medium text-[#008069] transition-colors hover:bg-[#008069]/12 dark:border-[#00a884]/40 dark:bg-[#00a884]/10 dark:text-[#00a884]"
                >
                  <ImageIcon className="h-4 w-4" />
                  {customWallpaperUrl ? 'Change background image' : 'Choose image from device'}
                </button>
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onPickCustomWallpaper(f);
                    e.target.value = '';
                  }}
                />
              </div>
            )}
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

        {/* Group members + Add + Invite via link */}
        {isGroup && (
          <div className="bg-white px-5 py-4 dark:bg-[#111b21]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#54656f] dark:text-[#8696a0]">
                {chat.participantIds.length} member{chat.participantIds.length === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleOpenInvite()}
                    className="inline-flex items-center gap-1 rounded-full bg-[#008069]/10 px-2.5 py-1 text-[11px] font-medium text-[#008069] hover:bg-[#008069]/20 dark:bg-[#00a884]/15 dark:text-[#00a884]"
                  >
                    <Link2 className="h-3.5 w-3.5" /> Invite link
                  </button>
                )}
                {canAddMembers && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMember((v) => !v);
                      setAddSearch('');
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[#008069] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add
                  </button>
                )}
              </div>
            </div>

            {/* Invite via link panel */}
            {showInvitePanel && (
              <div className="mb-3 space-y-2.5 rounded-xl bg-[#f0f2f5] p-3 text-xs dark:bg-[#202c33]">
                <div className="flex items-center gap-2 font-semibold text-[#008069] dark:text-[#00a884]">
                  <Link2 className="h-4 w-4 shrink-0" />
                  <span>Invite to group via link</span>
                </div>
                {inviteBusy ? (
                  <p className="text-[#667781] dark:text-[#8696a0]">Preparing invite link...</p>
                ) : inviteUrl ? (
                  <>
                    <div className="break-all rounded-lg bg-white px-2.5 py-2 font-mono text-[11px] text-[#3b4a54] dark:bg-[#111b21] dark:text-[#d1d7db]">
                      {inviteUrl}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite()}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 font-medium hover:bg-black/5 dark:bg-[#2a3942] dark:hover:bg-white/10"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShareInvite()}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#008069] px-2.5 py-1.5 font-medium text-white hover:bg-[#006d59]"
                      >
                        <Share2 className="h-3.5 w-3.5" /> Share
                      </button>
                      <a
                        href={`sms:?body=${encodeURIComponent(`Join "${info.title}" on WhatsApp Me: ${inviteUrl}`)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 font-medium hover:bg-black/5 dark:bg-[#2a3942] dark:hover:bg-white/10"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" /> SMS
                      </a>
                      <a
                        href={`mailto:?subject=${encodeURIComponent(`Join ${info.title} on WhatsApp Me`)}&body=${encodeURIComponent(`Click to join my group "${info.title}" on WhatsApp Me: ${inviteUrl}`)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 font-medium hover:bg-black/5 dark:bg-[#2a3942] dark:hover:bg-white/10"
                      >
                        <Mail className="h-3.5 w-3.5" /> Email
                      </a>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleResetInvite()}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Reset link
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[#667781] dark:text-[#8696a0]">
                    Ask a group admin to generate an invite link.
                  </p>
                )}
              </div>
            )}

            {/* Add members search drawer */}
            {showAddMember && canAddMembers && (
              <div className="mb-3 space-y-2 rounded-xl bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
                <div className="flex h-8 items-center gap-2 rounded-lg bg-white px-2.5 dark:bg-[#111b21]">
                  <Search className="h-3.5 w-3.5 text-[#667781]" />
                  <input
                    type="text"
                    value={addSearch}
                    onChange={(e) => setAddSearch(e.target.value)}
                    placeholder="Search people to add"
                    className="w-full bg-transparent text-xs focus:outline-none"
                  />
                </div>
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {availableUsersToAdd.length === 0 ? (
                    <p className="px-2 py-2 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                      {addSearch ? 'No matching contacts' : 'All registered contacts are already in this group'}
                    </p>
                  ) : (
                    availableUsersToAdd.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => {
                          onAddGroupMember(u.uid);
                          flashNotice(`Added ${u.displayName}`);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <Avatar src={u.photoURL} name={u.displayName} size="xs" isOnline={u.isOnline} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{u.displayName}</div>
                          <div className="truncate text-[10px] text-[#667781] dark:text-[#8696a0]">
                            {u.about || 'WhatsApp Me user'}
                          </div>
                        </div>
                        <UserPlus className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Filter members when group has many participants */}
            {chat.participantIds.length > 5 && (
              <div className="mb-3 flex h-8 items-center gap-2 rounded-lg bg-[#f0f2f5] px-2.5 dark:bg-[#202c33]">
                <Search className="h-3.5 w-3.5 text-[#667781]" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search members"
                  className="w-full bg-transparent text-xs focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-2.5">
              {filteredMembers.map((uid) => {
                const u = publicUsers[uid];
                const memberIsAdmin = chat.adminIds.includes(uid);
                const memberIsCreator = chat.createdBy === uid;
                const label = uid === currentUid ? 'You' : (u?.displayName || 'Member');
                return (
                  <div key={uid} className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewProfile?.({
                            name: label,
                            photoURL: uid === currentUid ? profile?.photoURL : u?.photoURL,
                            subtitle: uid === currentUid ? profile?.about : u?.about,
                          })
                        }
                        aria-label={`Preview ${label}'s photo`}
                        className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#008069]"
                      >
                        <Avatar src={u?.photoURL} name={label} size="sm" isOnline={!!u?.isOnline && uid !== currentUid} />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{label}</span>
                          {(memberIsAdmin || memberIsCreator) && (
                            <span className="shrink-0 rounded bg-[#e7fce3] px-1.5 py-0.5 text-[10px] font-medium text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]">
                              {memberIsCreator ? 'Creator' : 'Admin'}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                          {uid === currentUid
                            ? profile?.about || 'You'
                            : u?.about || 'Hey there! I am using WhatsApp Me.'}
                        </div>
                      </div>
                    </div>
                    {isAdmin && uid !== currentUid && !memberIsCreator && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleGroupAdmin(uid)}
                          title={memberIsAdmin ? 'Dismiss as admin' : 'Make group admin'}
                          aria-label={memberIsAdmin ? 'Dismiss as admin' : 'Make group admin'}
                          className={`rounded-full p-1.5 hover:bg-black/5 dark:hover:bg-white/10 ${
                            memberIsAdmin ? 'text-[#008069] dark:text-[#00a884]' : 'text-[#54656f] dark:text-[#aebac1]'
                          }`}
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveGroupMember(uid)}
                          title="Remove from group"
                          aria-label={`Remove ${label}`}
                          className="rounded-full p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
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

          {isGroup && (
            confirmExit ? (
              <div className="flex items-center justify-between gap-2 bg-rose-50 px-5 py-3 text-xs dark:bg-rose-950/30">
                <span className="font-medium text-rose-700 dark:text-rose-300">Exit "{info.title}"?</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirmExit(false)} className="rounded px-2 py-1 hover:bg-black/10">Cancel</button>
                  <button type="button" onClick={onExitGroup} className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white">Exit</button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmExit(true)}
                className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
              >
                <LogOut className="h-4 w-4" /> Exit group
              </button>
            )
          )}

          {(!isGroup || isAdmin || isCreator) && (
            confirmDelete ? (
              <div className="flex items-center justify-between gap-2 bg-rose-50 px-5 py-3 text-xs dark:bg-rose-950/30">
                <span className="font-medium text-rose-700 dark:text-rose-300">Delete {isGroup ? 'group' : 'chat'}?</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirmDelete(false)} className="rounded px-2 py-1 hover:bg-black/10">Cancel</button>
                  <button type="button" onClick={onDeleteChat} className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white">Delete</button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="h-4 w-4" /> Delete {isGroup ? 'group' : 'chat'}
              </button>
            )
          )}
        </div>
      </div>
    </aside>
    </>
  );
}
