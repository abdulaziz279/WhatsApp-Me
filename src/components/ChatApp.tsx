import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CircleDashed,
  MessageCircle,
  Moon,
  Phone,
  Settings,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import { AppLockScreen } from './AppLockScreen';
import { Avatar } from './Avatar';
import { CallOverlay } from './CallOverlay';
import { CallsHistoryView } from './CallsHistoryView';
import { ChatListSidebar, getChatDisplayInfo } from './ChatListSidebar';
import { ChatView } from './ChatView';
import { ForwardModal } from './ForwardModal';
import { InfoDrawer } from './InfoDrawer';
import { MediaLightbox } from './MediaLightbox';
import { NewChatModal } from './NewChatModal';
import { DevicePermissionsModal } from './DevicePermissionsPanel';
import { ProfilePreviewModal, type ProfilePreviewTarget } from './ProfilePreviewModal';
import {
  queryDevicePermissions,
  subscribePermissionChanges,
  type DevicePermissionsState,
} from '../lib/devicePermissions';
import { SettingsView } from './SettingsView';
import { StarredView } from './StarredView';
import { StatusView } from './StatusView';
import { useAuth } from '../contexts/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  applyAppPreferencesToDOM,
  loadAppPreferences,
  type LocalAppPreferences,
} from '../lib/appPreferences';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  deleteLocalBlob,
  enqueueOutbox,
  getLocalBlob,
  getOutboxItems,
  removeOutboxItem,
  saveLocalBlob,
} from '../lib/offlineDb';
import {
  formatDuration,
  generateId,
  getDirectChatId,
  playCallTone,
  playNotificationSound,
  startOutgoingRingtone,
  startRingtone,
  tsToDate,
  uploadMediaWithFallback,
} from '../lib/mediaUtils';
import {
  acceptIncomingCall,
  getUserMediaSafe,
  markCallRinging,
  requestVideoUpgrade,
  respondVideoUpgrade,
  sendCallReaction,
  setCallHandRaised,
  setCallHoldState,
  startOutgoingCall,
  updateCallStatus,
  type ActiveCallController,
} from '../lib/webrtc';
import {
  LIMITS,
  type ActiveTab,
  type CallSession,
  type Chat,
  type DisappearingOption,
  type GroupInvite,
  type Message,
  type MessageType,
  type PublicUser,
  type StatusPost,
  type TypingStatus,
} from '../types';

