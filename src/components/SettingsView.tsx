import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  ArrowLeft,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  Globe,
  HardDrive,
  HelpCircle,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { DevicePermissionsPanel } from './DevicePermissionsPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import {
  hashPin,
  loadAppPreferences,
  playRingtonePreview,
  playTonePreview,
  saveAppPreferences,
  SUPPORTED_LANGUAGES,
  type AutoDownloadRules,
  type AutoLockOption,
  type FontSizeOption,
  type LocalAppPreferences,
  type MediaQualityOption,
  type MessageTone,
  type RingtoneStyle,
} from '../lib/appPreferences';
import { buildInviteUrl } from '../lib/googleContacts';
import { clearLocalMediaCache, getOfflineCacheStats } from '../lib/offlineDb';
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
  type CallSession,
  type Chat,
  type DisappearingOption,
  type PublicUser,
} from '../types';

type SettingsSection =
  | 'menu'
  | 'profile'
  | 'account'
  | 'privacy'
  | 'permissions'
  | 'chats'
  | 'notifications'
  | 'storage'
  | 'accessibility'
  | 'language'
  | 'help';

interface SettingsViewProps {
  chats?: Chat[];
  calls?: CallSession[];
  publicUsers?: Record<string, PublicUser>;
  onArchiveAllChats?: (archive: boolean) => Promise<void>;
  onPrefsChanged?: (prefs: LocalAppPreferences) => void;
}

const COUNTRY_CODES = [
  { code: '+1', label: 'US / CA (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+233', label: 'GH (+233)' },
  { code: '+234', label: 'NG (+234)' },
  { code: '+27', label: 'ZA (+27)' },
  { code: '+254', label: 'KE (+254)' },
  { code: '+91', label: 'IN (+91)' },
  { code: '+49', label: 'DE (+49)' },
  { code: '+33', label: 'FR (+33)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+61', label: 'AU (+61)' },
];

const FAQ_ITEMS = [
  {
    q: 'How do I find my SIM or Gmail contacts?',
    a: 'Open New Chat → Phone book. Tap Gmail contacts to sync your Google & Gmail contacts with permission, SIM / Device on mobile Chrome, or Import .vcf/.csv. Registered friends show at the top and everyone else gets an invite link.',
  },
  {
    q: 'How do video statuses and pause work?',
    a: 'Any video format can be uploaded and previewed with sound enabled by default. Click or press and hold anywhere on the status screen to pause both the video and timer; release to continue.',
  },
  {
    q: 'Does WhatsApp Me work offline?',
    a: 'Yes. Messages drafted offline queue in your browser and send automatically as soon as your connection returns. Cached media stays accessible offline.',
  },
  {
    q: 'How do I install WhatsApp Me on my phone or desktop?',
    a: 'Tap Install App inside Settings or your browser menu. It installs as a standalone app named WhatsApp Me with the orange-red and light-green WM icon.',
  },
];

