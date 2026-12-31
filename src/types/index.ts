import type { Timestamp } from 'firebase/firestore';

export const LIMITS = {
  DISPLAY_NAME_MAX: 80,
  ABOUT_MAX: 200,
  PHONE_MAX: 32,
  PHOTO_URL_MAX: 40000,
  GROUP_NAME_MAX: 80,
  GROUP_DESC_MAX: 300,
  MESSAGE_TEXT_MAX: 4000,
  INLINE_MEDIA_MAX_BYTES: 360 * 1024, // Keep base64 comfortably below 550,000 char rule cap
  INLINE_MEDIA_MAX_CHARS: 520000,
  STORAGE_MAX_BYTES: 15 * 1024 * 1024, // 15 MB per file via Firebase Storage
  STATUS_TEXT_MAX: 500,
  CAPTION_MAX: 300,
  VIDEO_STATUS_MIN_SECONDS: 30,
} as const;

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'location'
  | 'contact'
  | 'system';

export type DisappearingOption = 0 | 86400 | 604800 | 7776000;

export const DISAPPEARING_LABELS: Record<DisappearingOption, string> = {
  0: 'Off',
  86400: '24 hours',
  604800: '7 days',
  7776000: '90 days',
};

export interface UserProfile {
  uid: string;
  email?: string;
  phoneNumber?: string;
  displayName: string;
  photoURL?: string;
  about?: string;
  privacyLastSeen?: 'everyone' | 'nobody';
  privacyPhoto?: 'everyone' | 'nobody';
  privacyReadReceipts?: boolean;
  theme?: 'light' | 'dark' | 'system';
  enterToSend?: boolean;
  soundEnabled?: boolean;
  blockedUsers?: string[];
  archivedChats?: string[];
  pinnedChats?: string[];
  mutedChats?: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SavedAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phoneNumber?: string;
  lastUsedMs: number;
}

export interface DeviceContact {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  matchedUid?: string;
  source?: 'google' | 'gmail' | 'device' | 'imported' | 'manual';
}

export interface PublicUser {
  uid: string;
  displayName: string;
  handle?: string;
  photoURL?: string;
  about?: string;
  isOnline: boolean;
  showLastSeen?: boolean;
  lastSeen?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Chat {
  id: string;
  type: 'direct' | 'group';
  name?: string;
  description?: string;
  photoURL?: string;
  participantIds: string[];
  adminIds: string[];
  createdBy: string;
  lastMessageText?: string;
  lastMessageType?: MessageType | '';
  lastMessageSenderId?: string;
  lastMessageTime?: Timestamp | null;
  disappearingSeconds: DisappearingOption;
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  wallpaper?: string;
  inviteCode?: string;
  onlyAdminsEditInfo?: boolean;
  onlyAdminsSendMessages?: boolean;
  onlyAdminsAddMembers?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GroupInvite {
  code: string;
  chatId: string;
  groupName: string;
  groupPhoto?: string;
  groupDescription?: string;
  memberCount?: number;
  createdBy: string;
  createdAt?: Timestamp | null;
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  type: MessageType;
  text: string;
  fileUrl?: string;
  fileInlineData?: string;
  fileName?: string;
  fileMime?: string;
  fileSize?: number;
  audioDuration?: number;
  locationLat?: number;
  locationLng?: number;
  locationLabel?: string;
  contactName?: string;
  contactInfo?: string;
  replyToId?: string;
  replyToText?: string;
  replyToSender?: string;
  forwarded?: boolean;
  edited?: boolean;
  deletedForEveryone?: boolean;
  deletedFor?: string[];
  starredBy?: string[];
  readBy: string[];
  deliveredTo: string[];
  reactions?: Record<string, string>;
  expiresAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  // Client-only fields for offline outbox UX
  _pending?: boolean;
  _failed?: boolean;
  _localBlobId?: string;
  _createdAtMs?: number;
}

export interface TypingStatus {
  userId: string;
  displayName: string;
  mode: 'typing' | 'recording' | 'idle';
  updatedAt?: Timestamp | null;
}

export interface StatusPost {
  id: string;
  userId: string;
  userName: string;
  userPhoto?: string;
  type: 'text' | 'image' | 'video';
  text?: string;
  bgColor?: string;
  mediaUrl?: string;
  mediaInlineData?: string;
  caption?: string;
  durationMs?: number;
  viewerIds: string[];
  expiresAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface CallSession {
  id: string;
  chatId?: string;
  callerId: string;
  callerName?: string;
  callerPhoto?: string;
  receiverId: string;
  receiverName?: string;
  receiverPhoto?: string;
  participantIds: string[];
  type: 'audio' | 'video';
  status: 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed';
  offer?: { type: string; sdp: string } | null;
  answer?: { type: string; sdp: string } | null;
  calleeRinging?: boolean;
  renegotiateBy?: string | null;
  videoUpgradeRequest?: {
    fromId: string;
    status: 'pending' | 'accepted' | 'declined';
    at: number;
  } | null;
  onHoldBy?: string[];
  handRaisedBy?: string[];
  lastReaction?: {
    emoji: string;
    senderId: string;
    senderName: string;
    seq: number;
  } | null;
  durationSeconds: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface OutboxEntry {
  id: string;
  chatId: string;
  message: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'>;
  disappearingSeconds: DisappearingOption;
  localBlobId?: string;
  createdAtMs: number;
}

export type ActiveTab = 'chats' | 'status' | 'calls' | 'starred' | 'settings';
export type ChatFilter = 'all' | 'unread' | 'groups' | 'archived';

export const WALLPAPERS = [
  { id: 'doodle', label: 'Classic Doodle', className: 'chat-doodle-bg' },
  { id: 'teal', label: 'Soft Teal', className: 'chat-wallpaper-teal' },
  { id: 'slate', label: 'Cool Slate', className: 'chat-wallpaper-slate' },
  { id: 'sand', label: 'Warm Sand', className: 'chat-wallpaper-sand' },
  { id: 'solid', label: 'Minimal', className: 'chat-wallpaper-solid' },
] as const;