export function ChatApp() {
  const { user, profile, updateProfileSettings } = useAuth();
  const isOnline = useOnlineStatus();
  const currentUid = user!.uid;
  const currentName = profile?.displayName || user?.displayName || 'User';
  const currentPhoto = profile?.photoURL || user?.photoURL || '';

  const [tab, setTab] = useState<ActiveTab>('chats');
  const [chats, setChats] = useState<Chat[]>([]);
  const [publicUsers, setPublicUsers] = useState<Record<string, PublicUser>>({});
  const [selectedChatId, setSelectedChatId] = useState<string | null>(() => {
    const m = window.location.hash.match(/^#\/chat\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [pendingMessages, setPendingMessages] = useState<Message[]>([]);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [typingByChat, setTypingByChat] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<StatusPost[]>([]);
  const localStatusesKey = `whatsapp-me-local-statuses-${currentUid}`;
  const [localStatuses, setLocalStatuses] = useState<Array<StatusPost & { createdMs: number; expiresMs: number }>>(() => {
    try {
      const raw = localStorage.getItem(`whatsapp-me-local-statuses-${currentUid}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [prefs, setPrefs] = useState<LocalAppPreferences>(() => {
    const p = loadAppPreferences();
    applyAppPreferencesToDOM(p);
    return p;
  });
  const [appLocked, setAppLocked] = useState<boolean>(() => {
    const p = loadAppPreferences();
    return !!p.appLockEnabled && !!p.appLockPinHash;
  });
  const lastHiddenAtRef = useRef<number>(0);

  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatInitialMode, setNewChatInitialMode] = useState<'direct' | 'device' | 'group' | 'broadcast'>('direct');
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [previewProfile, setPreviewProfile] = useState<ProfilePreviewTarget | null>(null);
  const [customWallpaperUrl, setCustomWallpaperUrl] = useState<string | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; type: 'image' | 'video'; caption?: string; fileName?: string } | null>(null);
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<GroupInvite | null>(null);
  const [joiningInvite, setJoiningInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Enforce App Lock auto-lock timing when returning from background
  useEffect(() => {
    if (!prefs.appLockEnabled || !prefs.appLockPinHash) return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
      } else if (lastHiddenAtRef.current > 0) {
        const elapsed = Date.now() - lastHiddenAtRef.current;
        if (
          prefs.appLockTimeout === 'immediately' ||
          (prefs.appLockTimeout === '1m' && elapsed >= 60_000) ||
          (prefs.appLockTimeout === '5m' && elapsed >= 300_000)
        ) {
          setAppLocked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [prefs.appLockEnabled, prefs.appLockPinHash, prefs.appLockTimeout]);

  // Calling state
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [callMode, setCallMode] = useState<'incoming' | 'outgoing' | 'active' | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [callConnectionState, setCallConnectionState] = useState<RTCPeerConnectionState | null>(null);
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [ringerSilenced, setRingerSilenced] = useState(false);
  const [pendingCallLink, setPendingCallLink] = useState<{ targetUid: string; type: 'audio' | 'video' } | null>(null);
  const [unreadByChat, setUnreadByChat] = useState<Record<string, number>>({});
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [devicePermissions, setDevicePermissions] = useState<DevicePermissionsState>({
    microphone: 'prompt',
    camera: 'prompt',
    notifications:
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission === 'default'
          ? 'prompt'
          : Notification.permission
        : 'unsupported',
  });
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [notifBannerDismissed, setNotifBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`whatsapp-me-notif-dismissed-${currentUid}`) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let active = true;
    const sync = () => {
      void queryDevicePermissions().then((next) => {
        if (!active) return;
        setDevicePermissions(next);
        setNotifPermission(next.notifications === 'prompt' ? 'default' : next.notifications);
      });
    };
    sync();
    const unsub = subscribePermissionChanges(sync);
    return () => {
      active = false;
      unsub();
    };
  }, []);
  const callControllerRef = useRef<ActiveCallController | null>(null);
  const callDurationTimerRef = useRef<number | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);
  const stopOutgoingRingtoneRef = useRef<(() => void) | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const connectedTonePlayedForRef = useRef<string | null>(null);
  const hangupTonePlayedForRef = useRef<string | null>(null);
  const teardownCallRef = useRef<(playHangupTone?: boolean) => void>(() => undefined);
  const callDurationRef = useRef(0);
  const outgoingTimeoutRef = useRef<number | null>(null);
  const reactionSeqRef = useRef(0);
  const ringingAckedIdsRef = useRef<Set<string>>(new Set());
  const loggedCallEndedIdsRef = useRef<Set<string>>(new Set());
  const prevMsgCountRef = useRef(0);
  const flushingRef = useRef(false);
  const notifiedMsgIdsRef = useRef<Set<string>>(new Set());
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const initialUnreadSnapDoneRef = useRef<Set<string>>(new Set());
  const selectedChatIdRef = useRef<string | null>(selectedChatId);
  const mutedChatsRef = useRef<Set<string>>(new Set());
  const publicUsersRef = useRef<Record<string, PublicUser>>({});
  const chatsRef = useRef<Chat[]>([]);
  const soundEnabledRef = useRef<boolean>(true);
  const vibrateEnabledRef = useRef<boolean>(true);

  useEffect(() => {
    selectedChatIdRef.current = selectedChatId;
  }, [selectedChatId]);

  useEffect(() => {
    activeCallIdRef.current = activeCall?.id || incomingCall?.id || callControllerRef.current?.callId || null;
  }, [activeCall?.id, incomingCall?.id]);

  // Load per-chat custom background image from IndexedDB
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (!selectedChatId) {
      setCustomWallpaperUrl(null);
      return;
    }
    const key = `wallpaper_${currentUid}_${selectedChatId}`;
    void getLocalBlob(key)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          createdUrl = URL.createObjectURL(blob);
          setCustomWallpaperUrl(createdUrl);
        } else {
          setCustomWallpaperUrl(null);
        }
      })
      .catch(() => {
        if (active) setCustomWallpaperUrl(null);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [currentUid, selectedChatId]);

  useEffect(() => {
    mutedChatsRef.current = new Set(profile?.mutedChats || []);
  }, [profile?.mutedChats]);

  useEffect(() => {
    publicUsersRef.current = publicUsers;
  }, [publicUsers]);

  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  useEffect(() => {
    soundEnabledRef.current = profile?.soundEnabled !== false;
    vibrateEnabledRef.current = prefs.vibrate !== false;
  }, [profile?.soundEnabled, prefs.vibrate]);

  const showOSNotification = useCallback(
    async (
      title: string,
      body: string,
      opts?: { chatId?: string; tag?: string; openCalls?: boolean; requireInteraction?: boolean }
    ) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const tag = opts?.tag || (opts?.chatId ? `chat-${opts.chatId}` : 'whatsapp-me-msg');
      const url = opts?.chatId ? `./#/chat/${opts.chatId}` : './';
      const notifOptions: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
        body: body.slice(0, 180),
        icon: './pwa-192x192.png',
        badge: './pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: !!opts?.requireInteraction,
        data: {
          chatId: opts?.chatId || '',
          openCalls: !!opts?.openCalls,
          url,
        },
      };
      if (vibrateEnabledRef.current) {
        notifOptions.vibrate = opts?.openCalls ? [220, 100, 220, 100, 220] : [120, 60, 120];
      }
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && 'showNotification' in reg) {
            await reg.showNotification(title, notifOptions);
            return;
          }
        }
      } catch {
        // Fallback to window Notification below
      }
      try {
        const n = new Notification(title, notifOptions);
        n.onclick = () => {
          window.focus();
          if (opts?.chatId) {
            setTab('chats');
            setSelectedChatId(opts.chatId);
          } else if (opts?.openCalls) {
            setTab('calls');
          }
          n.close();
        };
      } catch {
        // Ignored on browsers that forbid window Notification without SW
      }
    },
    []
  );

  const handleEnableNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        void showOSNotification('WhatsApp Me', 'Message notifications are now turned on.');
      }
    } catch {
      // ignore permission errors
    }
  }, [showOSNotification]);

  const handleDismissNotifBanner = useCallback(() => {
    setNotifBannerDismissed(true);
    try {
      localStorage.setItem(`whatsapp-me-notif-dismissed-${currentUid}`, '1');
    } catch {
      // ignore
    }
  }, [currentUid]);

  // Listen for Service Worker notification clicks & hash deep-links
  useEffect(() => {
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; chatId?: string } | null;
      if (!data) return;
      if (data.type === 'OPEN_CHAT' && data.chatId) {
        setTab('chats');
        setSelectedChatId(data.chatId);
        setShowInfoDrawer(false);
        setUnreadByChat((prev) => (prev[data.chatId!] ? { ...prev, [data.chatId!]: 0 } : prev));
      } else if (data.type === 'OPEN_CALLS') {
        setTab('calls');
      }
    };
    const handleInviteHash = async (hash: string) => {
      const invMatch = hash.match(/^#\/join-group\/([a-zA-Z0-9_-]+)/);
      if (!invMatch || !invMatch[1]) return;
      const code = invMatch[1];
      setInviteError(null);
      try {
        const snap = await getDoc(doc(db, 'groupInvites', code));
        if (!snap.exists()) {
          setPendingInvite(null);
          setInviteError('This group invite link is invalid or has been reset by an admin.');
          return;
        }
        const invite = snap.data() as GroupInvite;
        const alreadyIn = chatsRef.current.some((c) => c.id === invite.chatId);
        if (alreadyIn) {
          window.location.hash = `#/chat/${invite.chatId}`;
          setTab('chats');
          setSelectedChatId(invite.chatId);
          setPendingInvite(null);
          return;
        }
        setPendingInvite(invite);
      } catch {
        setPendingInvite(null);
        setInviteError('Could not load group invite details. Check your connection and try again.');
      }
    };
    const handleCallLinkHash = (hash: string) => {
      const m = hash.match(/^#\/call\/(audio|video)\/([a-zA-Z0-9_-]+)/);
      if (!m || !m[1] || !m[2]) return false;
      if (m[2] !== currentUid) {
        setPendingCallLink({ type: m[1] as 'audio' | 'video', targetUid: m[2] });
        setTab('calls');
      }
      return true;
    };
    const onHashChange = () => {
      const m = window.location.hash.match(/^#\/chat\/([a-zA-Z0-9_-]+)/);
      if (m && m[1]) {
        setTab('chats');
        setSelectedChatId(m[1]);
        setShowInfoDrawer(false);
        return;
      }
      if (handleCallLinkHash(window.location.hash)) return;
      if (window.location.hash.startsWith('#/join-group/')) {
        void handleInviteHash(window.location.hash);
      }
    };
    if (window.location.hash.startsWith('#/join-group/')) {
      void handleInviteHash(window.location.hash);
    } else if (window.location.hash.startsWith('#/call/')) {
      handleCallLinkHash(window.location.hash);
    }
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [currentUid]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  }, []);

  // Sync URL hash for GitHub Pages-safe deep links
  useEffect(() => {
    if (selectedChatId && tab === 'chats') {
      const next = `#/chat/${selectedChatId}`;
      if (window.location.hash !== next) window.location.hash = next;
    } else if (tab !== 'chats') {
      const next = `#/${tab}`;
      if (window.location.hash !== next) window.location.hash = next;
    }
  }, [selectedChatId, tab]);

  // Listen to publicUsers directory (bounded)
  useEffect(() => {
    const q = query(
      collection(db, 'publicUsers'),
      where('isOnline', 'in', [true, false]),
      limit(100)
    );
    return onSnapshot(
      q,
      (snap) => {
        const next: Record<string, PublicUser> = {};
        snap.docs.forEach((d) => {
          next[d.id] = d.data() as PublicUser;
        });
        setPublicUsers(next);
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, 'publicUsers');
      }
    );
  }, [currentUid]);

  // Listen to chats where user is a participant
  useEffect(() => {
    const q = query(
      collection(db, 'chats'),
      where('participantIds', 'array-contains', currentUid),
      limit(100)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Chat);
        setChats(list);
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, 'chats');
      }
    );
  }, [currentUid]);

  // Listen to statuses (24-hour stories)
  useEffect(() => {
    const q = query(
      collection(db, 'statuses'),
      where('type', 'in', ['text', 'image', 'video']),
      limit(80)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as StatusPost)
          .sort((a, b) => (tsToDate(b.createdAt)?.getTime() || 0) - (tsToDate(a.createdAt)?.getTime() || 0));
        setStatuses(list);
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, 'statuses');
      }
    );
  }, [currentUid]);

  // Listen to calls involving current user (for call history + incoming ring)
  useEffect(() => {
    const q = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', currentUid),
      limit(60)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CallSession)
          .sort((a, b) => (tsToDate(b.createdAt)?.getTime() || 0) - (tsToDate(a.createdAt)?.getTime() || 0));
        setCalls(list);

        // Immediately sync remote hang-up / decline / miss for active or ringing calls
        const currentCallId = activeCallIdRef.current;
        if (currentCallId) {
          const currentDoc = list.find((c) => c.id === currentCallId);
          if (currentDoc && ['declined', 'ended', 'missed'].includes(currentDoc.status)) {
            teardownCallRef.current(true);
            return;
          }
        }

        // Detect incoming ringing call
        const ringing = list.find(
          (c) => c.receiverId === currentUid && c.status === 'ringing' && !callControllerRef.current
        );
        if (ringing) {
          const ageMs = Date.now() - (tsToDate(ringing.createdAt)?.getTime() || Date.now());
          if (ageMs < 60000) {
            setIncomingCall(ringing);
            setCallMode((curr) => (curr === 'active' || curr === 'outgoing' ? curr : 'incoming'));
            // Tell caller our device is actually ringing (Calling... -> Ringing...)
            if (!ringing.calleeRinging && !ringingAckedIdsRef.current.has(ringing.id)) {
              ringingAckedIdsRef.current.add(ringing.id);
              void markCallRinging(ringing.id);
            }
            if (!notifiedCallIdsRef.current.has(ringing.id)) {
              notifiedCallIdsRef.current.add(ringing.id);
              if (document.hidden || document.visibilityState === 'hidden') {
                void showOSNotification(
                  ringing.callerName || 'Incoming call',
                  `Incoming ${ringing.type === 'video' ? 'video' : 'voice'} call · Tap to answer`,
                  { tag: `call-${ringing.id}`, openCalls: true, requireInteraction: true }
                );
              }
            }
          }
        } else {
          setIncomingCall(null);
          setCallMode((curr) => (curr === 'incoming' ? null : curr));
        }
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, 'calls');
      }
    );
  }, [currentUid, showOSNotification]);

  // Ringtone lifecycle for incoming call
  useEffect(() => {
    if (callMode === 'incoming' && incomingCall && !ringerSilenced) {
      if (profile?.soundEnabled !== false) {
        stopRingtoneRef.current = startRingtone();
      }
      return () => {
        stopRingtoneRef.current?.();
        stopRingtoneRef.current = null;
      };
    }
    if (ringerSilenced) {
      stopRingtoneRef.current?.();
      stopRingtoneRef.current = null;
    }
  }, [callMode, incomingCall, profile?.soundEnabled, ringerSilenced]);

  // Ringback tone lifecycle for outgoing call
  useEffect(() => {
    if (callMode === 'outgoing') {
      if (profile?.soundEnabled !== false) {
        stopOutgoingRingtoneRef.current = startOutgoingRingtone();
      }
      return () => {
        stopOutgoingRingtoneRef.current?.();
        stopOutgoingRingtoneRef.current = null;
      };
    }
  }, [callMode, profile?.soundEnabled]);

  // Track active call duration
  useEffect(() => {
    callDurationRef.current = callDuration;
  }, [callDuration]);

  // Track real-time unread counts & fire OS notification panel alerts across user's chats
  const watchedChatIdsKey = useMemo(() => {
    const sorted = [...chats]
      .sort((a, b) => (tsToDate(b.lastMessageTime || b.updatedAt)?.getTime() || 0) - (tsToDate(a.lastMessageTime || a.updatedAt)?.getTime() || 0))
      .slice(0, 30)
      .map((c) => c.id);
    return sorted.join(',');
  }, [chats]);

  useEffect(() => {
    if (!watchedChatIdsKey) {
      setUnreadByChat({});
      return;
    }
    const ids = watchedChatIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((cid) => {
      const q = query(
        collection(db, 'chats', cid, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(30)
      );
      return onSnapshot(
        q,
        (snap) => {
          const docs = snap.docs.map((d) => d.data() as Message);
          const isInitial = !initialUnreadSnapDoneRef.current.has(cid);
          const isSelectedAndVisible =
            selectedChatIdRef.current === cid && document.visibilityState === 'visible';

          const unreadCount = isSelectedAndVisible
            ? 0
            : docs.filter(
                (m) =>
                  m.senderId !== currentUid &&
                  !m.deletedForEveryone &&
                  !(m.deletedFor || []).includes(currentUid) &&
                  !(m.readBy || []).includes(currentUid)
              ).length;

          setUnreadByChat((prev) => (prev[cid] === unreadCount ? prev : { ...prev, [cid]: unreadCount }));

          if (isInitial) {
            initialUnreadSnapDoneRef.current.add(cid);
            docs.forEach((m) => notifiedMsgIdsRef.current.add(m.id));
            return;
          }

          // Trigger sound + OS notification panel alert for genuinely new incoming messages
          const newlyAdded = snap
            .docChanges()
            .filter((ch) => ch.type === 'added')
            .map((ch) => ch.doc.data() as Message)
            .filter(
              (m) =>
                m.senderId !== currentUid &&
                !m.deletedForEveryone &&
                !notifiedMsgIdsRef.current.has(m.id)
            );

          if (newlyAdded.length === 0) return;

          newlyAdded.forEach((m) => notifiedMsgIdsRef.current.add(m.id));
          const latest = newlyAdded[0];
          const isMuted = mutedChatsRef.current.has(cid);

          if (!isMuted && soundEnabledRef.current) {
            playNotificationSound('receive');
          }

          if (!isMuted && (!isSelectedAndVisible || document.hidden)) {
            const chatObj = chatsRef.current.find((c) => c.id === cid);
            const title =
              chatObj?.type === 'group'
                ? `${latest.senderName || 'Someone'} · ${chatObj.name || 'Group'}`
                : latest.senderName ||
                  (chatObj ? getChatDisplayInfo(chatObj, currentUid, publicUsersRef.current).title : 'New message');
            const body =
              latest.text ||
              (latest.type === 'image'
                ? 'Sent a photo'
                : latest.type === 'video'
                ? 'Sent a video'
                : latest.type === 'audio'
                ? 'Voice note'
                : latest.type === 'file'
                ? latest.fileName || 'Sent a document'
                : latest.type === 'location'
                ? latest.locationLabel || 'Shared a location'
                : latest.type === 'contact'
                ? `Contact: ${latest.contactName || ''}`
                : 'New message');
            void showOSNotification(title, body, { chatId: cid, tag: `chat-${cid}` });
          }
        },
        () => {
          // Ignore individual chat listener errors while switching accounts or offline
        }
      );
    });
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [watchedChatIdsKey, currentUid, showOSNotification]);

  // Keep total unread count in sync with installed PWA app icon badge
  const totalUnreadMessages = useMemo(
    () =>
      Object.entries(unreadByChat).reduce((sum, [cid, count]) => {
        if ((profile?.archivedChats || []).includes(cid)) return sum;
        return sum + (count || 0);
      }, 0),
    [unreadByChat, profile?.archivedChats]
  );

  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (totalUnreadMessages > 0) {
      void nav.setAppBadge?.(totalUnreadMessages)?.catch(() => undefined);
    } else {
      void nav.clearAppBadge?.()?.catch(() => undefined);
    }
  }, [totalUnreadMessages]);

  // Listen to messages in selected chat
  useEffect(() => {
    prevMsgCountRef.current = 0;
    if (!selectedChatId) {
      setMessages([]);
      return;
    }
    // Immediately clear unread badge when user taps/opens the chat
    setUnreadByChat((prev) => (prev[selectedChatId] ? { ...prev, [selectedChatId]: 0 } : prev));

    const q = query(
      collection(db, 'chats', selectedChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Message);
        setMessages(list);
        prevMsgCountRef.current = list.length;

        // Mark unread incoming messages as read & delivered (batched safely)
        const allowReceipts = profile?.privacyReadReceipts !== false;
        const unread = list.filter(
          (m) =>
            m.senderId !== currentUid &&
            (!m.deliveredTo?.includes(currentUid) || (allowReceipts && !m.readBy?.includes(currentUid)))
        );
        if (unread.length > 0) {
          unread.slice(-50).forEach((m) => {
            const patch: Record<string, unknown> = {
              deliveredTo: arrayUnion(currentUid),
              updatedAt: serverTimestamp(),
            };
            if (allowReceipts) patch.readBy = arrayUnion(currentUid);
            void updateDoc(doc(db, 'chats', selectedChatId, 'messages', m.id), patch).catch(() => undefined);
          });
        }
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, `chats/${selectedChatId}/messages`);
      }
    );
  }, [selectedChatId, currentUid, profile?.privacyReadReceipts]);

  // Listen to typing indicators for selected chat
  useEffect(() => {
    if (!selectedChatId) return;
    const q = query(collection(db, 'chats', selectedChatId, 'typing'), limit(20));
    return onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const others = snap.docs
          .map((d) => d.data() as TypingStatus)
          .filter((t) => {
            if (t.userId === currentUid || t.mode === 'idle') return false;
            const dt = tsToDate(t.updatedAt)?.getTime() || 0;
            return now - dt < 8000;
          });
        if (others.length > 0) {
          const first = others[0];
          const text = first.mode === 'recording' ? 'recording audio...' : 'typing...';
          setTypingByChat((prev) => ({
            ...prev,
            [selectedChatId]: others.length > 1 ? `${others.length} people typing...` : text,
          }));
        } else {
          setTypingByChat((prev) => {
            if (!(selectedChatId in prev)) return prev;
            const copy = { ...prev };
            delete copy[selectedChatId];
            return copy;
          });
        }
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) handleFirestoreError(err, OperationType.LIST, `chats/${selectedChatId}/typing`);
      }
    );
  }, [selectedChatId, currentUid]);

  // Load offline outbox on mount & auto-flush when online
  const refreshOutboxUI = useCallback(async () => {
    const items = await getOutboxItems();
    setPendingOutboxCount(items.length);
    setPendingMessages(
      items.map((entry) => ({
        ...entry.message,
        _pending: true,
        _localBlobId: entry.localBlobId,
        _createdAtMs: entry.createdAtMs,
      }))
    );
  }, []);

  const commitMessageToFirestore = useCallback(
    async (
      chatId: string,
      msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'>,
      disappearingSeconds: DisappearingOption
    ) => {
      const expiresAt =
        disappearingSeconds > 0
          ? Timestamp.fromDate(new Date(Date.now() + disappearingSeconds * 1000))
          : null;
      const docData: Record<string, unknown> = {
        id: msg.id,
        chatId,
        senderId: msg.senderId,
        senderName: msg.senderName.slice(0, 80),
        type: msg.type,
        text: (msg.text || '').slice(0, LIMITS.MESSAGE_TEXT_MAX),
        readBy: [msg.senderId],
        deliveredTo: [msg.senderId],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (msg.fileUrl) docData.fileUrl = msg.fileUrl.slice(0, 2000);
      if (msg.fileInlineData && msg.fileInlineData.length <= LIMITS.INLINE_MEDIA_MAX_CHARS) {
        docData.fileInlineData = msg.fileInlineData;
      }
      if (msg.fileName) docData.fileName = msg.fileName.slice(0, 200);
      if (msg.fileMime) docData.fileMime = msg.fileMime.slice(0, 120);
      if (msg.fileSize !== undefined) docData.fileSize = Math.min(100000000, Math.max(0, msg.fileSize));
      if (msg.audioDuration !== undefined) docData.audioDuration = Math.min(7200, Math.max(0, msg.audioDuration));
      if (msg.locationLat !== undefined) docData.locationLat = msg.locationLat;
      if (msg.locationLng !== undefined) docData.locationLng = msg.locationLng;
      if (msg.locationLabel) docData.locationLabel = msg.locationLabel.slice(0, 200);
      if (msg.contactName) docData.contactName = msg.contactName.slice(0, 100);
      if (msg.contactInfo) docData.contactInfo = msg.contactInfo.slice(0, 200);
      if (msg.replyToId) docData.replyToId = msg.replyToId;
      if (msg.replyToText) docData.replyToText = msg.replyToText.slice(0, 200);
      if (msg.replyToSender) docData.replyToSender = msg.replyToSender.slice(0, 80);
      if (msg.forwarded) docData.forwarded = true;
      if (expiresAt) docData.expiresAt = expiresAt;

      await setDoc(doc(db, 'chats', chatId, 'messages', msg.id), docData);

      const preview =
        msg.text ||
        (msg.type === 'image'
          ? 'Photo'
          : msg.type === 'video'
          ? 'Video'
          : msg.type === 'audio'
          ? 'Voice note'
          : msg.type === 'file'
          ? msg.fileName || 'Document'
          : msg.type === 'location'
          ? msg.locationLabel || 'Location'
          : msg.type === 'contact'
          ? msg.contactName || 'Contact'
          : '');

      await updateDoc(doc(db, 'chats', chatId), {
        lastMessageText: preview.slice(0, 300),
        lastMessageType: msg.type as MessageType,
        lastMessageSenderId: msg.senderId,
        lastMessageTime: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    },
    []
  );

  const flushOutbox = useCallback(async () => {
    if (flushingRef.current || !navigator.onLine) return;
    flushingRef.current = true;
    try {
      const items = await getOutboxItems();
      for (const entry of items) {
        try {
          const msgToSend = { ...entry.message };
          if (entry.localBlobId && !msgToSend.fileUrl && !msgToSend.fileInlineData) {
            const blob = await getLocalBlob(entry.localBlobId);
            if (blob) {
              const up = await uploadMediaWithFallback(
                `chats/${entry.chatId}/${msgToSend.id}_${msgToSend.fileName || 'file'}`,
                blob,
                msgToSend.fileMime || blob.type || 'application/octet-stream'
              );
              if (up.fileUrl) msgToSend.fileUrl = up.fileUrl;
              if (up.fileInlineData) msgToSend.fileInlineData = up.fileInlineData;
            }
          }
          await commitMessageToFirestore(entry.chatId, msgToSend, entry.disappearingSeconds);
          await removeOutboxItem(entry.id);
        } catch (err) {
          console.warn('Will retry queued message later:', err);
          break;
        }
      }
      await refreshOutboxUI();
    } finally {
      flushingRef.current = false;
    }
  }, [commitMessageToFirestore, refreshOutboxUI]);

  useEffect(() => {
    void refreshOutboxUI();
  }, [refreshOutboxUI]);

  useEffect(() => {
    if (isOnline) {
      void flushOutbox();
    }
  }, [isOnline, flushOutbox]);

  // Helper to send or queue offline
  const dispatchMessage = useCallback(
    async (
      chat: Chat,
      msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'>,
      localBlobId?: string
    ) => {
      if (profile?.soundEnabled !== false) playNotificationSound('send');
      if (!navigator.onLine) {
        await enqueueOutbox({
          id: msg.id,
          chatId: chat.id,
          message: msg,
          disappearingSeconds: chat.disappearingSeconds,
          localBlobId,
          createdAtMs: Date.now(),
        });
        await refreshOutboxUI();
        showToast('Saved offline — will send automatically when connected.');
        return;
      }
      try {
        await commitMessageToFirestore(chat.id, msg, chat.disappearingSeconds);
      } catch (err) {
        await enqueueOutbox({
          id: msg.id,
          chatId: chat.id,
          message: msg,
          disappearingSeconds: chat.disappearingSeconds,
          localBlobId,
          createdAtMs: Date.now(),
        });
        await refreshOutboxUI();
        handleFirestoreError(err, OperationType.CREATE, `chats/${chat.id}/messages/${msg.id}`);
      }
    },
    [commitMessageToFirestore, profile?.soundEnabled, refreshOutboxUI, showToast]
  );

  // Selected chat & merged messages (Firestore + pending offline queue)
  const selectedChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId) || null,
    [chats, selectedChatId]
  );

  const mergedMessages = useMemo(() => {
    if (!selectedChatId) return [];
    const serverIds = new Set(messages.map((m) => m.id));
    const localPending = pendingMessages.filter(
      (p) => p.chatId === selectedChatId && !serverIds.has(p.id)
    );
    return [...messages, ...localPending];
  }, [messages, pendingMessages, selectedChatId]);

  const [starredMessages, setStarredMessages] = useState<Message[]>([]);

  useEffect(() => {
    if (tab !== 'starred') return;
    let active = true;
    const loadStarred = async () => {
      const results: Message[] = [];
      for (const c of chats.slice(0, 20)) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'chats', c.id, 'messages'),
              where('starredBy', 'array-contains', currentUid),
              limit(30)
            )
          );
          snap.docs.forEach((d) => {
            const m = d.data() as Message;
            if (!m.deletedForEveryone) results.push(m);
          });
        } catch {
          // Ignore individual chat read failures while offline
        }
      }
      if (active) {
        results.sort((a, b) => (tsToDate(b.createdAt)?.getTime() || 0) - (tsToDate(a.createdAt)?.getTime() || 0));
        setStarredMessages(results);
      }
    };
    void loadStarred();
    return () => { active = false; };
  }, [tab, chats, currentUid]);

  // Chat actions
  const handleStartDirectChat = useCallback(
    async (targetUid: string | null) => {
      const chatId = targetUid ? getDirectChatId(currentUid, targetUid) : `self_${currentUid.slice(0, 40)}`;
      const existingChat = chats.find((c) => c.id === chatId);
      if (existingChat) {
        setSelectedChatId(chatId);
        setTab('chats');
        return;
      }
      const participants = targetUid ? [currentUid, targetUid] : [currentUid];
      try {
        await setDoc(doc(db, 'chats', chatId), {
          id: chatId,
          type: 'direct',
          name: '',
          description: '',
          photoURL: '',
          participantIds: participants,
          adminIds: [currentUid],
          createdBy: currentUid,
          lastMessageText: '',
          lastMessageType: '',
          lastMessageSenderId: '',
          disappearingSeconds: prefs.defaultDisappearingSeconds,
          wallpaper: prefs.defaultWallpaper || 'doodle',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSelectedChatId(chatId);
        setTab('chats');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
      }
    },
    [chats, currentUid, prefs.defaultDisappearingSeconds, prefs.defaultWallpaper]
  );

  const postSystemMessage = useCallback(
    async (chatId: string, text: string) => {
      const msgId = generateId('sys');
      const cleanText = text.slice(0, 300);
      try {
        await setDoc(doc(db, 'chats', chatId, 'messages', msgId), {
          id: msgId,
          chatId,
          senderId: currentUid,
          senderName: currentName.slice(0, 80),
          type: 'system',
          text: cleanText,
          readBy: [currentUid],
          deliveredTo: [currentUid],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'chats', chatId), {
          lastMessageText: cleanText,
          lastMessageType: 'system',
          lastMessageSenderId: currentUid,
          lastMessageTime: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal if offline or chat deleted
      }
    },
    [currentUid, currentName]
  );

  const handleCreateGroup = useCallback(
    async (name: string, description: string, memberIds: string[], photoURL = '') => {
      const chatId = generateId('grp');
      const inviteCode = generateId('inv');
      const participants = Array.from(new Set([currentUid, ...memberIds])).slice(0, 50);
      const cleanName = name.slice(0, 80);
      const cleanDesc = description.slice(0, 300);
      const cleanPhoto = photoURL.slice(0, LIMITS.PHOTO_URL_MAX);
      try {
        await setDoc(doc(db, 'chats', chatId), {
          id: chatId,
          type: 'group',
          name: cleanName,
          description: cleanDesc,
          photoURL: cleanPhoto,
          participantIds: participants,
          adminIds: [currentUid],
          createdBy: currentUid,
          lastMessageText: `${currentName} created group "${cleanName}"`,
          lastMessageType: 'system',
          lastMessageSenderId: currentUid,
          lastMessageTime: serverTimestamp(),
          disappearingSeconds: prefs.defaultDisappearingSeconds,
          wallpaper: prefs.defaultWallpaper || 'doodle',
          inviteCode,
          onlyAdminsEditInfo: true,
          onlyAdminsSendMessages: true,
          onlyAdminsAddMembers: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'groupInvites', inviteCode), {
          code: inviteCode,
          chatId,
          groupName: cleanName,
          groupPhoto: cleanPhoto,
          groupDescription: cleanDesc,
          memberCount: participants.length,
          createdBy: currentUid,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
        void postSystemMessage(chatId, `${currentName} created group "${cleanName}"`);
        setSelectedChatId(chatId);
        setTab('chats');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
      }
    },
    [currentUid, currentName, prefs.defaultDisappearingSeconds, prefs.defaultWallpaper, postSystemMessage]
  );

  const isGroupAdminOrCreator = useCallback(
    (chat: Chat | null | undefined) => {
      if (!chat || chat.type !== 'group') return true;
      return chat.createdBy === currentUid || chat.adminIds.includes(currentUid);
    },
    [currentUid]
  );

  const handleUpdateGroupInfo = useCallback(
    async (patch: { name?: string; description?: string; photoURL?: string }) => {
      if (!selectedChat || selectedChat.type !== 'group') return;
      if (!isGroupAdminOrCreator(selectedChat)) {
        showToast('Only the group admin or creator can edit this group.');
        return;
      }
      const update: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const notes: string[] = [];
      if (patch.name !== undefined) {
        const cleanName = patch.name.trim().slice(0, 80);
        if (!cleanName) return;
        update.name = cleanName;
        if (cleanName !== selectedChat.name) {
          notes.push(`${currentName} changed the group name to "${cleanName}"`);
        }
      }
      if (patch.description !== undefined) {
        const cleanDesc = patch.description.trim().slice(0, 300);
        update.description = cleanDesc;
        if (cleanDesc !== (selectedChat.description || '')) {
          notes.push(
            cleanDesc
              ? `${currentName} updated the group description`
              : `${currentName} removed the group description`
          );
        }
      }
      if (patch.photoURL !== undefined) {
        const cleanPhoto = patch.photoURL.slice(0, LIMITS.PHOTO_URL_MAX);
        update.photoURL = cleanPhoto;
        notes.push(
          cleanPhoto ? `${currentName} updated the group icon` : `${currentName} removed the group icon`
        );
      }
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id), update);
        for (const n of notes) {
          void postSystemMessage(selectedChat.id, n);
        }
        showToast('Group info updated');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`);
      }
    },
    [selectedChat, currentName, isGroupAdminOrCreator, postSystemMessage, showToast]
  );

  const handleUpdateGroupPermissions = useCallback(
    async (patch: {
      onlyAdminsEditInfo?: boolean;
      onlyAdminsSendMessages?: boolean;
      onlyAdminsAddMembers?: boolean;
    }) => {
      if (!selectedChat || selectedChat.type !== 'group') return;
      if (!isGroupAdminOrCreator(selectedChat)) {
        showToast('Only the group admin or creator can change group settings.');
        return;
      }
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id), {
          onlyAdminsEditInfo: true,
          onlyAdminsAddMembers: true,
          ...(patch.onlyAdminsSendMessages !== undefined
            ? { onlyAdminsSendMessages: patch.onlyAdminsSendMessages }
            : {}),
          updatedAt: serverTimestamp(),
        });
        if (
          patch.onlyAdminsSendMessages !== undefined &&
          patch.onlyAdminsSendMessages !== !!selectedChat.onlyAdminsSendMessages
        ) {
          const msg = patch.onlyAdminsSendMessages
            ? `${currentName} changed this group so only admins can send messages`
            : `${currentName} changed this group so all members can send messages`;
          void postSystemMessage(selectedChat.id, msg);
          showToast(
            patch.onlyAdminsSendMessages
              ? 'Only admins can send messages'
              : 'All members can send messages'
          );
        } else {
          showToast('Group permissions updated');
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`);
      }
    },
    [selectedChat, currentName, isGroupAdminOrCreator, postSystemMessage, showToast]
  );

  const handleGenerateGroupInvite = useCallback(
    async (reset = false): Promise<string | null> => {
      if (!selectedChat || selectedChat.type !== 'group') return null;
      if (!isGroupAdminOrCreator(selectedChat)) {
        showToast('Only the group admin or creator can manage invite links.');
        return null;
      }
      const oldCode = selectedChat.inviteCode || '';
      if (!reset && oldCode && oldCode.length >= 8) {
        try {
          const existingSnap = await getDoc(doc(db, 'groupInvites', oldCode));
          if (existingSnap.exists()) return oldCode;
        } catch {
          // fall through to create a new invite code
        }
      }
      const newCode = generateId('inv');
      try {
        await setDoc(doc(db, 'groupInvites', newCode), {
          code: newCode,
          chatId: selectedChat.id,
          groupName: (selectedChat.name || 'Group').slice(0, 80),
          groupPhoto: (selectedChat.photoURL || '').slice(0, LIMITS.PHOTO_URL_MAX),
          groupDescription: (selectedChat.description || '').slice(0, 300),
          memberCount: Math.min(50, Math.max(1, selectedChat.participantIds.length)),
          createdBy: currentUid,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'chats', selectedChat.id), {
          inviteCode: newCode,
          updatedAt: serverTimestamp(),
        });
        if (reset && oldCode && oldCode !== newCode) {
          await deleteDoc(doc(db, 'groupInvites', oldCode)).catch(() => undefined);
          void postSystemMessage(selectedChat.id, `${currentName} reset this group's invite link`);
          showToast('Invite link reset');
        }
        return newCode;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `groupInvites/${newCode}`);
        return null;
      }
    },
    [selectedChat, currentUid, currentName, isGroupAdminOrCreator, postSystemMessage, showToast]
  );

  const handleExitGroup = useCallback(async () => {
    if (!selectedChat || selectedChat.type !== 'group') return;
    const remaining = selectedChat.participantIds.filter((id) => id !== currentUid);
    try {
      if (remaining.length === 0) {
        if (selectedChat.inviteCode) {
          await deleteDoc(doc(db, 'groupInvites', selectedChat.inviteCode)).catch(() => undefined);
        }
        await deleteDoc(doc(db, 'chats', selectedChat.id));
      } else {
        const currentAdmins = selectedChat.adminIds.filter((id) => id !== currentUid && remaining.includes(id));
        const nextAdmins = currentAdmins.length > 0 ? currentAdmins : [remaining[0]];
        await postSystemMessage(selectedChat.id, `${currentName} left`);
        await updateDoc(doc(db, 'chats', selectedChat.id), {
          participantIds: remaining,
          adminIds: nextAdmins,
          updatedAt: serverTimestamp(),
        });
      }
      setSelectedChatId(null);
      setShowInfoDrawer(false);
      showToast('You left the group');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`);
    }
  }, [selectedChat, currentUid, currentName, postSystemMessage, showToast]);

  const handleJoinPendingInvite = useCallback(async () => {
    if (!pendingInvite || joiningInvite) return;
    setJoiningInvite(true);
    try {
      await updateDoc(doc(db, 'chats', pendingInvite.chatId), {
        participantIds: arrayUnion(currentUid),
        updatedAt: serverTimestamp(),
      });
      await postSystemMessage(
        pendingInvite.chatId,
        `${currentName} joined using this group's invite link`
      );
      const joinedChatId = pendingInvite.chatId;
      setPendingInvite(null);
      setInviteError(null);
      setTab('chats');
      setSelectedChatId(joinedChatId);
      window.location.hash = `#/chat/${joinedChatId}`;
      showToast(`Joined "${pendingInvite.groupName}"`);
    } catch {
      setInviteError('Unable to join this group. The invite link may have been reset or the group may be full.');
      setPendingInvite(null);
    } finally {
      setJoiningInvite(false);
    }
  }, [pendingInvite, joiningInvite, currentUid, currentName, postSystemMessage, showToast]);

  const handleSendText = useCallback(
    async (text: string, replyTo?: Message | null) => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group' && selectedChat.onlyAdminsSendMessages && !isGroupAdminOrCreator(selectedChat)) {
        showToast('Only admins can send messages in this group.');
        return;
      }
      const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: generateId('msg'),
        chatId: selectedChat.id,
        senderId: currentUid,
        senderName: currentName,
        type: 'text',
        text: text.slice(0, LIMITS.MESSAGE_TEXT_MAX),
        replyToId: replyTo?.id,
        replyToText: (replyTo?.text || replyTo?.fileName || replyTo?.type || '').slice(0, 200),
        replyToSender: replyTo?.senderName,
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      await dispatchMessage(selectedChat, msg);
    },
    [selectedChat, currentUid, currentName, dispatchMessage, isGroupAdminOrCreator, showToast]
  );

  const handleSendFile = useCallback(
    async (file: File, caption = '') => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group' && selectedChat.onlyAdminsSendMessages && !isGroupAdminOrCreator(selectedChat)) {
        showToast('Only admins can send messages in this group.');
        return;
      }
      if (file.size > LIMITS.STORAGE_MAX_BYTES) {
        showToast('File exceeds 15 MB limit.');
        return;
      }
      const msgId = generateId('msg');
      const localBlobId = `blob_${msgId}`;
      const mime = file.type || 'application/octet-stream';
      const type: MessageType = mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('video/')
        ? 'video'
        : mime.startsWith('audio/')
        ? 'audio'
        : 'file';

      // Cache locally immediately in IndexedDB for offline access
      await saveLocalBlob(localBlobId, file, file.name, mime);

      let fileUrl: string | undefined;
      let fileInlineData: string | undefined;
      if (navigator.onLine) {
        setUploadingPct(5);
        const up = await uploadMediaWithFallback(
          `chats/${selectedChat.id}/${msgId}_${file.name}`,
          file,
          mime,
          (pct) => setUploadingPct(pct)
        );
        fileUrl = up.fileUrl;
        fileInlineData = up.fileInlineData;
        setUploadingPct(null);
        if (!fileUrl && !fileInlineData) {
          showToast('Saved locally on this device. Enable Firebase Storage for large files across devices.');
        }
      }

      const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: msgId,
        chatId: selectedChat.id,
        senderId: currentUid,
        senderName: currentName,
        type,
        text: caption.slice(0, LIMITS.MESSAGE_TEXT_MAX),
        fileUrl,
        fileInlineData,
        fileName: file.name.slice(0, 200),
        fileMime: mime.slice(0, 120),
        fileSize: file.size,
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      await dispatchMessage(selectedChat, msg, localBlobId);
    },
    [selectedChat, currentUid, currentName, dispatchMessage, isGroupAdminOrCreator, showToast]
  );

  const handleSendVoice = useCallback(
    async (blob: Blob, durationSec: number, mime: string) => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group' && selectedChat.onlyAdminsSendMessages && !isGroupAdminOrCreator(selectedChat)) {
        showToast('Only admins can send messages in this group.');
        return;
      }
      const msgId = generateId('msg');
      const localBlobId = `blob_${msgId}`;
      const ext = mime.includes('mp4') ? 'm4a' : 'webm';
      const fileName = `voice_${Date.now()}.${ext}`;
      await saveLocalBlob(localBlobId, blob, fileName, mime);

      let fileUrl: string | undefined;
      let fileInlineData: string | undefined;
      if (navigator.onLine) {
        setUploadingPct(15);
        const up = await uploadMediaWithFallback(`chats/${selectedChat.id}/${fileName}`, blob, mime, (p) =>
          setUploadingPct(p)
        );
        fileUrl = up.fileUrl;
        fileInlineData = up.fileInlineData;
        setUploadingPct(null);
      }

      const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: msgId,
        chatId: selectedChat.id,
        senderId: currentUid,
        senderName: currentName,
        type: 'audio',
        text: '',
        fileUrl,
        fileInlineData,
        fileName,
        fileMime: mime,
        fileSize: blob.size,
        audioDuration: durationSec,
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      await dispatchMessage(selectedChat, msg, localBlobId);
    },
    [selectedChat, currentUid, currentName, dispatchMessage, isGroupAdminOrCreator, showToast]
  );

  const handleSendLocation = useCallback(() => {
    if (!selectedChat) return;
    if (selectedChat.type === 'group' && selectedChat.onlyAdminsSendMessages && !isGroupAdminOrCreator(selectedChat)) {
      showToast('Only admins can send messages in this group.');
      return;
    }
    if (!navigator.geolocation) {
      showToast('Location is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
          id: generateId('msg'),
          chatId: selectedChat.id,
          senderId: currentUid,
          senderName: currentName,
          type: 'location',
          text: '',
          locationLat: pos.coords.latitude,
          locationLng: pos.coords.longitude,
          locationLabel: 'Current Location',
          readBy: [currentUid],
          deliveredTo: [currentUid],
        };
        void dispatchMessage(selectedChat, msg);
      },
      () => showToast('Location permission denied.')
    );
  }, [selectedChat, currentUid, currentName, dispatchMessage, isGroupAdminOrCreator, showToast]);

  const handleSendContact = useCallback(
    (name: string, info: string) => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group' && selectedChat.onlyAdminsSendMessages && !isGroupAdminOrCreator(selectedChat)) {
        showToast('Only admins can send messages in this group.');
        return;
      }
      const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: generateId('msg'),
        chatId: selectedChat.id,
        senderId: currentUid,
        senderName: currentName,
        type: 'contact',
        text: '',
        contactName: name,
        contactInfo: info,
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      void dispatchMessage(selectedChat, msg);
    },
    [selectedChat, currentUid, currentName, dispatchMessage, isGroupAdminOrCreator, showToast]
  );

  const handleTypingChange = useCallback(
    (mode: 'typing' | 'recording' | 'idle') => {
      if (!selectedChat || !navigator.onLine) return;
      void setDoc(doc(db, 'chats', selectedChat.id, 'typing', currentUid), {
        userId: currentUid,
        displayName: currentName.slice(0, 80),
        mode,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    },
    [selectedChat, currentUid, currentName]
  );

  const handleReact = useCallback(
    async (msg: Message, emoji: string) => {
      if (!selectedChat) return;
      const curr = { ...(msg.reactions || {}) };
      if (curr[currentUid] === emoji) {
        delete curr[currentUid];
      } else {
        curr[currentUid] = emoji;
      }
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id, 'messages', msg.id), {
          reactions: curr,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}/messages/${msg.id}`);
      }
    },
    [selectedChat, currentUid]
  );

  const handleStar = useCallback(
    async (msg: Message) => {
      if (!selectedChat) return;
      const already = (msg.starredBy || []).includes(currentUid);
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id, 'messages', msg.id), {
          starredBy: already ? arrayRemove(currentUid) : arrayUnion(currentUid),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}/messages/${msg.id}`);
      }
    },
    [selectedChat, currentUid]
  );

  const handlePinMessage = useCallback(
    async (msg: Message) => {
      if (!selectedChat) return;
      if (selectedChat.type === 'group' && !isGroupAdminOrCreator(selectedChat)) {
        showToast('Only the group admin or creator can pin messages.');
        return;
      }
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id), {
          pinnedMessageId: msg.id,
          pinnedMessageText: (msg.text || msg.fileName || msg.type).slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        showToast('Message pinned');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`);
      }
    },
    [selectedChat, isGroupAdminOrCreator, showToast]
  );

  const handleUnpin = useCallback(async () => {
    if (!selectedChat) return;
    if (selectedChat.type === 'group' && !isGroupAdminOrCreator(selectedChat)) {
      showToast('Only the group admin or creator can unpin messages.');
      return;
    }
    try {
      await updateDoc(doc(db, 'chats', selectedChat.id), {
        pinnedMessageId: '',
        pinnedMessageText: '',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`);
    }
  }, [selectedChat, isGroupAdminOrCreator, showToast]);

  const handleEditMessage = useCallback(
    async (msg: Message, newText: string) => {
      if (!selectedChat) return;
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id, 'messages', msg.id), {
          text: newText.slice(0, LIMITS.MESSAGE_TEXT_MAX),
          edited: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}/messages/${msg.id}`);
      }
    },
    [selectedChat]
  );

  const handleDeleteForMe = useCallback(
    async (msg: Message) => {
      if (!selectedChat) return;
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id, 'messages', msg.id), {
          deletedFor: arrayUnion(currentUid),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}/messages/${msg.id}`);
      }
    },
    [selectedChat, currentUid]
  );

  const handleDeleteForEveryone = useCallback(
    async (msg: Message) => {
      if (!selectedChat) return;
      try {
        await updateDoc(doc(db, 'chats', selectedChat.id, 'messages', msg.id), {
          text: '',
          fileUrl: '',
          fileInlineData: '',
          deletedForEveryone: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}/messages/${msg.id}`);
      }
    },
    [selectedChat]
  );

  const handleForwardMessage = useCallback(
    async (targetChatId: string) => {
      if (!forwardingMsg) return;
      const targetChat = chats.find((c) => c.id === targetChatId);
      if (!targetChat) return;
      const copy: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: generateId('msg'),
        chatId: targetChatId,
        senderId: currentUid,
        senderName: currentName,
        type: forwardingMsg.type,
        text: forwardingMsg.text,
        fileUrl: forwardingMsg.fileUrl,
        fileInlineData: forwardingMsg.fileInlineData,
        fileName: forwardingMsg.fileName,
        fileMime: forwardingMsg.fileMime,
        fileSize: forwardingMsg.fileSize,
        audioDuration: forwardingMsg.audioDuration,
        locationLat: forwardingMsg.locationLat,
        locationLng: forwardingMsg.locationLng,
        locationLabel: forwardingMsg.locationLabel,
        contactName: forwardingMsg.contactName,
        contactInfo: forwardingMsg.contactInfo,
        forwarded: true,
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      await dispatchMessage(targetChat, copy);
      showToast('Message forwarded');
    },
    [forwardingMsg, chats, currentUid, currentName, dispatchMessage, showToast]
  );

  // Toggle user list settings (pin/mute/archive/block)
  const toggleProfileList = useCallback(
    async (key: 'pinnedChats' | 'mutedChats' | 'archivedChats' | 'blockedUsers', id: string) => {
      const curr = new Set(profile?.[key] || []);
      if (curr.has(id)) curr.delete(id);
      else curr.add(id);
      await updateProfileSettings({ [key]: Array.from(curr) });
    },
    [profile, updateProfileSettings]
  );

  const handleClearChat = useCallback(async () => {
    if (!selectedChat) return;
    await Promise.all(
      messages.slice(-100).map((m) =>
        updateDoc(doc(db, 'chats', selectedChat.id, 'messages', m.id), {
          deletedFor: arrayUnion(currentUid),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined)
      )
    );
    showToast('Chat cleared for you');
  }, [selectedChat, messages, currentUid, showToast]);

  const handlePickCustomWallpaper = useCallback(
    async (file: File) => {
      if (!selectedChatId) return;
      if (!file.type.startsWith('image/')) {
        showToast('Please choose an image file.');
        return;
      }
      try {
        const key = `wallpaper_${currentUid}_${selectedChatId}`;
        await saveLocalBlob(key, file, file.name, file.type || 'image/jpeg');
        const url = URL.createObjectURL(file);
        setCustomWallpaperUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        showToast('Chat background updated');
      } catch {
        showToast('Could not save background image on this device.');
      }
    },
    [currentUid, selectedChatId, showToast]
  );

  const handleRemoveCustomWallpaper = useCallback(async () => {
    if (!selectedChatId) return;
    try {
      const key = `wallpaper_${currentUid}_${selectedChatId}`;
      await deleteLocalBlob(key).catch(() => undefined);
      setCustomWallpaperUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      showToast('Custom background removed');
    } catch {
      showToast('Could not remove background image.');
    }
  }, [currentUid, selectedChatId, showToast]);

  const handleDeleteChatById = useCallback(
    async (chatId: string) => {
      try {
        await deleteDoc(doc(db, 'chats', chatId));
        if (selectedChatIdRef.current === chatId) {
          setSelectedChatId(null);
          setShowInfoDrawer(false);
        }
        await deleteLocalBlob(`wallpaper_${currentUid}_${chatId}`).catch(() => undefined);
        showToast('Chat deleted');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `chats/${chatId}`);
      }
    },
    [currentUid, showToast]
  );

  const handleDeleteChat = useCallback(async () => {
    if (!selectedChat) return;
    await handleDeleteChatById(selectedChat.id);
  }, [selectedChat, handleDeleteChatById]);

  // Call lifecycle handlers
  const teardownCall = useCallback((playHangupTone = false) => {
    const endingId = activeCallIdRef.current || callControllerRef.current?.callId || null;
    stopRingtoneRef.current?.();
    stopRingtoneRef.current = null;
    stopOutgoingRingtoneRef.current?.();
    stopOutgoingRingtoneRef.current = null;
    if (outgoingTimeoutRef.current) {
      window.clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }
    if (
      playHangupTone &&
      soundEnabledRef.current &&
      endingId &&
      hangupTonePlayedForRef.current !== endingId
    ) {
      hangupTonePlayedForRef.current = endingId;
      playCallTone('hangup');
    }
    if (callDurationTimerRef.current) window.clearInterval(callDurationTimerRef.current);
    callDurationTimerRef.current = null;
    callControllerRef.current?.cleanup();
    callControllerRef.current = null;
    activeCallIdRef.current = null;
    connectedTonePlayedForRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setActiveCall(null);
    setIncomingCall(null);
    setCallMode(null);
    setCallDuration(0);
    setCallConnectionState(null);
    setCallNotice(null);
    setCallMinimized(false);
    setRingerSilenced(false);
  }, []);

  useEffect(() => {
    teardownCallRef.current = teardownCall;
  }, [teardownCall]);

  const recordCallEventInChat = useCallback(
    async (call: CallSession | null, outcome: 'ended' | 'missed' | 'declined', durationSec: number) => {
      if (!call || !call.id || loggedCallEndedIdsRef.current.has(call.id)) return;
      loggedCallEndedIdsRef.current.add(call.id);
      const otherUid = call.callerId === currentUid ? call.receiverId : call.callerId;
      const targetChatId = call.chatId || getDirectChatId(currentUid, otherUid);
      const existing = chatsRef.current.find((c) => c.id === targetChatId);
      if (!existing) return;
      const kindLabel = call.type === 'video' ? 'Video call' : 'Voice call';
      const label =
        outcome === 'ended' && durationSec > 0
          ? `${kindLabel} · ${formatDuration(durationSec)}`
          : outcome === 'declined'
          ? `Declined ${call.type === 'video' ? 'video' : 'voice'} call`
          : `Missed ${call.type === 'video' ? 'video' : 'voice'} call`;
      await postSystemMessage(targetChatId, label);
    },
    [currentUid, postSystemMessage]
  );

  const handleStartCall = useCallback(
    async (targetUid: string, type: 'audio' | 'video', chatId = '') => {
      const receiver = publicUsers[targetUid];
      if (!receiver) {
        showToast('Contact is unavailable right now.');
        return;
      }
      if (callControllerRef.current) {
        showToast('You are already in a call.');
        return;
      }
      const resolvedChatId = chatId || getDirectChatId(currentUid, targetUid);
      hangupTonePlayedForRef.current = null;
      connectedTonePlayedForRef.current = null;
      setCallNotice(null);
      setCallMinimized(false);
      setRingerSilenced(false);
      setCallConnectionState('new');
      const { stream, error } = await getUserMediaSafe(type);
      if (error) setCallNotice(error);
      setLocalStream(stream);
      setCallMode('outgoing');

      const controller = await startOutgoingCall({
        caller: { uid: currentUid, displayName: currentName, photoURL: currentPhoto },
        receiver,
        chatId: resolvedChatId,
        type,
        localStream: stream,
        onRemoteStream: (rs) => setRemoteStream(rs),
        onLocalStreamChanged: (ls) => setLocalStream(ls),
        onConnectionState: (st) => setCallConnectionState(st),
        onCallUpdate: (callData) => {
          setActiveCall(callData);
          if (callData.status === 'accepted') {
            if (outgoingTimeoutRef.current) {
              window.clearTimeout(outgoingTimeoutRef.current);
              outgoingTimeoutRef.current = null;
            }
            stopOutgoingRingtoneRef.current?.();
            stopOutgoingRingtoneRef.current = null;
            if (soundEnabledRef.current && connectedTonePlayedForRef.current !== callData.id) {
              connectedTonePlayedForRef.current = callData.id;
              playCallTone('connect');
            }
            setCallMode('active');
            if (!callDurationTimerRef.current) {
              callDurationTimerRef.current = window.setInterval(() => setCallDuration((s) => s + 1), 1000);
            }
          } else if (['declined', 'ended', 'missed'].includes(callData.status)) {
            if (callData.status === 'declined') showToast(`${receiver.displayName} declined the call.`);
            teardownCall(true);
          }
        },
      });
      callControllerRef.current = controller;
      activeCallIdRef.current = controller.callId;
      reactionSeqRef.current = 0;

      // WhatsApp 45-second no-answer auto-timeout
      outgoingTimeoutRef.current = window.setTimeout(() => {
        if (activeCallIdRef.current === controller.callId && callDurationRef.current === 0) {
          void updateCallStatus(controller.callId, 'missed', 0);
          void recordCallEventInChat(
            {
              id: controller.callId,
              chatId: resolvedChatId,
              callerId: currentUid,
              receiverId: receiver.uid,
              participantIds: [currentUid, receiver.uid],
              type,
              status: 'missed',
              durationSeconds: 0,
            },
            'missed',
            0
          );
          showToast('No answer');
          teardownCall(true);
        }
      }, 45000);

      setActiveCall({
        id: controller.callId,
        chatId: resolvedChatId,
        callerId: currentUid,
        callerName: currentName,
        callerPhoto: currentPhoto,
        receiverId: receiver.uid,
        receiverName: receiver.displayName,
        receiverPhoto: receiver.photoURL,
        participantIds: [currentUid, receiver.uid],
        type,
        status: 'ringing',
        calleeRinging: false,
        durationSeconds: 0,
      });
    },
    [publicUsers, currentUid, currentName, currentPhoto, teardownCall, showToast, recordCallEventInChat]
  );

  const handleAcceptCall = useCallback(async () => {
    if (!incomingCall) return;
    stopRingtoneRef.current?.();
    stopRingtoneRef.current = null;
    hangupTonePlayedForRef.current = null;
    setRingerSilenced(false);
    setCallMinimized(false);
    activeCallIdRef.current = incomingCall.id;
    reactionSeqRef.current = incomingCall.lastReaction?.seq || 0;
    if (soundEnabledRef.current && connectedTonePlayedForRef.current !== incomingCall.id) {
      connectedTonePlayedForRef.current = incomingCall.id;
      playCallTone('connect');
    }
    setCallConnectionState('connecting');
    const { stream, error } = await getUserMediaSafe(incomingCall.type);
    if (error) setCallNotice(error);
    setLocalStream(stream);
    setActiveCall(incomingCall);
    setCallMode('active');
    callDurationTimerRef.current = window.setInterval(() => setCallDuration((s) => s + 1), 1000);

    const controller = await acceptIncomingCall({
      call: incomingCall,
      myUid: currentUid,
      localStream: stream,
      onRemoteStream: (rs) => setRemoteStream(rs),
      onLocalStreamChanged: (ls) => setLocalStream(ls),
      onConnectionState: (st) => setCallConnectionState(st),
      onCallUpdate: (callData) => {
        setActiveCall(callData);
        if (['ended', 'declined', 'missed'].includes(callData.status)) {
          teardownCall(true);
        }
      },
    });
    callControllerRef.current = controller;
  }, [incomingCall, currentUid, teardownCall]);

  const handleDeclineCall = useCallback(async () => {
    stopRingtoneRef.current?.();
    stopRingtoneRef.current = null;
    if (incomingCall) {
      activeCallIdRef.current = incomingCall.id;
      await updateCallStatus(incomingCall.id, 'declined', 0);
      await recordCallEventInChat(incomingCall, 'declined', 0);
    }
    teardownCall(true);
  }, [incomingCall, teardownCall, recordCallEventInChat]);

  const handleQuickReplyDecline = useCallback(
    async (text: string) => {
      const targetCall = incomingCall;
      if (!targetCall) return;
      stopRingtoneRef.current?.();
      stopRingtoneRef.current = null;
      activeCallIdRef.current = targetCall.id;
      await updateCallStatus(targetCall.id, 'declined', 0);
      teardownCall(true);

      const chatId = targetCall.chatId || getDirectChatId(currentUid, targetCall.callerId);
      let targetChat = chatsRef.current.find((c) => c.id === chatId);
      if (!targetChat) {
        const newChatData = {
          id: chatId,
          type: 'direct' as const,
          name: '',
          description: '',
          photoURL: '',
          participantIds: [currentUid, targetCall.callerId],
          adminIds: [currentUid],
          createdBy: currentUid,
          lastMessageText: '',
          lastMessageType: '' as const,
          lastMessageSenderId: '',
          disappearingSeconds: prefs.defaultDisappearingSeconds,
          wallpaper: prefs.defaultWallpaper || 'doodle',
        };
        try {
          await setDoc(doc(db, 'chats', chatId), {
            ...newChatData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          targetChat = newChatData;
        } catch {
          showToast('Call declined');
          return;
        }
      }
      if (!targetChat) return;
      await dispatchMessage(targetChat, {
        id: generateId('msg'),
        chatId,
        senderId: currentUid,
        senderName: currentName,
        type: 'text',
        text: text.slice(0, LIMITS.MESSAGE_TEXT_MAX),
        readBy: [currentUid],
        deliveredTo: [currentUid],
      });
      setSelectedChatId(chatId);
      setTab('chats');
      showToast('Replied and declined call');
    },
    [incomingCall, currentUid, currentName, prefs.defaultDisappearingSeconds, prefs.defaultWallpaper, dispatchMessage, teardownCall, showToast]
  );

  const handleEndCall = useCallback(async () => {
    const endingDoc = activeCall;
    const id = endingDoc?.id || callControllerRef.current?.callId;
    const finalDur = callDurationRef.current;
    const outcome = finalDur > 0 ? 'ended' : 'missed';
    if (id) {
      activeCallIdRef.current = id;
      await updateCallStatus(id, outcome, finalDur);
      if (endingDoc) {
        await recordCallEventInChat(endingDoc, outcome, finalDur);
      }
    }
    teardownCall(true);
  }, [activeCall, teardownCall, recordCallEventInChat]);

  const handleOpenCallChat = useCallback(async () => {
    const c = callMode === 'incoming' ? incomingCall : activeCall;
    if (!c) return;
    const otherUid = c.callerId === currentUid ? c.receiverId : c.callerId;
    if (callMode === 'active') setCallMinimized(true);
    await handleStartDirectChat(otherUid);
  }, [callMode, incomingCall, activeCall, currentUid, handleStartDirectChat]);

  const handleCopyActiveCallLink = useCallback(async () => {
    const c = activeCall || incomingCall;
    const linkType = c?.type || 'video';
    const base = typeof window !== 'undefined' ? window.location.href.split('#')[0] : '';
    const link = `${base}#/call/${linkType}/${currentUid}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast('Call link copied');
    } catch {
      showToast('Could not copy call link');
    }
  }, [activeCall, incomingCall, currentUid, showToast]);

  const handledUpgradeAtRef = useRef<number>(0);

  const handleRequestVideoUpgrade = useCallback(async () => {
    const c = activeCall;
    if (!c || c.type === 'video' || !callControllerRef.current) return;
    await requestVideoUpgrade(c.id, currentUid);
    showToast('Asked to switch to video call');
  }, [activeCall, currentUid, showToast]);

  const handleRespondVideoUpgrade = useCallback(
    async (accept: boolean) => {
      const c = activeCall;
      if (!c) return;
      const fromId = c.videoUpgradeRequest?.fromId || '';
      if (!accept) {
        await respondVideoUpgrade(c.id, fromId, 'declined');
        return;
      }
      if (callControllerRef.current) {
        const res = await callControllerRef.current.attachLocalVideoTrack();
        if (!res.ok) {
          showToast(res.error || 'Camera permission denied.');
          await respondVideoUpgrade(c.id, fromId, 'declined');
          return;
        }
      }
      await respondVideoUpgrade(c.id, fromId, 'accepted');
      showToast('Switched to video call');
    },
    [activeCall, showToast]
  );

  // When the peer accepts or declines our voice->video switch request, complete SDP renegotiation cleanly once
  useEffect(() => {
    const req = activeCall?.videoUpgradeRequest;
    if (!req || req.fromId !== currentUid || !activeCall || req.at <= handledUpgradeAtRef.current) return;
    if (req.status === 'accepted') {
      handledUpgradeAtRef.current = req.at;
      if (callControllerRef.current) {
        void callControllerRef.current.upgradeToVideo(currentUid).then((res) => {
          if (!res.ok) showToast(res.error || 'Could not start camera.');
        });
      }
    } else if (req.status === 'declined') {
      handledUpgradeAtRef.current = req.at;
      showToast('Video switch declined');
    }
  }, [activeCall, currentUid, showToast]);

  const handleToggleCallHold = useCallback(
    async (nextHold: boolean) => {
      const c = activeCall;
      if (!c) return;
      callControllerRef.current?.setHold(nextHold);
      await setCallHoldState(c.id, c.onHoldBy, currentUid, nextHold);
    },
    [activeCall, currentUid]
  );

  const handleToggleHandRaise = useCallback(
    async (nextRaised: boolean) => {
      const c = activeCall;
      if (!c) return;
      await setCallHandRaised(c.id, c.handRaisedBy, currentUid, nextRaised);
    },
    [activeCall, currentUid]
  );

  const handleSendCallReaction = useCallback(
    async (emoji: string) => {
      const c = activeCall;
      if (!c) return;
      reactionSeqRef.current = Math.max(reactionSeqRef.current, c.lastReaction?.seq || 0) + 1;
      await sendCallReaction(c.id, emoji, currentUid, currentName, reactionSeqRef.current);
    },
    [activeCall, currentUid, currentName]
  );

  const handleClearCallLog = useCallback(async () => {
    const toDelete = [...calls];
    await Promise.all(toDelete.map((c) => deleteDoc(doc(db, 'calls', c.id)).catch(() => undefined)));
    showToast('Call log cleared');
  }, [calls, showToast]);

  // Status handlers
  const handlePostTextStatus = async (text: string, bgColor: string) => {
    const id = generateId('st');
    const expiresAt = Timestamp.fromDate(new Date(Date.now() + 86400 * 1000));
    try {
      await setDoc(doc(db, 'statuses', id), {
        id,
        userId: currentUid,
        userName: currentName.slice(0, 80),
        userPhoto: currentPhoto.slice(0, LIMITS.PHOTO_URL_MAX),
        type: 'text',
        text: text.slice(0, LIMITS.STATUS_TEXT_MAX),
        bgColor,
        viewerIds: [],
        expiresAt,
        createdAt: serverTimestamp(),
      });
      showToast('Status posted');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `statuses/${id}`);
    }
  };

  const persistLocalStatuses = (next: Array<StatusPost & { createdMs: number; expiresMs: number }>) => {
    setLocalStatuses(next);
    try {
      localStorage.setItem(localStatusesKey, JSON.stringify(next.slice(0, 30)));
    } catch {
      // ignore quota
    }
  };

  const handlePostMediaStatus = async (file: File, caption: string, durationMs?: number) => {
    const id = generateId('st');
    const isVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v|mkv|avi|3gp|3g2|ogv|ogg|wmv|flv|ts|mts|m2ts)$/i.test(file.name || '');
    const mime = file.type || (isVideo ? 'video/mp4' : 'image/jpeg');

    // Always cache locally in IndexedDB so large video statuses preview & play immediately with sound
    await saveLocalBlob(`status_${id}`, file, file.name, mime).catch(() => undefined);

    const up = await uploadMediaWithFallback(`statuses/${currentUid}/${id}_${file.name}`, file, mime);
    const expiresMs = Date.now() + 86400 * 1000;
    const expiresAt = Timestamp.fromDate(new Date(expiresMs));

    if (!up.fileUrl && !up.fileInlineData) {
      const localId = `local_${id}`;
      await saveLocalBlob(`status_${localId}`, file, file.name, mime).catch(() => undefined);
      await deleteLocalBlob(`status_${id}`).catch(() => undefined);
      const localPost: StatusPost & { createdMs: number; expiresMs: number } = {
        id: localId,
        userId: currentUid,
        userName: currentName.slice(0, 80),
        userPhoto: currentPhoto.slice(0, LIMITS.PHOTO_URL_MAX),
        type: isVideo ? 'video' : 'image',
        caption: caption.slice(0, LIMITS.CAPTION_MAX),
        durationMs: durationMs && durationMs >= 1000 ? Math.min(600000, Math.round(durationMs)) : undefined,
        viewerIds: [],
        createdMs: Date.now(),
        expiresMs,
      };
      persistLocalStatuses([localPost, ...localStatuses]);
      showToast('Video status saved on this device with sound (enable Firebase Storage to share across devices).');
      return;
    }

    try {
      const docData: Record<string, unknown> = {
        id,
        userId: currentUid,
        userName: currentName.slice(0, 80),
        userPhoto: currentPhoto.slice(0, LIMITS.PHOTO_URL_MAX),
        type: isVideo ? 'video' : 'image',
        mediaUrl: up.fileUrl || '',
        mediaInlineData: up.fileInlineData || '',
        caption: caption.slice(0, LIMITS.CAPTION_MAX),
        viewerIds: [],
        expiresAt,
        createdAt: serverTimestamp(),
      };
      if (durationMs && durationMs >= 1000) {
        docData.durationMs = Math.min(600000, Math.round(durationMs));
      }
      await setDoc(doc(db, 'statuses', id), docData);
      showToast('Status posted');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `statuses/${id}`);
    }
  };

  const mergedStatuses = useMemo(() => {
    const now = Date.now();
    const locals: StatusPost[] = localStatuses
      .filter((s) => s.expiresMs > now)
      .map((s) => ({
        ...s,
        createdAt: Timestamp.fromMillis(s.createdMs),
        expiresAt: Timestamp.fromMillis(s.expiresMs),
      }));
    return [...locals, ...statuses];
  }, [localStatuses, statuses]);

  const handleSendBroadcast = async (memberIds: string[], text: string) => {
    let sentCount = 0;
    for (const targetUid of memberIds) {
      await handleStartDirectChat(targetUid);
      const chatId = getDirectChatId(currentUid, targetUid);
      const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
        id: generateId('msg'),
        chatId,
        senderId: currentUid,
        senderName: currentName,
        type: 'text',
        text: text.slice(0, LIMITS.MESSAGE_TEXT_MAX),
        readBy: [currentUid],
        deliveredTo: [currentUid],
      };
      try {
        await commitMessageToFirestore(chatId, msg, prefs.defaultDisappearingSeconds);
        sentCount += 1;
      } catch {
        // continue sending remaining broadcast recipients
      }
    }
    showToast(`Broadcast sent to ${sentCount} contact${sentCount === 1 ? '' : 's'}`);
  };

  const handleArchiveAllChats = async (archive: boolean) => {
    const ids = archive ? chats.map((c) => c.id).slice(0, 50) : [];
    await updateProfileSettings({ archivedChats: ids });
  };

  const handleReplyToStatus = async (status: StatusPost, replyText: string) => {
    await handleStartDirectChat(status.userId);
    const chatId = getDirectChatId(currentUid, status.userId);
    const msg: Omit<Message, 'createdAt' | 'updatedAt' | 'expiresAt'> = {
      id: generateId('msg'),
      chatId,
      senderId: currentUid,
      senderName: currentName,
      type: 'text',
      text: replyText.slice(0, LIMITS.MESSAGE_TEXT_MAX),
      replyToId: status.id,
      replyToText: (status.text || status.caption || 'Status update').slice(0, 200),
      replyToSender: `${status.userName}'s status`,
      readBy: [currentUid],
      deliveredTo: [currentUid],
    };
    await commitMessageToFirestore(chatId, msg, 0).catch(() => undefined);
    showToast('Reply sent');
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof MessageCircle }> = [
    { id: 'chats', label: 'Chats', icon: MessageCircle },
    { id: 'status', label: 'Status', icon: CircleDashed },
    { id: 'calls', label: 'Calls', icon: Phone },
    { id: 'starred', label: 'Starred', icon: Star },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const isDark = document.documentElement.classList.contains('dark');
  const activeCallDoc = callMode === 'incoming' ? incomingCall : activeCall;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#f0f2f5] text-[#111b21] md:flex-row dark:bg-[#111b21] dark:text-[#e9edef]">
      {/* Desktop slim navigation rail */}
      <nav className="hidden w-[64px] shrink-0 flex-col items-center justify-between border-r border-black/8 bg-[#f0f2f5] py-3 md:flex dark:border-white/10 dark:bg-[#202c33]">
        <div className="flex flex-col items-center gap-2">
          <img src="./icon.svg" alt="WhatsApp Me" className="mb-3 h-9 w-9 rounded-lg shadow-xs" />
          {navItems.slice(0, 4).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                title={label}
                aria-label={id === 'chats' && totalUnreadMessages > 0 ? `${label} (${totalUnreadMessages} unread)` : label}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                  active
                    ? 'bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]'
                    : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
                }`}
              >
                <Icon className="h-5 w-5" />
                {id === 'chats' && totalUnreadMessages > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#25d366] px-1 text-[10px] font-bold leading-none text-white tabular-nums shadow-xs dark:bg-[#00a884] dark:text-[#111b21]">
                    {totalUnreadMessages > 99 ? '99+' : totalUnreadMessages}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => void updateProfileSettings({ theme: isDark ? 'light' : 'dark' })}
            aria-label="Toggle theme"
            title="Toggle light/dark mode"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            aria-label="Settings"
            title="Settings"
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              tab === 'settings'
                ? 'bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]'
                : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
            }`}
          >
            <Settings className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => setTab('settings')} className="mt-1" title={currentName}>
            <Avatar src={currentPhoto} name={currentName} size="sm" />
          </button>
        </div>
      </nav>

      {/* Main content area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tab === 'chats' && (
          <>
            <div className={`${selectedChat ? 'hidden md:flex' : 'flex'} h-full w-full md:w-auto`}>
              <ChatListSidebar
                chats={chats}
                publicUsers={publicUsers}
                typingMap={typingByChat}
                unreadCounts={unreadByChat}
                currentUid={currentUid}
                profile={profile}
                selectedChatId={selectedChatId}
                isOnline={isOnline}
                pendingOutboxCount={pendingOutboxCount}
                showNotifBanner={
                  !notifBannerDismissed &&
                  (notifPermission === 'default' ||
                    devicePermissions.microphone === 'prompt' ||
                    devicePermissions.camera === 'prompt')
                }
                onEnableNotifications={() => void handleEnableNotifications()}
                onOpenPermissions={() => setShowPermissionsModal(true)}
                onDismissNotifBanner={handleDismissNotifBanner}
                onSelectChat={(id) => {
                  setSelectedChatId(id);
                  setShowInfoDrawer(false);
                  setUnreadByChat((prev) => (prev[id] ? { ...prev, [id]: 0 } : prev));
                }}
                onOpenNewChat={(mode) => {
                  setNewChatInitialMode(mode || 'direct');
                  setShowNewChat(true);
                }}
                onTogglePin={(id) => void toggleProfileList('pinnedChats', id)}
                onToggleArchive={(id) => void toggleProfileList('archivedChats', id)}
                onToggleMute={(id) => void toggleProfileList('mutedChats', id)}
                onDeleteChat={(id) => void handleDeleteChatById(id)}
                onPreviewProfile={setPreviewProfile}
              />
            </div>

            {selectedChat ? (
              <>
                <ChatView
                  chat={selectedChat}
                  messages={mergedMessages}
                  publicUsers={publicUsers}
                  typingLabel={typingByChat[selectedChat.id] || null}
                  currentUid={currentUid}
                  enterToSend={profile?.enterToSend !== false}
                  readReceiptsEnabled={profile?.privacyReadReceipts !== false}
                  uploadingPct={uploadingPct}
                  customWallpaperUrl={customWallpaperUrl}
                  onPreviewProfile={setPreviewProfile}
                  onBack={() => setSelectedChatId(null)}
                  onOpenInfo={() => setShowInfoDrawer((v) => !v)}
                  onStartCall={(callType) => {
                    const info = getChatDisplayInfo(selectedChat, currentUid, publicUsers);
                    if (info.otherUser) void handleStartCall(info.otherUser.uid, callType, selectedChat.id);
                  }}
                  onSendText={handleSendText}
                  onEditMessage={handleEditMessage}
                  onSendFile={handleSendFile}
                  onSendVoice={handleSendVoice}
                  onSendLocation={handleSendLocation}
                  onSendContact={handleSendContact}
                  onTypingChange={handleTypingChange}
                  onReact={handleReact}
                  onStar={handleStar}
                  onPin={handlePinMessage}
                  onUnpin={handleUnpin}
                  onForward={(m) => setForwardingMsg(m)}
                  onDeleteForMe={handleDeleteForMe}
                  onDeleteForEveryone={handleDeleteForEveryone}
                  onOpenMedia={(src, type, caption, fileName) => setLightbox({ src, type, caption, fileName })}
                  onToggleAdminOnlySend={(onlyAdmins) =>
                    void handleUpdateGroupPermissions({ onlyAdminsSendMessages: onlyAdmins })
                  }
                />

                {showInfoDrawer && (
                  <InfoDrawer
                    chat={selectedChat}
                    messages={mergedMessages}
                    publicUsers={publicUsers}
                    currentUid={currentUid}
                    profile={profile}
                    customWallpaperUrl={customWallpaperUrl}
                    onPickCustomWallpaper={(f) => void handlePickCustomWallpaper(f)}
                    onRemoveCustomWallpaper={() => void handleRemoveCustomWallpaper()}
                    onPreviewProfile={setPreviewProfile}
                    onClose={() => setShowInfoDrawer(false)}
                    onSetDisappearing={(sec) => {
                      if (selectedChat.type === 'group' && !isGroupAdminOrCreator(selectedChat)) {
                        showToast('Only the group admin or creator can change group settings.');
                        return;
                      }
                      void updateDoc(doc(db, 'chats', selectedChat.id), {
                        disappearingSeconds: sec,
                        updatedAt: serverTimestamp(),
                      });
                    }}
                    onSetWallpaper={(wp) => {
                      if (selectedChat.type === 'group' && !isGroupAdminOrCreator(selectedChat)) {
                        showToast('Only the group admin or creator can change group wallpaper.');
                        return;
                      }
                      void updateDoc(doc(db, 'chats', selectedChat.id), {
                        wallpaper: wp,
                        updatedAt: serverTimestamp(),
                      });
                    }}
                    onTogglePinChat={() => void toggleProfileList('pinnedChats', selectedChat.id)}
                    onToggleMuteChat={() => void toggleProfileList('mutedChats', selectedChat.id)}
                    onToggleArchiveChat={() => void toggleProfileList('archivedChats', selectedChat.id)}
                    onToggleBlockUser={(uid) => void toggleProfileList('blockedUsers', uid)}
                    onClearChat={() => void handleClearChat()}
                    onDeleteChat={() => void handleDeleteChat()}
                    onExitGroup={() => void handleExitGroup()}
                    onUpdateGroupInfo={handleUpdateGroupInfo}
                    onUpdateGroupPermissions={handleUpdateGroupPermissions}
                    onGenerateGroupInvite={handleGenerateGroupInvite}
                    onAddGroupMember={(uid) => {
                      if (!isGroupAdminOrCreator(selectedChat)) {
                        showToast('Only the group admin or creator can add members.');
                        return;
                      }
                      const targetName = publicUsers[uid]?.displayName || 'Member';
                      void updateDoc(doc(db, 'chats', selectedChat.id), {
                        participantIds: arrayUnion(uid),
                        updatedAt: serverTimestamp(),
                      })
                        .then(() => postSystemMessage(selectedChat.id, `${currentName} added ${targetName}`))
                        .catch((err) => handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`));
                    }}
                    onRemoveGroupMember={(uid) => {
                      if (!isGroupAdminOrCreator(selectedChat)) {
                        showToast('Only the group admin or creator can remove members.');
                        return;
                      }
                      if (uid === selectedChat.createdBy) {
                        showToast('The group creator cannot be removed.');
                        return;
                      }
                      const targetName = publicUsers[uid]?.displayName || 'Member';
                      const remainingAdmins = selectedChat.adminIds.filter((id) => id !== uid);
                      if (remainingAdmins.length === 0) {
                        showToast('Promote another admin before removing the last admin.');
                        return;
                      }
                      void updateDoc(doc(db, 'chats', selectedChat.id), {
                        participantIds: arrayRemove(uid),
                        adminIds: arrayRemove(uid),
                        updatedAt: serverTimestamp(),
                      })
                        .then(() => postSystemMessage(selectedChat.id, `${currentName} removed ${targetName}`))
                        .catch((err) => handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`));
                    }}
                    onToggleGroupAdmin={(uid) => {
                      if (!isGroupAdminOrCreator(selectedChat)) {
                        showToast('Only the group admin or creator can manage admins.');
                        return;
                      }
                      if (uid === selectedChat.createdBy) {
                        showToast('The group creator always remains an admin.');
                        return;
                      }
                      const targetName = publicUsers[uid]?.displayName || 'Member';
                      const isAdm = selectedChat.adminIds.includes(uid);
                      if (isAdm && selectedChat.adminIds.length <= 1) {
                        showToast('A group must have at least one admin.');
                        return;
                      }
                      void updateDoc(doc(db, 'chats', selectedChat.id), {
                        adminIds: isAdm ? arrayRemove(uid) : arrayUnion(uid),
                        updatedAt: serverTimestamp(),
                      })
                        .then(() =>
                          postSystemMessage(
                            selectedChat.id,
                            isAdm ? `${targetName} is no longer an admin` : `${targetName} is now an admin`
                          )
                        )
                        .catch((err) => handleFirestoreError(err, OperationType.UPDATE, `chats/${selectedChat.id}`));
                    }}
                    onOpenMedia={(src, type, caption, fileName) => setLightbox({ src, type, caption, fileName })}
                  />
                )}
              </>
            ) : (
              <div className="hidden flex-1 flex-col items-center justify-center bg-[#f0f2f5] px-8 text-center md:flex dark:bg-[#222e35]">
                <img src="./icon.svg" alt="WhatsApp Me" className="h-16 w-16 rounded-2xl shadow-xs" />
                <h2 className="mt-6 text-2xl font-light text-[#41525d] dark:text-[#e9edef]">WhatsApp Me</h2>
                <p className="mt-2 max-w-md text-sm text-[#667781] dark:text-[#8696a0]">
                  Send and receive messages, voice notes, photos, videos, and documents in real time — or start an audio or video call. Works online and offline across all your devices.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewChat(true)}
                  className="mt-6 min-h-[42px] rounded-lg bg-[#008069] px-5 text-sm font-medium text-white hover:bg-[#006d59]"
                >
                  Start a conversation
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'status' && (
          <StatusView
            statuses={mergedStatuses}
            publicUsers={publicUsers}
            currentUid={currentUid}
            onPostTextStatus={handlePostTextStatus}
            onPostMediaStatus={handlePostMediaStatus}
            onMarkViewed={(id) => {
              if (!id.startsWith('local_')) {
                void updateDoc(doc(db, 'statuses', id), { viewerIds: arrayUnion(currentUid) }).catch(() => undefined);
              }
            }}
            onDeleteStatus={(id) => {
              void deleteLocalBlob(`status_${id}`).catch(() => undefined);
              if (id.startsWith('local_')) {
                persistLocalStatuses(localStatuses.filter((s) => s.id !== id));
              } else {
                void deleteDoc(doc(db, 'statuses', id)).catch(() => undefined);
              }
            }}
            onReplyToStatus={(st, txt) => void handleReplyToStatus(st, txt)}
          />
        )}

        {tab === 'calls' && (
          <CallsHistoryView
            calls={calls}
            publicUsers={publicUsers}
            currentUid={currentUid}
            onCallBack={(targetUid, callType) => void handleStartCall(targetUid, callType)}
            onDeleteCall={(id) => void deleteDoc(doc(db, 'calls', id)).catch(() => undefined)}
            onClearCallLog={() => void handleClearCallLog()}
            onNotify={showToast}
          />
        )}

        {tab === 'starred' && (
          <StarredView
            messages={starredMessages}
            chats={chats}
            publicUsers={publicUsers}
            currentUid={currentUid}
            onJumpToChat={(chatId) => {
              setSelectedChatId(chatId);
              setTab('chats');
            }}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            chats={chats}
            calls={calls}
            publicUsers={publicUsers}
            onArchiveAllChats={handleArchiveAllChats}
            onPrefsChanged={setPrefs}
          />
        )}
      </div>

      {/* Mobile bottom tab bar (hidden when inside an active chat on mobile) */}
      {!(tab === 'chats' && selectedChat) && (
        <nav className="pb-safe grid h-16 shrink-0 grid-cols-5 items-center border-t border-black/8 bg-white md:hidden dark:border-white/10 dark:bg-[#202c33]">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#008069] dark:text-[#00a884]' : 'text-[#54656f] dark:text-[#8696a0]'
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="h-5 w-5" />
                  {id === 'chats' && totalUnreadMessages > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#25d366] px-1 text-[9px] font-bold leading-none text-white tabular-nums dark:bg-[#00a884] dark:text-[#111b21]">
                      {totalUnreadMessages > 99 ? '99+' : totalUnreadMessages}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Modals & Overlays */}
      {showNewChat && (
        <NewChatModal
          currentUid={currentUid}
          publicUsers={publicUsers}
          initialMode={newChatInitialMode}
          onClose={() => setShowNewChat(false)}
          onStartDirect={(uid) => void handleStartDirectChat(uid)}
          onStartCall={(uid, type) => void handleStartCall(uid, type)}
          onCreateGroup={(n, d, m, p) => void handleCreateGroup(n, d, m, p)}
          onSendBroadcast={(ids, msg) => void handleSendBroadcast(ids, msg)}
        />
      )}

      {(pendingInvite || inviteError) && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-[#202c33]">
            {pendingInvite ? (
              <>
                <div className="mx-auto flex justify-center">
                  <Avatar
                    src={pendingInvite.groupPhoto}
                    name={pendingInvite.groupName || 'Group'}
                    size="xl"
                  />
                </div>
                <p className="mt-4 text-xs font-medium uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                  Group invite
                </p>
                <h3 className="mt-1 text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">
                  {pendingInvite.groupName}
                </h3>
                {pendingInvite.groupDescription && (
                  <p className="mt-1.5 text-xs leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                    {pendingInvite.groupDescription}
                  </p>
                )}
                {pendingInvite.memberCount && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
                    <Users className="h-3.5 w-3.5" />
                    {pendingInvite.memberCount} member{pendingInvite.memberCount === 1 ? '' : 's'}
                  </p>
                )}
                <div className="mt-6 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingInvite(null);
                      setInviteError(null);
                      if (window.location.hash.startsWith('#/join-group/')) window.location.hash = '';
                    }}
                    className="flex-1 rounded-lg border border-black/15 py-2.5 text-sm font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={joiningInvite}
                    onClick={() => void handleJoinPendingInvite()}
                    className="flex-1 rounded-lg bg-[#008069] py-2.5 text-sm font-semibold text-white hover:bg-[#006d59] disabled:opacity-50"
                  >
                    {joiningInvite ? 'Joining...' : 'Join group'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">Invite unavailable</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#54656f] dark:text-[#aebac1]">{inviteError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setInviteError(null);
                    if (window.location.hash.startsWith('#/join-group/')) window.location.hash = '';
                  }}
                  className="mt-5 w-full rounded-lg bg-[#008069] py-2.5 text-sm font-semibold text-white hover:bg-[#006d59]"
                >
                  Close
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {appLocked && prefs.appLockEnabled && prefs.appLockPinHash && (
        <AppLockScreen
          expectedPinHash={prefs.appLockPinHash}
          onUnlock={() => setAppLocked(false)}
        />
      )}

      {forwardingMsg && (
        <ForwardModal
          message={forwardingMsg}
          chats={chats}
          publicUsers={publicUsers}
          currentUid={currentUid}
          onForward={(targetId) => void handleForwardMessage(targetId)}
          onClose={() => setForwardingMsg(null)}
        />
      )}

      {lightbox && (
        <MediaLightbox
          src={lightbox.src}
          type={lightbox.type}
          caption={lightbox.caption}
          fileName={lightbox.fileName}
          onClose={() => setLightbox(null)}
        />
      )}

      {pendingCallLink && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xs rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-[#202c33]">
            <div className="mx-auto flex justify-center">
              <Avatar
                src={publicUsers[pendingCallLink.targetUid]?.photoURL}
                name={publicUsers[pendingCallLink.targetUid]?.displayName || 'Contact'}
                size="lg"
              />
            </div>
            <p className="mt-3 text-xs font-medium uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
              {pendingCallLink.type === 'video' ? 'Video call link' : 'Voice call link'}
            </p>
            <h3 className="mt-1 text-base font-semibold">
              {publicUsers[pendingCallLink.targetUid]?.displayName || 'Contact'}
            </h3>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingCallLink(null);
                  if (window.location.hash.startsWith('#/call/')) window.location.hash = '';
                }}
                className="flex-1 rounded-lg border border-black/15 py-2 text-xs font-semibold hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingCallLink;
                  setPendingCallLink(null);
                  if (window.location.hash.startsWith('#/call/')) window.location.hash = '';
                  void handleStartCall(target.targetUid, target.type);
                }}
                className="flex-1 rounded-lg bg-[#008069] py-2 text-xs font-semibold text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
              >
                Join call
              </button>
            </div>
          </div>
        </div>
      )}

      {activeCallDoc && callMode && (
        <CallOverlay
          call={activeCallDoc}
          currentUid={currentUid}
          mode={callMode}
          pc={callControllerRef.current?.pc ?? null}
          localStream={localStream}
          remoteStream={remoteStream}
          durationSec={callDuration}
          connectionState={callConnectionState}
          notice={callNotice}
          ringerSilenced={ringerSilenced}
          minimized={callMinimized}
          onMinimizedChange={setCallMinimized}
          onAccept={() => void handleAcceptCall()}
          onDecline={() => void handleDeclineCall()}
          onQuickReplyDecline={(txt) => void handleQuickReplyDecline(txt)}
          onSilenceRinger={() => setRingerSilenced((v) => !v)}
          onRemindLater={() => {
            showToast('Reminder set — call declined for now.');
            void handleDeclineCall();
          }}
          onEnd={() => void handleEndCall()}
          onOpenChat={() => void handleOpenCallChat()}
          onCopyCallLink={() => void handleCopyActiveCallLink()}
          onToggleMute={() => callControllerRef.current?.toggleMute() ?? true}
          onToggleCamera={() => callControllerRef.current?.toggleCamera() ?? true}
          onSwitchCamera={async () => await callControllerRef.current?.switchCamera()}
          onToggleScreenShare={async () => await callControllerRef.current?.toggleScreenShare()}
          onRequestVideoUpgrade={() => void handleRequestVideoUpgrade()}
          onRespondVideoUpgrade={(accept) => void handleRespondVideoUpgrade(accept)}
          onToggleHold={(nextHold) => void handleToggleCallHold(nextHold)}
          onToggleHandRaise={(nextRaised) => void handleToggleHandRaise(nextRaised)}
          onSendReaction={(emoji) => void handleSendCallReaction(emoji)}
        />
      )}

      {previewProfile && (
        <ProfilePreviewModal
          target={previewProfile}
          onClose={() => setPreviewProfile(null)}
        />
      )}

      {showPermissionsModal && (
        <DevicePermissionsModal
          onClose={() => setShowPermissionsModal(false)}
          onStatusChange={(next) => {
            setDevicePermissions(next);
            setNotifPermission(next.notifications === 'prompt' ? 'default' : next.notifications);
          }}
          onNotify={showToast}
        />
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 z-[120] -translate-x-1/2 rounded-lg bg-[#111b21] px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-white dark:text-[#111b21]">
          {toast}
        </div>
      )}
    </div>
  );
}