function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsView({
  chats = [],
  calls = [],
  publicUsers = {},
  onArchiveAllChats,
  onPrefsChanged,
}: SettingsViewProps) {
  const {
    user,
    profile,
    savedAccounts,
    authError,
    isSwitchingAccount,
    clearAuthError,
    updateProfileSettings,
    switchAccount,
    removeSavedAccount,
    signOut,
    deleteMyAccount,
  } = useAuth();

  const [section, setSection] = useState<SettingsSection>('menu');
  const [search, setSearch] = useState('');
  const [prefs, setPrefs] = useState<LocalAppPreferences>(() => loadAppPreferences());

  const [name, setName] = useState(profile?.displayName || user?.displayName || '');
  const [about, setAbout] = useState(profile?.about || '');
  const [countryCode, setCountryCode] = useState('+1');
  const [localPhone, setLocalPhone] = useState('');
  const [changeNumberNew, setChangeNumberNew] = useState('');
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  // Two-step & App Lock PIN forms
  const [twoStepInput, setTwoStepInput] = useState('');
  const [twoStepHintInput, setTwoStepHintInput] = useState('');
  const [appLockInput, setAppLockInput] = useState('');

  // Delete Account Modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // FAQ accordion
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [faqQuery, setFaqQuery] = useState('');

  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [cacheStats, setCacheStats] = useState<{ blobs: number; outbox: number; approxBytes: number }>({
    blobs: 0,
    outbox: 0,
    approxBytes: 0,
  });

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(profile?.displayName || user?.displayName || '');
    setAbout(profile?.about || '');
    const rawPhone = (profile?.phoneNumber || '').trim();
    if (rawPhone) {
      const match = COUNTRY_CODES.find((c) => rawPhone.startsWith(c.code));
      if (match) {
        setCountryCode(match.code);
        setLocalPhone(rawPhone.slice(match.code.length).trim());
      } else {
        setLocalPhone(rawPhone);
      }
    }
  }, [profile?.displayName, profile?.about, profile?.phoneNumber, user?.displayName]);

  useEffect(() => {
    void getOfflineCacheStats().then(setCacheStats);
  }, [section]);

  const flash = (msg: string) => {
    setSavedToast(msg);
    window.setTimeout(() => setSavedToast((c) => (c === msg ? null : c)), 2500);
  };

  const patchPrefs = (partial: Partial<LocalAppPreferences>, toast?: string) => {
    const next = saveAppPreferences({ ...prefs, ...partial });
    setPrefs(next);
    onPrefsChanged?.(next);
    if (toast) flash(toast);
  };

  const fullPhone = useMemo(() => {
    const cleaned = localPhone.trim();
    if (!cleaned) return '';
    return cleaned.startsWith('+') ? cleaned : `${countryCode} ${cleaned}`;
  }, [countryCode, localPhone]);

  const handleSaveProfile = async () => {
    await updateProfileSettings({ displayName: name, about, phoneNumber: fullPhone });
    flash('Profile updated');
  };

  const handleSavePhoneOnly = async () => {
    await updateProfileSettings({ phoneNumber: fullPhone });
    flash(fullPhone ? 'Phone number saved' : 'Phone number cleared');
  };

  const handleChangeNumber = async () => {
    const next = changeNumberNew.trim();
    if (!next) return;
    const formatted = next.startsWith('+') ? next : `${countryCode} ${next}`;
    await updateProfileSettings({ phoneNumber: formatted });
    setChangeNumberNew('');
    flash(`Number updated to ${formatted}`);
  };

  const handleAvatarUpload = async (file: File) => {
    if (!user) return;
    setAvatarBusy(true);
    try {
      const uploaded = await uploadMediaWithFallback(`avatars/${user.uid}.jpg`, file, file.type || 'image/jpeg');
      if (uploaded.fileUrl && uploaded.fileUrl.length <= LIMITS.PHOTO_URL_MAX) {
        await updateProfileSettings({ photoURL: uploaded.fileUrl });
        flash('Profile photo updated');
        return;
      }
      const tiny = await compressImageBlob(file, 160, 0.72);
      const dataUrl = await blobToDataURL(tiny);
      if (dataUrl.length <= LIMITS.PHOTO_URL_MAX) {
        await updateProfileSettings({ photoURL: dataUrl });
        flash('Profile photo updated');
      } else {
        const smaller = await compressImageBlob(file, 112, 0.58);
        const smallUrl = await blobToDataURL(smaller);
        await updateProfileSettings({ photoURL: smallUrl.slice(0, LIMITS.PHOTO_URL_MAX) });
        flash('Profile photo updated');
      }
    } catch {
      flash('Could not update photo. Try a smaller image.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    await updateProfileSettings({ photoURL: '' });
    flash('Profile photo removed');
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      flash('Notifications are not supported in this browser.');
      return;
    }
    const res = await Notification.requestPermission();
    setNotifPermission(res);
    flash(res === 'granted' ? 'Notifications enabled' : 'Notifications blocked by browser');
  };

  const handleTestNotification = () => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('WhatsApp Me', {
        body: 'Notifications are working properly.',
        icon: './pwa-192x192.png',
      });
    } else {
      flash('Enable browser notifications first');
    }
  };

  const handleExportAccountInfo = () => {
    downloadJsonFile(`whatsapp-me-account-info-${Date.now()}.json`, {
      exportedAt: new Date().toISOString(),
      account: {
        uid: user?.uid,
        email: user?.email,
        displayName: profile?.displayName,
        about: profile?.about,
        phoneNumber: profile?.phoneNumber,
      },
      privacy: {
        lastSeen: profile?.privacyLastSeen,
        photo: profile?.privacyPhoto,
        about: prefs.aboutPrivacy,
        status: prefs.statusPrivacy,
        groups: prefs.groupsPrivacy,
        readReceipts: profile?.privacyReadReceipts,
        defaultTimer: prefs.defaultDisappearingSeconds,
      },
      chatsCount: chats.length,
      callsCount: calls.length,
      savedAccountsCount: savedAccounts.length,
    });
    flash('Account info report downloaded');
  };

  const handleExportChatsBackup = () => {
    downloadJsonFile(`whatsapp-me-chats-backup-${Date.now()}.json`, {
      exportedAt: new Date().toISOString(),
      chats: chats.map((c) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        description: c.description,
        participantIds: c.participantIds,
        lastMessageText: c.lastMessageText,
        disappearingSeconds: c.disappearingSeconds,
      })),
      calls: calls.map((c) => ({
        id: c.id,
        type: c.type,
        status: c.status,
        durationSeconds: c.durationSeconds,
      })),
    });
    flash('Chats backup exported');
  };

  const handleInviteFriend = async () => {
    if (!user) return;
    const url = buildInviteUrl(user.uid);
    const text = `Join me on WhatsApp Me! Message, share videos/files, post statuses, and call me here: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join WhatsApp Me', text, url });
        return;
      } catch {
        // fallback to copy
      }
    }
    await navigator.clipboard?.writeText(text);
    flash('Invite link copied to clipboard');
  };

  const menuRows: Array<{
    id: SettingsSection;
    title: string;
    subtitle: string;
    icon: typeof KeyRound;
  }> = [
    { id: 'account', title: 'Account', subtitle: 'Phone number, two-step PIN, switch account, delete', icon: KeyRound },
    { id: 'privacy', title: 'Privacy', subtitle: 'Last seen, status, blocked contacts, app lock', icon: Lock },
    { id: 'permissions', title: 'Permissions', subtitle: 'Microphone, camera, and notification panel', icon: ShieldCheck },
    { id: 'chats', title: 'Chats', subtitle: 'Theme, wallpapers, font size, backup, archive', icon: MessageSquare },
    { id: 'notifications', title: 'Notifications', subtitle: 'Message & call tones, vibrate, desktop alerts', icon: Bell },
    { id: 'storage', title: 'Storage and data', subtitle: 'Network usage, auto-download, upload quality', icon: HardDrive },
    { id: 'accessibility', title: 'Accessibility', subtitle: 'Contrast, reduce animations, text size', icon: Accessibility },
    { id: 'language', title: 'App language', subtitle: SUPPORTED_LANGUAGES.find((l) => l.code === prefs.language)?.label || 'English', icon: Globe },
    { id: 'help', title: 'Help', subtitle: 'Help center, system status, privacy, app info', icon: HelpCircle },
  ];

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return menuRows;
    return menuRows.filter((r) => r.title.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, prefs.language]);

  const currentAvatar = profile?.photoURL ?? user?.photoURL ?? '';
  const showDetailOnMobile = section !== 'menu';

  const renderAutoDownloadGroup = (
    title: string,
    key: 'autoDownloadWifi' | 'autoDownloadMobile' | 'autoDownloadRoaming'
  ) => {
    const rules: AutoDownloadRules = prefs[key];
    return (
      <div className="rounded-xl border border-black/8 p-3.5 dark:border-white/10">
        <div className="text-xs font-semibold">{title}</div>
        <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
          {(['photos', 'audio', 'videos', 'documents'] as const).map((field) => (
            <label key={field} className="flex cursor-pointer items-center gap-2 capitalize">
              <input
                type="checkbox"
                checked={rules[field]}
                onChange={(e) =>
                  patchPrefs({
                    [key]: { ...rules, [field]: e.target.checked },
                  } as Partial<LocalAppPreferences>)
                }
                className="h-4 w-4 accent-[#008069]"
              />
              {field}
            </label>
          ))}
        </div>
      </div>
    );
  };

  const renderDetail = () => {
    switch (section) {
      case 'profile':
        return (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="relative">
                <Avatar src={currentAvatar} name={name || 'User'} size="xl" />
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => photoInputRef.current?.click()}
                  aria-label="Change profile photo"
                  className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full bg-[#008069] text-white shadow-sm hover:bg-[#006d59] disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => photoInputRef.current?.click()}
                  className="font-medium text-[#008069] hover:underline dark:text-[#00a884]"
                >
                  {avatarBusy ? 'Uploading...' : 'Change photo'}
                </button>
                {currentAvatar && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAvatar()}
                    className="text-rose-600 hover:underline dark:text-rose-400"
                  >
                    Remove photo
                  </button>
                )}
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAvatarUpload(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium text-[#008069] dark:text-[#00a884]">Your name</label>
                <input
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/15 bg-transparent px-3 py-2.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#008069] dark:text-[#00a884]">About</label>
                <input
                  type="text"
                  maxLength={200}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/15 bg-transparent px-3 py-2.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#008069] dark:text-[#00a884]">Phone number</label>
                <div className="mt-1 flex gap-2">
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="rounded-lg border border-black/15 bg-transparent px-2 py-2.5 text-xs focus:border-[#008069] focus:outline-none dark:border-white/15 dark:bg-[#202c33]"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    maxLength={24}
                    value={localPhone}
                    onChange={(e) => setLocalPhone(e.target.value)}
                    placeholder="555 123 4567"
                    className="min-w-0 flex-1 rounded-lg border border-black/15 bg-transparent px-3 py-2.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleSaveProfile()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#008069] text-sm font-semibold text-white hover:bg-[#006d59]"
              >
                <Check className="h-4 w-4" /> Save profile
              </button>
            </div>
          </div>
        );

      case 'account':
        return (
          <div className="space-y-6">
            {/* Phone Number & Change Number */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                Phone number
              </h3>
              <div className="flex gap-2">
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="rounded-lg border border-black/15 bg-transparent px-2 py-2 text-xs dark:border-white/15 dark:bg-[#202c33]"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>{c.code}</option>
                  ))}
                </select>
                <input
                  type="tel"
                  value={localPhone}
                  onChange={(e) => setLocalPhone(e.target.value)}
                  placeholder="Phone number"
                  className="min-w-0 flex-1 rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
                <button
                  type="button"
                  onClick={() => void handleSavePhoneOnly()}
                  className="shrink-0 rounded-lg bg-[#008069] px-4 text-xs font-semibold text-white hover:bg-[#006d59]"
                >
                  Save
                </button>
              </div>
              {profile?.phoneNumber && (
                <div className="space-y-2 rounded-xl bg-[#f0f2f5] p-3 text-xs dark:bg-[#202c33]">
                  <div>Linked: <span className="font-mono font-medium">{profile.phoneNumber}</span></div>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={changeNumberNew}
                      onChange={(e) => setChangeNumberNew(e.target.value)}
                      placeholder="Change to new number..."
                      className="min-w-0 flex-1 rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#111b21]"
                    />
                    <button
                      type="button"
                      disabled={!changeNumberNew.trim()}
                      onClick={() => void handleChangeNumber()}
                      className="rounded-lg border border-[#008069] px-3 py-1.5 font-medium text-[#008069] disabled:opacity-40 dark:border-[#00a884] dark:text-[#00a884]"
                    >
                      Change
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Account Switcher */}
            <div className="space-y-3 border-t border-black/8 pt-5 dark:border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                  Switch account
                </h3>
                <button
                  type="button"
                  disabled={isSwitchingAccount}
                  onClick={() => void switchAccount()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#008069] hover:underline disabled:opacity-50 dark:text-[#00a884]"
                >
                  <UserPlus className="h-3.5 w-3.5" /> {isSwitchingAccount ? 'Switching...' : 'Add account'}
                </button>
              </div>

              {authError && (
                <div className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                  <span>{authError}</span>
                  <button type="button" onClick={clearAuthError} aria-label="Dismiss error" className="shrink-0 opacity-70 hover:opacity-100">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {savedAccounts.map((acct) => {
                  const isCurrent = acct.uid === user?.uid;
                  return (
                    <div
                      key={acct.uid}
                      className={`flex items-center gap-3 rounded-xl border p-3 ${
                        isCurrent
                          ? 'border-[#008069]/40 bg-[#008069]/6 dark:border-[#00a884]/40 dark:bg-[#00a884]/10'
                          : 'border-black/10 hover:bg-black/3 dark:border-white/10 dark:hover:bg-white/5'
                      }`}
                    >
                      <Avatar src={acct.photoURL} name={acct.displayName} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{acct.displayName}</div>
                        <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                          {acct.phoneNumber || acct.email}
                        </div>
                      </div>
                      {isCurrent ? (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#008069] text-white dark:bg-[#00a884]">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSwitchingAccount}
                            onClick={() => void switchAccount(acct.email)}
                            className="rounded-lg bg-[#008069] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#006d59] disabled:opacity-50"
                          >
                            {isSwitchingAccount ? '...' : 'Switch'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSavedAccount(acct.uid)}
                            aria-label="Remove saved account"
                            className="rounded-full p-1 text-[#667781] hover:bg-black/10 dark:text-[#8696a0]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  disabled={isSwitchingAccount}
                  onClick={() => void switchAccount()}
                  className="flex min-h-[42px] w-full items-center gap-2.5 rounded-xl border border-dashed border-black/20 px-3 text-xs font-medium text-[#008069] hover:bg-black/3 disabled:opacity-50 dark:border-white/20 dark:text-[#00a884] dark:hover:bg-white/5"
                >
                  <Plus className="h-4 w-4" />
                  {isSwitchingAccount ? 'Opening Google account chooser...' : 'Add or switch to another Google account'}
                </button>
              </div>
            </div>

            {/* Two-step verification */}
            <div className="space-y-3 border-t border-black/8 pt-5 dark:border-white/10">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                Two-step verification
              </h3>
              {prefs.twoStepEnabled ? (
                <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-3 text-xs dark:bg-emerald-950/30">
                  <div>
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300">Enabled (6-digit PIN)</div>
                    {prefs.twoStepHint && <div className="text-emerald-700/80 dark:text-emerald-200/70">Hint: {prefs.twoStepHint}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => patchPrefs({ twoStepEnabled: false, twoStepPinHash: '', twoStepHint: '' }, 'Two-step verification disabled')}
                    className="font-medium text-rose-600 dark:text-rose-400"
                  >
                    Turn off
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={twoStepInput}
                      onChange={(e) => setTwoStepInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Set 6-digit PIN"
                      className="w-36 rounded-lg border border-black/15 bg-transparent px-3 py-2 font-mono text-xs dark:border-white/15"
                    />
                    <input
                      type="text"
                      value={twoStepHintInput}
                      onChange={(e) => setTwoStepHintInput(e.target.value)}
                      placeholder="Recovery hint (optional)"
                      className="min-w-0 flex-1 rounded-lg border border-black/15 bg-transparent px-3 py-2 text-xs dark:border-white/15"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={twoStepInput.length !== 6}
                    onClick={async () => {
                      const h = await hashPin(twoStepInput);
                      patchPrefs({ twoStepEnabled: true, twoStepPinHash: h, twoStepHint: twoStepHintInput.trim() }, 'Two-step verification enabled');
                      setTwoStepInput('');
                      setTwoStepHintInput('');
                    }}
                    className="rounded-lg bg-[#008069] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Enable two-step PIN
                  </button>
                </div>
              )}

              <label className="flex cursor-pointer items-center justify-between pt-2">
                <div>
                  <div className="text-sm font-medium">Security notifications</div>
                  <div className="text-xs text-[#667781] dark:text-[#8696a0]">Alert when security settings or devices change</div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.securityNotifications}
                  onChange={(e) => patchPrefs({ securityNotifications: e.target.checked })}
                  className="h-4 w-4 accent-[#008069]"
                />
              </label>
            </div>

            {/* Linked devices */}
            <div className="space-y-2.5 border-t border-black/8 pt-5 dark:border-white/10">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                <Laptop className="h-4 w-4" /> Linked devices
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#f0f2f5] p-3 text-xs dark:bg-[#202c33]">
                <div>
                  <div className="font-semibold">This browser session</div>
                  <div className="truncate max-w-[240px] text-[#667781] dark:text-[#8696a0]">
                    {navigator.platform || 'Web'} · Active now
                  </div>
                </div>
                <span className="h-2.5 w-2.5 rounded-full bg-[#00a884]" />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleExportAccountInfo}
                  className="inline-flex flex-1 min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-black/15 px-3 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
                >
                  <FileDown className="h-4 w-4" /> Request account info
                </button>
                <button
                  type="button"
                  onClick={() => { setDeleteConfirmText(''); setShowDeleteModal(true); }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 px-3 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-4 w-4" /> Delete account
                </button>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl bg-[#f0f2f5] p-3.5 text-xs dark:bg-[#202c33]">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#008069] dark:text-[#00a884]" />
              <div>
                <div className="font-semibold">Verified cloud account</div>
                <p className="mt-0.5 text-[#54656f] dark:text-[#aebac1]">
                  Signed in as {user?.email}. Your private profile and phone number are protected by owner-only database rules.
                </p>
              </div>
            </div>
          </div>
        );

      case 'privacy':
        return (
          <div className="space-y-5">
            {([
              {
                label: 'Last seen and online',
                desc: 'Control who sees your last active time',
                value: profile?.privacyLastSeen || 'everyone',
                onChange: (v: string) => void updateProfileSettings({ privacyLastSeen: v as 'everyone' | 'nobody' }),
                opts: [['everyone', 'Everyone'], ['nobody', 'Nobody']],
              },
              {
                label: 'Profile photo',
                desc: 'Who can see your avatar',
                value: profile?.privacyPhoto || 'everyone',
                onChange: (v: string) => void updateProfileSettings({ privacyPhoto: v as 'everyone' | 'nobody' }),
                opts: [['everyone', 'Everyone'], ['nobody', 'Nobody']],
              },
              {
                label: 'About',
                desc: 'Who can see your About line',
                value: prefs.aboutPrivacy,
                onChange: (v: string) => patchPrefs({ aboutPrivacy: v as LocalAppPreferences['aboutPrivacy'] }),
                opts: [['everyone', 'Everyone'], ['contacts', 'My contacts'], ['nobody', 'Nobody']],
              },
              {
                label: 'Status privacy',
                desc: 'Who sees your status updates',
                value: prefs.statusPrivacy,
                onChange: (v: string) => patchPrefs({ statusPrivacy: v as LocalAppPreferences['statusPrivacy'] }),
                opts: [['contacts', 'My contacts'], ['except', 'Contacts except...'], ['selected', 'Only share with...']],
              },
              {
                label: 'Groups',
                desc: 'Who can add you to groups',
                value: prefs.groupsPrivacy,
                onChange: (v: string) => patchPrefs({ groupsPrivacy: v as LocalAppPreferences['groupsPrivacy'] }),
                opts: [['everyone', 'Everyone'], ['contacts', 'My contacts']],
              },
              {
                label: 'Default message timer',
                desc: 'Disappearing timer for new chats',
                value: String(prefs.defaultDisappearingSeconds),
                onChange: (v: string) => patchPrefs({ defaultDisappearingSeconds: Number(v) as DisappearingOption }, 'Default timer updated'),
                opts: ([0, 86400, 604800, 7776000] as DisappearingOption[]).map((s) => [String(s), DISAPPEARING_LABELS[s]]),
              },
            ]).map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">{row.label}</div>
                  <div className="text-xs text-[#667781] dark:text-[#8696a0]">{row.desc}</div>
                </div>
                <select
                  value={row.value}
                  onChange={(e) => row.onChange(e.target.value)}
                  className="shrink-0 rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
                >
                  {row.opts.map(([val, lbl]) => (
                    <option key={val} value={val}>{lbl}</option>
                  ))}
                </select>
              </div>
            ))}

            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-sm font-medium">Read receipts</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">If turned off, blue ticks are hidden</div>
              </div>
              <input
                type="checkbox"
                checked={profile?.privacyReadReceipts !== false}
                onChange={(e) => void updateProfileSettings({ privacyReadReceipts: e.target.checked })}
                className="h-4 w-4 accent-[#008069]"
              />
            </label>

            {/* App Lock PIN */}
            <div className="space-y-3 border-t border-black/8 pt-4 dark:border-white/10">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">App lock</div>
                  <div className="text-xs text-[#667781] dark:text-[#8696a0]">Require a PIN when opening WhatsApp Me</div>
                </div>
                {prefs.appLockEnabled && (
                  <button
                    type="button"
                    onClick={() => patchPrefs({ appLockEnabled: false, appLockPinHash: '' }, 'App lock disabled')}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400"
                  >
                    Disable
                  </button>
                )}
              </div>
              {prefs.appLockEnabled ? (
                <div className="flex items-center justify-between rounded-lg bg-[#f0f2f5] px-3 py-2 text-xs dark:bg-[#202c33]">
                  <span>Auto-lock timing</span>
                  <select
                    value={prefs.appLockTimeout}
                    onChange={(e) => patchPrefs({ appLockTimeout: e.target.value as AutoLockOption })}
                    className="rounded border border-black/15 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#111b21]"
                  >
                    <option value="immediately">Immediately</option>
                    <option value="1m">After 1 minute</option>
                    <option value="5m">After 5 minutes</option>
                    <option value="never">Only on reload</option>
                  </select>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={appLockInput}
                    onChange={(e) => setAppLockInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="4–6 digit PIN"
                    className="flex-1 rounded-lg border border-black/15 bg-transparent px-3 py-2 font-mono text-xs dark:border-white/15"
                  />
                  <button
                    type="button"
                    disabled={appLockInput.length < 4}
                    onClick={async () => {
                      const h = await hashPin(appLockInput);
                      patchPrefs({ appLockEnabled: true, appLockPinHash: h }, 'App lock enabled');
                      setAppLockInput('');
                    }}
                    className="rounded-lg bg-[#008069] px-4 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Enable lock
                  </button>
                </div>
              )}
            </div>

            {/* Blocked contacts */}
            <div className="border-t border-black/8 pt-4 dark:border-white/10">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Users className="h-4 w-4 text-[#54656f]" />
                Blocked contacts ({(profile?.blockedUsers || []).length})
              </div>
              {(profile?.blockedUsers || []).length === 0 ? (
                <p className="mt-2 text-xs text-[#667781] dark:text-[#8696a0]">You have not blocked any contacts.</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {(profile?.blockedUsers || []).map((uid) => (
                    <div key={uid} className="flex items-center justify-between rounded-lg bg-[#f0f2f5] px-3 py-2 text-xs dark:bg-[#202c33]">
                      <span className="truncate font-medium">{publicUsers[uid]?.displayName || uid}</span>
                      <button
                        type="button"
                        onClick={() => void updateProfileSettings({ blockedUsers: (profile?.blockedUsers || []).filter((id) => id !== uid) })}
                        className="font-medium text-[#008069] dark:text-[#00a884]"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );

      case 'permissions':
        return (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[#54656f] dark:text-[#aebac1]">
              Allow access to your device microphone, camera, and notification panel so audio calls, video calls, voice notes, and background message alerts work smoothly.
            </p>
            <DevicePermissionsPanel
              onStatusChange={(next) => {
                setNotifPermission(next.notifications === 'prompt' ? 'default' : next.notifications);
              }}
              onNotify={(msg) => flash(msg)}
            />
          </div>
        );

      case 'chats':
        return (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Theme</span>
              <div className="flex rounded-lg bg-[#f0f2f5] p-1 dark:bg-[#202c33]">
                {(['light', 'dark', 'system'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => void updateProfileSettings({ theme: mode })}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      (profile?.theme || 'system') === mode
                        ? 'bg-white text-[#111b21] shadow-xs dark:bg-[#2a3942] dark:text-[#e9edef]'
                        : 'text-[#54656f] dark:text-[#8696a0]'
                    }`}
                  >
                    {mode === 'light' && <Sun className="h-3.5 w-3.5" />}
                    {mode === 'dark' && <Moon className="h-3.5 w-3.5" />}
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 text-sm font-medium">Default chat wallpaper</div>
              <div className="grid grid-cols-5 gap-2">
                {WALLPAPERS.map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => patchPrefs({ defaultWallpaper: wp.id }, `Wallpaper: ${wp.label}`)}
                    title={wp.label}
                    className={`h-10 rounded-lg border ${wp.className} ${
                      prefs.defaultWallpaper === wp.id
                        ? 'border-2 border-[#008069] dark:border-[#00a884]'
                        : 'border-black/15 dark:border-white/15'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">Font size</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Adjust message reading size</div>
              </div>
              <select
                value={prefs.fontSize}
                onChange={(e) => patchPrefs({ fontSize: e.target.value as FontSizeOption })}
                className="rounded-lg border border-black/15 bg-transparent px-3 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
              >
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </div>

            {([
              {
                label: 'Enter is send',
                desc: 'Enter key sends your message immediately',
                checked: profile?.enterToSend !== false,
                onChange: (checked: boolean) => void updateProfileSettings({ enterToSend: checked }),
              },
              {
                label: 'Media visibility',
                desc: 'Show newly received media in chat gallery',
                checked: prefs.mediaVisibility,
                onChange: (checked: boolean) => patchPrefs({ mediaVisibility: checked }),
              },
              {
                label: 'Link previews',
                desc: 'Highlight and format web links in messages',
                checked: prefs.linkPreviews,
                onChange: (checked: boolean) => patchPrefs({ linkPreviews: checked }),
              },
              {
                label: 'Keep chats archived',
                desc: 'Archived chats stay archived on new messages',
                checked: prefs.keepArchived,
                onChange: (checked: boolean) => patchPrefs({ keepArchived: checked }),
              },
            ]).map((item) => (
              <label key={item.label} className="flex cursor-pointer items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{item.label}</div>
                  <div className="text-xs text-[#667781] dark:text-[#8696a0]">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.onChange(e.target.checked)}
                  className="h-4 w-4 accent-[#008069]"
                />
              </label>
            ))}

            <div className="flex flex-wrap gap-2 border-t border-black/8 pt-4 dark:border-white/10">
              <button
                type="button"
                onClick={handleExportChatsBackup}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-black/15 px-3 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
              >
                <FileDown className="h-4 w-4" /> Export chat backup
              </button>
              {onArchiveAllChats && (
                <button
                  type="button"
                  onClick={() => void onArchiveAllChats(true).then(() => flash('All chats archived'))}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-black/15 px-3 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
                >
                  Archive all
                </button>
              )}
              {onArchiveAllChats && (
                <button
                  type="button"
                  onClick={() => void onArchiveAllChats(false).then(() => flash('All chats unarchived'))}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-black/15 px-3 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
                >
                  Unarchive all
                </button>
              )}
            </div>
          </div>
        );

      case 'notifications':
        return (
          <div className="space-y-5">
            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-sm font-medium">Conversation tones</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Play sounds for incoming and outgoing messages</div>
              </div>
              <input
                type="checkbox"
                checked={profile?.soundEnabled !== false}
                onChange={(e) => void updateProfileSettings({ soundEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#008069]"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Message tone</div>
              <div className="flex items-center gap-2">
                <select
                  value={prefs.messageTone}
                  onChange={(e) => patchPrefs({ messageTone: e.target.value as MessageTone })}
                  className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
                >
                  <option value="chime">Chime</option>
                  <option value="bubble">Bubble</option>
                  <option value="ping">Soft ping</option>
                  <option value="mute">Silent</option>
                </select>
                <button
                  type="button"
                  onClick={() => playTonePreview(prefs.messageTone)}
                  aria-label="Test message tone"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#008069]/10 text-[#008069] dark:text-[#00a884]"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Group tone</div>
              <div className="flex items-center gap-2">
                <select
                  value={prefs.groupTone}
                  onChange={(e) => patchPrefs({ groupTone: e.target.value as MessageTone })}
                  className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
                >
                  <option value="bubble">Bubble</option>
                  <option value="chime">Chime</option>
                  <option value="ping">Soft ping</option>
                  <option value="mute">Silent</option>
                </select>
                <button
                  type="button"
                  onClick={() => playTonePreview(prefs.groupTone)}
                  aria-label="Test group tone"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#008069]/10 text-[#008069] dark:text-[#00a884]"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Call ringtone</div>
              <div className="flex items-center gap-2">
                <select
                  value={prefs.ringtone}
                  onChange={(e) => patchPrefs({ ringtone: e.target.value as RingtoneStyle })}
                  className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
                >
                  <option value="classic">Classic</option>
                  <option value="gentle">Gentle</option>
                  <option value="modern">Modern</option>
                </select>
                <button
                  type="button"
                  onClick={() => playRingtonePreview(prefs.ringtone)}
                  aria-label="Preview call ringtone"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#008069]/10 text-[#008069] dark:text-[#00a884]"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {([
              ['Vibrate on alert', 'vibrate'],
              ['Reaction notifications', 'reactionNotifications'],
              ['High priority message previews', 'highPriorityNotifications'],
            ] as const).map(([label, key]) => (
              <label key={key} className="flex cursor-pointer items-center justify-between">
                <span className="text-sm font-medium">{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) => patchPrefs({ [key]: e.target.checked } as Partial<LocalAppPreferences>)}
                  className="h-4 w-4 accent-[#008069]"
                />
              </label>
            ))}

            <div className="flex items-center justify-between border-t border-black/8 pt-4 dark:border-white/10">
              <div>
                <div className="text-sm font-medium">Desktop &amp; background alerts</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">
                  Status: <span className="capitalize font-medium">{notifPermission}</span>
                </div>
              </div>
              {notifPermission === 'granted' ? (
                <button
                  type="button"
                  onClick={handleTestNotification}
                  className="rounded-lg border border-[#008069] px-3 py-1.5 text-xs font-medium text-[#008069] dark:border-[#00a884] dark:text-[#00a884]"
                >
                  Test alert
                </button>
              ) : notifPermission !== 'unsupported' ? (
                <button
                  type="button"
                  onClick={() => void handleRequestNotifications()}
                  className="rounded-lg bg-[#008069] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#006d59]"
                >
                  Enable
                </button>
              ) : null}
            </div>
          </div>
        );

      case 'storage':
        return (
          <div className="space-y-5">
            <div className="rounded-xl bg-[#f0f2f5] p-4 text-sm dark:bg-[#202c33]">
              <div className="flex items-center justify-between">
                <span>Cached offline files &amp; videos</span>
                <span className="font-mono font-medium tabular-nums">{cacheStats.blobs}</span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span>Local storage used</span>
                <span className="font-mono font-medium tabular-nums">{formatFileSize(cacheStats.approxBytes)}</span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span>Queued offline messages</span>
                <span className="font-mono font-medium tabular-nums">{cacheStats.outbox}</span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span>Active chats / call history</span>
                <span className="font-mono font-medium tabular-nums">{chats.length} / {calls.length}</span>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">Media upload quality</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Balance sharpness vs data usage</div>
              </div>
              <select
                value={prefs.mediaQuality}
                onChange={(e) => patchPrefs({ mediaQuality: e.target.value as MediaQualityOption })}
                className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
              >
                <option value="auto">Auto (recommended)</option>
                <option value="best">Best quality</option>
                <option value="saver">Data saver</option>
              </select>
            </div>

            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-sm font-medium">Use less data for calls</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Lower bandwidth during voice and video calls</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.lessCallData}
                onChange={(e) => patchPrefs({ lessCallData: e.target.checked })}
                className="h-4 w-4 accent-[#008069]"
              />
            </label>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                Media auto-download
              </div>
              {renderAutoDownloadGroup('When connected on Wi-Fi', 'autoDownloadWifi')}
              {renderAutoDownloadGroup('When using mobile data', 'autoDownloadMobile')}
              {renderAutoDownloadGroup('When roaming', 'autoDownloadRoaming')}
            </div>

            <button
              type="button"
              onClick={async () => {
                await clearLocalMediaCache();
                setCacheStats(await getOfflineCacheStats());
                flash('Local media cache cleared');
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-black/15 px-4 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
            >
              <Trash2 className="h-4 w-4" /> Clear local media cache
            </button>
          </div>
        );

      case 'accessibility':
        return (
          <div className="space-y-5">
            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-sm font-medium">Increase contrast</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Boost contrast across chats and buttons</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.highContrast}
                onChange={(e) => patchPrefs({ highContrast: e.target.checked })}
                className="h-4 w-4 accent-[#008069]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-sm font-medium">Reduce animations</div>
                <div className="text-xs text-[#667781] dark:text-[#8696a0]">Minimize transitions and motion effects</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.reduceMotion}
                onChange={(e) => patchPrefs({ reduceMotion: e.target.checked })}
                className="h-4 w-4 accent-[#008069]"
              />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Text size</span>
              <select
                value={prefs.fontSize}
                onChange={(e) => patchPrefs({ fontSize: e.target.value as FontSizeOption })}
                className="rounded-lg border border-black/15 bg-transparent px-3 py-1.5 text-xs dark:border-white/15 dark:bg-[#202c33]"
              >
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </div>
          </div>
        );

      case 'language':
        return (
          <div className="space-y-1.5">
            {SUPPORTED_LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                type="button"
                onClick={() => patchPrefs({ language: lang.code }, `Language set to ${lang.label}`)}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm ${
                  prefs.language === lang.code
                    ? 'bg-[#008069]/10 font-semibold text-[#008069] dark:bg-[#00a884]/15 dark:text-[#00a884]'
                    : 'hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <span>{lang.label}</span>
                {prefs.language === lang.code && <Check className="h-4 w-4" />}
              </button>
            ))}
          </div>
        );

      case 'help':
      default:
        return (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <img src="./icon.svg" alt="WhatsApp Me" className="h-14 w-14 rounded-2xl shadow-xs" />
              <div>
                <h3 className="text-base font-bold">WhatsApp Me</h3>
                <p className="text-xs text-[#667781] dark:text-[#8696a0]">Installable web app · Online &amp; offline sync</p>
              </div>
            </div>

            <div className="rounded-xl bg-[#f0f2f5] p-3.5 text-xs space-y-1.5 dark:bg-[#202c33]">
              <div className="flex justify-between"><span>Connection</span><span className="font-medium">{navigator.onLine ? 'Online' : 'Offline mode'}</span></div>
              <div className="flex justify-between"><span>Offline worker</span><span className="font-medium">{'serviceWorker' in navigator ? 'Supported' : 'Unavailable'}</span></div>
              <div className="flex justify-between"><span>Notifications</span><span className="font-medium capitalize">{notifPermission}</span></div>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
                placeholder="Search Help Center..."
                className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-xs focus:border-[#008069] focus:outline-none dark:border-white/15"
              />
              {FAQ_ITEMS.filter((f) => !faqQuery.trim() || f.q.toLowerCase().includes(faqQuery.toLowerCase()) || f.a.toLowerCase().includes(faqQuery.toLowerCase())).map((item, idx) => (
                <div key={item.q} className="rounded-xl border border-black/8 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                  </button>
                  {openFaq === idx && (
                    <p className="border-t border-black/6 px-3.5 py-2.5 text-xs leading-relaxed text-[#54656f] dark:border-white/10 dark:text-[#aebac1]">
                      {item.a}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <PWAInstallButton />
          </div>
        );
    }
  };

  return (
    <div className="flex h-full flex-1 bg-white dark:bg-[#111b21]">
      {/* Left WhatsApp-style settings list */}
      <aside className={`${showDetailOnMobile ? 'hidden md:flex' : 'flex'} h-full w-full flex-col border-r border-black/8 md:w-[360px] shrink-0 dark:border-white/10`}>
        <header className="flex h-[60px] shrink-0 items-center px-5">
          <h1 className="text-xl font-bold tracking-tight">Settings</h1>
        </header>

        <div className="px-4 pb-3">
          <div className="flex h-9 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 dark:bg-[#202c33]">
            <Search className="h-4 w-4 text-[#54656f] dark:text-[#8696a0]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search settings"
              className="w-full bg-transparent text-sm focus:outline-none dark:text-[#e9edef]"
            />
          </div>
        </div>

        <div className="wa-scroll flex-1 overflow-y-auto pb-6">
          {/* Profile row */}
          <button
            type="button"
            onClick={() => setSection('profile')}
            className={`flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors ${
              section === 'profile' ? 'bg-[#f0f2f5] dark:bg-[#2a3942]' : 'hover:bg-black/3 dark:hover:bg-white/5'
            }`}
          >
            <Avatar src={currentAvatar} name={name || 'User'} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold">{name || 'User'}</div>
              <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                {about || 'Hey there! I am using WhatsApp Me.'}
              </div>
              {profile?.phoneNumber && (
                <div className="truncate font-mono text-[11px] text-[#008069] dark:text-[#00a884]">
                  {profile.phoneNumber}
                </div>
              )}
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#8696a0]" />
          </button>

          <div className="mx-5 my-1 border-t border-black/6 dark:border-white/6" />

          {/* Menu list */}
          {filteredMenu.map(({ id, title, subtitle, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`flex min-h-[58px] w-full items-center gap-4 px-5 py-2 text-left transition-colors ${
                section === id ? 'bg-[#f0f2f5] dark:bg-[#2a3942]' : 'hover:bg-black/3 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0 text-[#54656f] dark:text-[#aebac1]" />
              <div className="min-w-0 flex-1 border-b border-black/5 pb-2 dark:border-white/5">
                <div className="text-[15px] font-medium">{title}</div>
                <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">{subtitle}</div>
              </div>
            </button>
          ))}

          {/* Invite a friend */}
          <button
            type="button"
            onClick={() => void handleInviteFriend()}
            className="flex min-h-[54px] w-full items-center gap-4 px-5 py-2 text-left hover:bg-black/3 dark:hover:bg-white/5"
          >
            <Share2 className="h-5 w-5 shrink-0 text-[#008069] dark:text-[#00a884]" />
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-medium">Invite a friend</div>
              <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">Share registration link</div>
            </div>
            <Copy className="h-4 w-4 shrink-0 text-[#8696a0]" />
          </button>

          {/* Install app shortcut */}
          <div className="px-5 pt-3">
            <PWAInstallButton />
          </div>

          {/* Log out */}
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-2 flex min-h-[52px] w-full items-center gap-4 px-5 py-2 text-left text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
          >
            <LogOut className="h-5 w-5 shrink-0" />
            <span className="text-[15px] font-medium">Log out</span>
          </button>
        </div>
      </aside>

      {/* Right detail panel */}
      <main className={`${showDetailOnMobile ? 'flex' : 'hidden md:flex'} flex-1 flex-col bg-[#f0f2f5] dark:bg-[#0b141a]`}>
        {section === 'menu' ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#54656f] shadow-xs dark:bg-[#202c33] dark:text-[#aebac1]">
              <Download className="h-7 w-7 text-[#008069] dark:text-[#00a884]" />
            </div>
            <h2 className="mt-4 text-xl font-semibold">WhatsApp Me Settings</h2>
            <p className="mt-1.5 max-w-sm text-sm text-[#667781] dark:text-[#8696a0]">
              Choose a setting from the left to manage your profile, phone number, account switching, privacy, App Lock, notifications, backups, storage, language, and accessibility.
            </p>
          </div>
        ) : (
          <>
            <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-black/8 bg-white px-4 dark:border-white/10 dark:bg-[#202c33]">
              <button
                type="button"
                onClick={() => setSection('menu')}
                aria-label="Back to settings menu"
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 md:hidden dark:hover:bg-white/10"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h2 className="text-base font-semibold capitalize">
                {section === 'storage'
                  ? 'Storage and data'
                  : section === 'language'
                  ? 'App language'
                  : section === 'permissions'
                  ? 'Device permissions'
                  : section}
              </h2>
            </header>

            <div className="wa-scroll flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="mx-auto max-w-xl rounded-2xl border border-black/6 bg-white p-6 shadow-xs dark:border-white/10 dark:bg-[#111b21]">
                {renderDetail()}
              </div>
            </div>
          </>
        )}
      </main>

      {/* Delete Account Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#202c33]">
            <h3 className="text-base font-bold text-rose-600 dark:text-rose-400">Delete your account?</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#54656f] dark:text-[#aebac1]">
              This will remove your profile, public directory listing, phone/email lookup entries, and local media cache from this device. Type <strong>DELETE</strong> below to confirm.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="mt-3 w-full rounded-lg border border-rose-500/40 bg-transparent px-3 py-2 text-sm focus:outline-none"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 min-h-[40px] rounded-lg border border-black/15 text-xs font-medium dark:border-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting || deleteConfirmText.trim() !== 'DELETE'}
                onClick={async () => {
                  setDeleting(true);
                  await deleteMyAccount();
                  setDeleting(false);
                  setShowDeleteModal(false);
                }}
                className="flex-1 min-h-[40px] rounded-lg bg-rose-600 text-xs font-semibold text-white disabled:opacity-40"
              >
                {deleting ? 'Deleting...' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {savedToast && (
        <div className="fixed bottom-20 left-1/2 z-[120] -translate-x-1/2 rounded-lg bg-[#111b21] px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-white dark:text-[#111b21]">
          {savedToast}
        </div>
      )}
    </div>
  );
}
