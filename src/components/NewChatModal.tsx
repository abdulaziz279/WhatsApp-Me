import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Check,
  Contact2,
  Copy,
  Mail,
  Megaphone,
  MessageSquareText,
  Phone,
  RefreshCw,
  Search,
  Share2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { Avatar } from './Avatar';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import {
  buildInviteMessage,
  fetchAllGoogleAndGmailContacts,
} from '../lib/googleContacts';
import {
  blobToDataURL,
  compressImageBlob,
  hashEmail,
  hashPhone,
  normalizePhone,
  parseVCFOrCSV,
} from '../lib/mediaUtils';
import { LIMITS, type DeviceContact, type PublicUser } from '../types';

const DEVICE_CONTACTS_KEY = 'whatsapp-me-device-contacts';

interface NewChatModalProps {
  currentUid: string;
  publicUsers: Record<string, PublicUser>;
  initialMode?: 'direct' | 'device' | 'group' | 'broadcast';
  onClose: () => void;
  onStartDirect: (targetUid: string | null) => void;
  onStartCall?: (targetUid: string, type: 'audio' | 'video') => void;
  onCreateGroup: (name: string, description: string, memberIds: string[], photoURL?: string) => void;
  onSendBroadcast?: (memberIds: string[], message: string) => void;
}

type ContactPickerNavigator = Navigator & {
  contacts?: {
    select: (
      props: string[],
      opts?: { multiple?: boolean }
    ) => Promise<Array<{ name?: string[]; tel?: string[]; email?: string[] }>>;
  };
};

function loadCachedDeviceContacts(uid: string): DeviceContact[] {
  try {
    const raw = localStorage.getItem(`${DEVICE_CONTACTS_KEY}-${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function NewChatModal({
  currentUid,
  publicUsers,
  initialMode = 'direct',
  onClose,
  onStartDirect,
  onStartCall,
  onCreateGroup,
  onSendBroadcast,
}: NewChatModalProps) {
  const { connectGoogleContacts, clearGoogleContactsToken, hasGoogleContactsToken } = useAuth();

  const [mode, setMode] = useState<'direct' | 'device' | 'group' | 'broadcast'>(initialMode);
  const [query, setQuery] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupPhoto, setGroupPhoto] = useState('');
  const groupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [broadcastText, setBroadcastText] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  const [deviceContacts, setDeviceContacts] = useState<DeviceContact[]>(() => loadCachedDeviceContacts(currentUid));
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const supportsContactPicker =
    typeof navigator !== 'undefined' && !!(navigator as ContactPickerNavigator).contacts?.select;

  const persistContacts = (list: DeviceContact[]) => {
    setDeviceContacts(list);
    try {
      localStorage.setItem(`${DEVICE_CONTACTS_KEY}-${currentUid}`, JSON.stringify(list.slice(0, 2500)));
    } catch {
      // ignore storage quota
    }
  };

  // Match a list of raw contacts against phoneDirectory + emailDirectory (including alternate phones/emails)
  const matchAndSaveContacts = async (
    raw: Array<{
      name: string;
      phone?: string;
      email?: string;
      altPhones?: string[];
      altEmails?: string[];
      source?: DeviceContact['source'];
    }>,
    summaryPrefix?: string
  ) => {
    setSyncingContacts(true);
    setLookupStatus(`Checking ${raw.length} contact${raw.length === 1 ? '' : 's'} against WhatsApp Me...`);
    const mergedMap = new Map<string, DeviceContact>();
    for (const c of deviceContacts) {
      mergedMap.set(c.id, c);
    }

    // Batch lookup with small concurrency so large Gmail & SIM lists stay responsive
    const items = raw.slice(0, 2000);
    const chunkSize = 20;
    for (let i = 0; i < items.length; i += chunkSize) {
      const slice = items.slice(i, i + chunkSize);
      await Promise.all(
        slice.map(async (item) => {
          const phoneCandidates = Array.from(
            new Set([item.phone, ...(item.altPhones || [])].filter((p): p is string => !!p && normalizePhone(p).length >= 6))
          );
          const emailCandidates = Array.from(
            new Set(
              [item.email, ...(item.altEmails || [])]
                .filter((e): e is string => !!e && e.trim().includes('@'))
                .map((e) => e.trim().toLowerCase())
            )
          );

          const primaryPhone = phoneCandidates[0];
          const primaryEmail = emailCandidates[0];
          const phoneDigits = normalizePhone(primaryPhone || '');
          const id = phoneDigits || primaryEmail || item.name.trim().toLowerCase();
          if (!id) return;

          const existing = mergedMap.get(id);
          let matchedUid: string | undefined = existing?.matchedUid;

          if (!matchedUid) {
            for (const phone of phoneCandidates) {
              try {
                const pHash = await hashPhone(phone);
                if (pHash) {
                  const snap = await getDoc(doc(db, 'phoneDirectory', pHash));
                  if (snap.exists() && snap.data().uid) {
                    matchedUid = String(snap.data().uid);
                    break;
                  }
                }
              } catch {
                // offline fallback
              }
            }
          }

          if (!matchedUid) {
            for (const email of emailCandidates) {
              try {
                const eHash = await hashEmail(email);
                const snap = await getDoc(doc(db, 'emailDirectory', eHash));
                if (snap.exists() && snap.data().uid) {
                  matchedUid = String(snap.data().uid);
                  break;
                }
              } catch {
                // offline fallback
              }
            }
          }

          mergedMap.set(id, {
            id,
            name: item.name || primaryPhone || primaryEmail || existing?.name || 'Contact',
            phone: primaryPhone || existing?.phone,
            email: primaryEmail || existing?.email,
            source: item.source || existing?.source,
            matchedUid: matchedUid === currentUid ? undefined : matchedUid,
          });
        })
      );
      if (items.length > 60) {
        setLookupStatus(`Checking contacts... ${Math.min(i + chunkSize, items.length)}/${items.length}`);
      }
    }

    const nextList = Array.from(mergedMap.values());
    persistContacts(nextList);
    setSyncingContacts(false);
    const matchedCount = nextList.filter((c) => !!c.matchedUid).length;
    setLookupStatus(
      `${summaryPrefix ? `${summaryPrefix} · ` : ''}${nextList.length} contact${nextList.length === 1 ? '' : 's'} synced (${matchedCount} registered)`
    );
  };

  // Sync Gmail / Google Contacts via People API using in-memory OAuth token
  const handleSyncGoogleContacts = async () => {
    setSyncingContacts(true);
    setLookupStatus('Connecting to Google & Gmail contacts...');
    try {
      let authRes = await connectGoogleContacts();
      if (!authRes.token) {
        setSyncingContacts(false);
        setLookupStatus(
          authRes.cancelled
            ? 'Google Contacts access was cancelled.'
            : authRes.error || 'Could not connect Google Contacts. Allow popups and try again.'
        );
        return;
      }

      let res;
      try {
        res = await fetchAllGoogleAndGmailContacts(authRes.token);
      } catch (err) {
        if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
          clearGoogleContactsToken();
          authRes = await connectGoogleContacts();
          if (!authRes.token) {
            setSyncingContacts(false);
            setLookupStatus(
              authRes.cancelled
                ? 'Google Contacts reconnection was cancelled.'
                : authRes.error || 'Please grant Google Contacts access to sync Gmail contacts.'
            );
            return;
          }
          res = await fetchAllGoogleAndGmailContacts(authRes.token);
        } else if (err instanceof Error && err.message === 'SCOPE_MISSING') {
          clearGoogleContactsToken();
          setSyncingContacts(false);
          setLookupStatus('Google Contacts permission was not checked. Tap Gmail contacts again and check the box allowing Contacts access, or import a VCF/CSV file.');
          return;
        } else if (err instanceof Error && err.message === 'API_DISABLED') {
          setSyncingContacts(false);
          setLookupStatus('Google People API is not enabled in the Google Cloud project yet. Enable it in Google Cloud Console or import contacts via VCF/CSV.');
          return;
        } else {
          throw err;
        }
      }

      if (res.contacts.length === 0) {
        setSyncingContacts(false);
        setLookupStatus('No saved contacts were returned from this Google account.');
        return;
      }

      await matchAndSaveContacts(
        res.contacts,
        `Google: ${res.googleCount}, Gmail other: ${res.gmailOtherCount}`
      );
    } catch (err) {
      setSyncingContacts(false);
      if (err instanceof Error && err.message === 'SCOPE_MISSING') {
        setLookupStatus('Please check the Google Contacts permission box when prompted, then try again.');
      } else if (err instanceof Error && err.message === 'API_DISABLED') {
        setLookupStatus('Google People API is not enabled in the Google Cloud project yet. You can still import contacts via VCF/CSV.');
      } else {
        setLookupStatus(err instanceof Error ? err.message : 'Unable to sync Google contacts right now.');
      }
    }
  };

  // Re-check unmatched cached contacts when switching to Phone book tab
  useEffect(() => {
    if (mode !== 'device' || deviceContacts.length === 0 || !navigator.onLine) return;
    let cancelled = false;
    const refreshMatches = async () => {
      let changed = false;
      const updated = await Promise.all(
        deviceContacts.slice(0, 80).map(async (c) => {
          if (c.matchedUid) return c;
          let found: string | undefined;
          if (c.phone && normalizePhone(c.phone).length >= 6) {
            try {
              const pHash = await hashPhone(c.phone);
              if (pHash) {
                const snap = await getDoc(doc(db, 'phoneDirectory', pHash));
                if (snap.exists() && snap.data().uid && snap.data().uid !== currentUid) {
                  found = String(snap.data().uid);
                }
              }
            } catch {
              // ignore
            }
          }
          if (!found && c.email && c.email.includes('@')) {
            try {
              const eHash = await hashEmail(c.email);
              const snap = await getDoc(doc(db, 'emailDirectory', eHash));
              if (snap.exists() && snap.data().uid && snap.data().uid !== currentUid) {
                found = String(snap.data().uid);
              }
            } catch {
              // ignore
            }
          }
          if (found) {
            changed = true;
            return { ...c, matchedUid: found };
          }
          return c;
        })
      );
      if (!cancelled && changed) {
        persistContacts([...updated, ...deviceContacts.slice(80)]);
      }
    };
    void refreshMatches();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const handlePickDeviceContacts = async () => {
    const nav = navigator as ContactPickerNavigator;
    if (!nav.contacts?.select) {
      setLookupStatus('Direct SIM/device contact picker works on Android Chrome. Use Google Contacts or Import (.vcf/.csv) here.');
      return;
    }
    try {
      const picked = await nav.contacts.select(['name', 'tel', 'email'], { multiple: true });
      const parsed = picked.map((entry) => ({
        name: entry.name?.[0] || entry.tel?.[0] || entry.email?.[0] || 'Contact',
        phone: entry.tel?.[0],
        email: entry.email?.[0],
        altPhones: entry.tel?.slice(1),
        altEmails: entry.email?.slice(1),
        source: 'device' as const,
      }));
      await matchAndSaveContacts(parsed, 'SIM / Device');
    } catch {
      setLookupStatus('Device contact picker was cancelled or blocked.');
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseVCFOrCSV(text).map((c) => ({ ...c, source: 'imported' as const }));
      if (parsed.length === 0) {
        setLookupStatus('No contacts with phone numbers or emails were found in that file.');
        return;
      }
      await matchAndSaveContacts(parsed, 'Imported');
    } catch {
      setLookupStatus('Could not read the selected contacts file.');
    }
  };

  const handleShareInvite = async (c: DeviceContact) => {
    const { url, text } = buildInviteMessage(c, currentUid);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join WhatsApp Me', text, url });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard?.writeText(text);
    setLookupStatus(`Invite link copied for ${c.name}`);
  };

  const handleCopyInviteLink = async (c: DeviceContact) => {
    const { url } = buildInviteMessage(c, currentUid);
    await navigator.clipboard?.writeText(url);
    setLookupStatus(`Registration link copied for ${c.name}`);
  };

  const contacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(publicUsers)
      .filter((u) => u.uid !== currentUid)
      .filter((u) => !q || u.displayName.toLowerCase().includes(q) || (u.about || '').toLowerCase().includes(q));
  }, [publicUsers, currentUid, query]);

  const sortedDeviceContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = deviceContacts.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
    );
    const registered = filtered
      .filter((c) => !!c.matchedUid)
      .sort((a, b) => a.name.localeCompare(b.name));
    const unregistered = filtered
      .filter((c) => !c.matchedUid)
      .sort((a, b) => a.name.localeCompare(b.name));
    return { registered, unregistered };
  }, [deviceContacts, query]);

  const handleFindDirect = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setLookingUp(true);
    setLookupStatus(null);
    try {
      if (trimmed.includes('@')) {
        const h = await hashEmail(trimmed);
        const snap = await getDoc(doc(db, 'emailDirectory', h));
        if (snap.exists() && snap.data().uid) {
          const foundUid = String(snap.data().uid);
          onStartDirect(foundUid === currentUid ? null : foundUid);
          onClose();
          return;
        }
        setLookupStatus('Not registered yet — invite them using the Phone book tab.');
      } else if (normalizePhone(trimmed).length >= 7) {
        const h = await hashPhone(trimmed);
        const snap = await getDoc(doc(db, 'phoneDirectory', h));
        if (snap.exists() && snap.data().uid) {
          const foundUid = String(snap.data().uid);
          onStartDirect(foundUid === currentUid ? null : foundUid);
          onClose();
          return;
        }
        setLookupStatus('Not registered yet — add them in Phone book to send an invite link.');
      }
    } catch {
      setLookupStatus('Unable to search while offline.');
    } finally {
      setLookingUp(false);
    }
  };

  const toggleMember = (uid: string) => {
    setSelected((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-black/8 px-5 py-4 dark:border-white/10">
          <h2 className="text-base font-semibold">
            {mode === 'direct'
              ? 'New chat'
              : mode === 'device'
              ? 'SIM & Gmail contacts'
              : mode === 'broadcast'
              ? 'New broadcast'
              : 'New group'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode tabs */}
        <div className="grid grid-cols-4 border-b border-black/8 text-[11px] sm:text-xs dark:border-white/10">
          {([
            ['direct', 'Chats'],
            ['device', 'Phone book'],
            ['group', 'Group'],
            ['broadcast', 'Broadcast'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => { setMode(id); setLookupStatus(null); }}
              className={`py-2.5 font-medium ${mode === id ? 'border-b-2 border-[#008069] text-[#008069] dark:border-[#00a884] dark:text-[#00a884]' : 'text-[#54656f] dark:text-[#8696a0]'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === 'group' && (
          <div className="flex items-center gap-3 border-b border-black/8 px-5 py-3.5 dark:border-white/10">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => groupPhotoInputRef.current?.click()}
                aria-label="Add group icon"
                className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-[#e9edef] text-[#54656f] transition-colors hover:bg-[#dfe5e7] dark:bg-[#2a3942] dark:text-[#aebac1]"
              >
                {groupPhoto ? (
                  <img src={groupPhoto} alt="Group icon" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5" />
                )}
              </button>
              {groupPhoto && (
                <button
                  type="button"
                  onClick={() => setGroupPhoto('')}
                  aria-label="Remove group icon"
                  className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow-xs"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <input
                ref={groupPhotoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const compressed = await compressImageBlob(file, 256, 0.72);
                    const dataUrl = await blobToDataURL(compressed);
                    if (dataUrl.length <= LIMITS.PHOTO_URL_MAX) {
                      setGroupPhoto(dataUrl);
                    } else {
                      setLookupStatus('Image is too large — pick a smaller photo.');
                    }
                  } catch {
                    setLookupStatus('Could not process that image.');
                  }
                }}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={80}
                placeholder="Group name (required)"
                className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
              />
              <input
                type="text"
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                maxLength={300}
                placeholder="Group description (optional)"
                className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
              />
            </div>
          </div>
        )}

        {mode === 'broadcast' && (
          <div className="border-b border-black/8 px-5 py-3 dark:border-white/10">
            <textarea
              value={broadcastText}
              onChange={(e) => setBroadcastText(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="Write a message to send separately to each selected contact..."
              className="w-full resize-none rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15"
            />
          </div>
        )}

        <div className="px-5 pt-3 pb-2">
          <div className="flex h-9 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 dark:bg-[#2a3942]">
            <Search className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#8696a0]" />
            <input
              type="text"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setLookupStatus(null); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && mode === 'direct' && (query.includes('@') || normalizePhone(query).length >= 7)) {
                  void handleFindDirect();
                }
              }}
              placeholder={mode === 'direct' ? 'Search name, phone, or email' : mode === 'device' ? 'Search synced contacts' : 'Filter contacts'}
              className="w-full bg-transparent text-sm focus:outline-none dark:text-[#e9edef]"
            />
          </div>

          {mode === 'direct' && (query.includes('@') || normalizePhone(query).length >= 7) && (
            <button
              type="button"
              disabled={lookingUp}
              onClick={() => void handleFindDirect()}
              className="mt-2 w-full rounded-lg bg-[#008069]/10 py-2 text-xs font-medium text-[#008069] hover:bg-[#008069]/20 dark:bg-[#00a884]/15 dark:text-[#00a884]"
            >
              {lookingUp ? 'Searching...' : `Find user: ${query.trim()}`}
            </button>
          )}

          {mode === 'device' && (
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={syncingContacts}
                  onClick={() => void handleSyncGoogleContacts()}
                  className="flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[#008069] px-2 text-[11px] font-semibold text-white hover:bg-[#006d59] disabled:opacity-50"
                >
                  {syncingContacts ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                  {hasGoogleContactsToken ? 'Refresh Gmail' : 'Gmail contacts'}
                </button>
                <button
                  type="button"
                  disabled={syncingContacts}
                  onClick={() => void handlePickDeviceContacts()}
                  className="flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-black/15 px-2 text-[11px] font-medium hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:hover:bg-white/10"
                >
                  <Contact2 className="h-3.5 w-3.5" />
                  {supportsContactPicker ? 'SIM / Device' : 'Device picker'}
                </button>
                <button
                  type="button"
                  disabled={syncingContacts}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-black/15 px-2 text-[11px] font-medium hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:hover:bg-white/10"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import .vcf
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".vcf,.csv,text/vcard,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {/* Manual quick add phone/email contact */}
              <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Name"
                  className="min-w-0 rounded-lg border border-black/15 bg-transparent px-2 py-1.5 text-xs focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
                <input
                  type="text"
                  value={manualPhone || manualEmail}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.includes('@')) {
                      setManualEmail(v);
                      setManualPhone('');
                    } else {
                      setManualPhone(v);
                      setManualEmail('');
                    }
                  }}
                  placeholder="Phone or email"
                  className="min-w-0 rounded-lg border border-black/15 bg-transparent px-2 py-1.5 text-xs focus:border-[#008069] focus:outline-none dark:border-white/15"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cleanName = manualName.trim();
                    const hasPhone = normalizePhone(manualPhone).length >= 6;
                    const hasEmail = manualEmail.includes('@');
                    if (cleanName && (hasPhone || hasEmail)) {
                      void matchAndSaveContacts(
                        [{ name: cleanName, phone: hasPhone ? manualPhone.trim() : undefined, email: hasEmail ? manualEmail.trim() : undefined, source: 'manual' }],
                        'Added'
                      );
                      setManualName('');
                      setManualPhone('');
                      setManualEmail('');
                    }
                  }}
                  aria-label="Add contact"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#008069]/12 text-[#008069] hover:bg-[#008069]/20 dark:bg-[#00a884]/20 dark:text-[#00a884]"
                >
                  <UserPlus className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {lookupStatus && (
            <p className="mt-2 text-xs text-[#008069] dark:text-[#00a884]">{lookupStatus}</p>
          )}
        </div>

        <div className="wa-scroll flex-1 overflow-y-auto px-2 pb-3">
          {mode === 'device' ? (
            deviceContacts.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                <Contact2 className="mx-auto mb-2 h-8 w-8 opacity-50" />
                <p className="font-semibold text-[#111b21] dark:text-[#e9edef]">Sync Gmail, Google &amp; SIM contacts</p>
                <p className="mt-1.5 leading-relaxed">
                  Tap <strong>Gmail contacts</strong> to load your saved Google &amp; Gmail contacts with permission, <strong>SIM / Device</strong> on mobile, or import a <strong>.vcf / .csv</strong> export. Registered users appear at the top; everyone else gets a registration invite link.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Registered contacts FIRST at the top */}
                {sortedDeviceContacts.registered.length > 0 && (
                  <div>
                    <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                      Registered on WhatsApp Me ({sortedDeviceContacts.registered.length})
                    </div>
                    {sortedDeviceContacts.registered.map((c) => {
                      const pub = c.matchedUid ? publicUsers[c.matchedUid] : undefined;
                      const display = pub?.displayName || c.name;
                      return (
                        <div
                          key={c.id}
                          className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (c.matchedUid) {
                                onStartDirect(c.matchedUid);
                                onClose();
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <Avatar src={pub?.photoURL} name={display} size="md" isOnline={!!pub?.isOnline} />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">{display}</div>
                              <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                                {c.phone || c.email || pub?.about || 'Registered on WhatsApp Me'}
                              </div>
                            </div>
                          </button>
                          {c.matchedUid && onStartCall && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => { onStartCall(c.matchedUid!, 'audio'); onClose(); }}
                                aria-label={`Audio call ${display}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                              >
                                <Phone className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => { onStartCall(c.matchedUid!, 'video'); onClose(); }}
                                aria-label={`Video call ${display}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                              >
                                <Video className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Unregistered contacts BENEATH with invite link actions */}
                {sortedDeviceContacts.unregistered.length > 0 && (
                  <div>
                    <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#667781] dark:text-[#8696a0]">
                      Not registered yet · Invite ({sortedDeviceContacts.unregistered.length})
                    </div>
                    {sortedDeviceContacts.unregistered.map((c) => {
                      const invite = buildInviteMessage(c, currentUid);
                      return (
                        <div
                          key={c.id}
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <Avatar name={c.name} size="md" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{c.name}</div>
                            <div className="truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                              {c.phone || c.email}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyInviteLink(c)}
                              title="Copy registration link"
                              aria-label={`Copy invite link for ${c.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/10 dark:text-[#aebac1] dark:hover:bg-white/10"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            {c.phone && (
                              <a
                                href={`sms:${encodeURIComponent(c.phone)}?body=${encodeURIComponent(invite.text)}`}
                                title="Send SMS invite"
                                aria-label={`SMS invite ${c.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/10 dark:text-[#aebac1] dark:hover:bg-white/10"
                              >
                                <MessageSquareText className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {c.email && (
                              <a
                                href={`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent('Join me on WhatsApp Me')}&body=${encodeURIComponent(invite.text)}`}
                                title="Send email invite"
                                aria-label={`Email invite ${c.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/10 dark:text-[#aebac1] dark:hover:bg-white/10"
                              >
                                <Mail className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleShareInvite(c)}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-[#008069]/10 px-2.5 text-[11px] font-medium text-[#008069] hover:bg-[#008069]/20 dark:bg-[#00a884]/15 dark:text-[#00a884]"
                            >
                              <Share2 className="h-3 w-3" /> Invite
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          ) : (
            <>
              {mode === 'direct' && !query.trim() && (
                <button
                  type="button"
                  onClick={() => { onStartDirect(null); onClose(); }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#008069]/15 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
                    <Bookmark className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-medium">Saved Messages</div>
                    <div className="text-xs text-[#667781] dark:text-[#8696a0]">Message, store files &amp; notes for yourself</div>
                  </div>
                </button>
              )}

              {contacts.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                  <Users className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  {query.trim() ? 'No matching contacts' : 'Other users will appear here as soon as they sign in.'}
                </div>
              ) : (
                contacts.map((u) => {
                  const isSelected = selected.includes(u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => {
                        if (mode === 'direct') {
                          onStartDirect(u.uid);
                          onClose();
                        } else {
                          toggleMember(u.uid);
                        }
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <Avatar src={u.photoURL} name={u.displayName} size="md" isOnline={u.isOnline} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{u.displayName}</div>
                        <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                          {u.about || 'Hey there! I am using WhatsApp Me.'}
                        </div>
                      </div>
                      {(mode === 'group' || mode === 'broadcast') && (
                        <div className={`flex h-5 w-5 items-center justify-center rounded-full border ${isSelected ? 'border-[#008069] bg-[#008069] text-white dark:border-[#00a884] dark:bg-[#00a884] dark:text-[#111b21]' : 'border-black/25 dark:border-white/25'}`}>
                          {isSelected && <Check className="h-3.5 w-3.5" />}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </>
          )}
        </div>

        {mode === 'group' && (
          <div className="border-t border-black/8 px-5 py-3 dark:border-white/10">
            <button
              type="button"
              disabled={!groupName.trim()}
              onClick={() => {
                onCreateGroup(groupName.trim(), groupDesc.trim(), selected, groupPhoto);
                onClose();
              }}
              className="min-h-[44px] w-full rounded-lg bg-[#008069] text-sm font-semibold text-white hover:bg-[#006d59] disabled:opacity-40"
            >
              Create group ({selected.length + 1} members)
            </button>
          </div>
        )}

        {mode === 'broadcast' && (
          <div className="border-t border-black/8 px-5 py-3 dark:border-white/10">
            <button
              type="button"
              disabled={selected.length === 0 || !broadcastText.trim() || !onSendBroadcast}
              onClick={() => {
                if (onSendBroadcast) onSendBroadcast(selected, broadcastText.trim());
                onClose();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#008069] text-sm font-semibold text-white hover:bg-[#006d59] disabled:opacity-40"
            >
              <Megaphone className="h-4 w-4" />
              Send broadcast to {selected.length} contact{selected.length === 1 ? '' : 's'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
