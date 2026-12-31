import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Lock,
  MoreVertical,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Share2,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { formatChatListTime, formatDuration, tsToDate } from '../lib/mediaUtils';
import type { CallSession, PublicUser } from '../types';

interface CallsHistoryViewProps {
  calls: CallSession[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  onCallBack: (targetUid: string, type: 'audio' | 'video') => void;
  onDeleteCall: (callId: string) => void;
  onClearCallLog: () => void;
  onNotify: (msg: string) => void;
}

export function CallsHistoryView({
  calls,
  publicUsers,
  currentUid,
  onCallBack,
  onDeleteCall,
  onClearCallLog,
  onNotify,
}: CallsHistoryViewProps) {
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [search, setSearch] = useState('');
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkType, setLinkType] = useState<'video' | 'audio'>('video');
  const [linkCopied, setLinkCopied] = useState(false);
  const [showNewCallPicker, setShowNewCallPicker] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [showMenu, setShowMenu] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const missedCount = useMemo(
    () => calls.filter((c) => c.callerId !== currentUid && (c.status === 'missed' || c.status === 'declined')).length,
    [calls, currentUid]
  );

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      const isOutgoing = c.callerId === currentUid;
      const otherUid = isOutgoing ? c.receiverId : c.callerId;
      const name = (publicUsers[otherUid]?.displayName || (isOutgoing ? c.receiverName : c.callerName) || 'Contact').toLowerCase();
      if (filter === 'missed') {
        const isMissed = !isOutgoing && (c.status === 'missed' || c.status === 'declined');
        if (!isMissed) return false;
      }
      if (q && !name.includes(q)) return false;
      return true;
    });
  }, [calls, currentUid, publicUsers, filter, search]);

  const contacts = useMemo(() => {
    return Object.values(publicUsers)
      .filter((u) => u.uid !== currentUid)
      .sort((a, b) => (b.isOnline ? 1 : 0) - (a.isOnline ? 1 : 0) || a.displayName.localeCompare(b.displayName));
  }, [publicUsers, currentUid]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (u) => u.displayName.toLowerCase().includes(q) || (u.about || '').toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const favoriteContacts = useMemo(() => {
    const seen = new Set<string>();
    const out: PublicUser[] = [];
    for (const c of calls) {
      const otherUid = c.callerId === currentUid ? c.receiverId : c.callerId;
      if (otherUid !== currentUid && publicUsers[otherUid] && !seen.has(otherUid)) {
        seen.add(otherUid);
        out.push(publicUsers[otherUid]);
      }
      if (out.length >= 6) break;
    }
    if (out.length < 6) {
      for (const u of contacts) {
        if (!seen.has(u.uid)) {
          seen.add(u.uid);
          out.push(u);
        }
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [calls, contacts, currentUid, publicUsers]);

  const generatedCallLink = useMemo(() => {
    const base = typeof window !== 'undefined' ? window.location.href.split('#')[0] : '';
    return `${base}#/call/${linkType}/${currentUid}`;
  }, [linkType, currentUid]);

  const handleCopyCallLink = async () => {
    try {
      await navigator.clipboard.writeText(generatedCallLink);
      setLinkCopied(true);
      onNotify('Call link copied');
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      onNotify('Could not copy link');
    }
  };

  const handleShareCallLink = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `WhatsApp Me ${linkType} call`,
          text: `Join my ${linkType} call on WhatsApp Me`,
          url: generatedCallLink,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to copy
      }
    }
    await handleCopyCallLink();
  };

  return (
    <div className="flex h-full flex-1 flex-col bg-white md:flex-row dark:bg-[#111b21]">
      <div className="relative flex h-full w-full shrink-0 flex-col border-r border-black/8 md:w-[360px] dark:border-white/10">
        {/* Header */}
        <header className="flex h-[60px] shrink-0 items-center justify-between px-4">
          <h1 className="text-xl font-bold tracking-tight">Calls</h1>
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNewCallPicker(true)}
              aria-label="Start new call"
              title="New call"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <PhoneCall className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowMenu((v) => !v)}
              aria-label="Call options"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {showMenu && (
              <div className="absolute top-11 right-0 z-30 w-48 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-xl dark:border-white/10 dark:bg-[#233138]">
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    setShowLinkModal(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <Link2 className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
                  Create call link
                </button>
                <button
                  type="button"
                  disabled={calls.length === 0}
                  onClick={() => {
                    setShowMenu(false);
                    setConfirmClear(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-xs text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear call log
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Search & Filter chips */}
        <div className="space-y-2.5 px-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667781] dark:text-[#8696a0]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search call history..."
              className="w-full rounded-xl bg-[#f0f2f5] py-2 pr-3 pl-9 text-sm text-[#111b21] placeholder:text-[#667781] focus:outline-none focus:ring-2 focus:ring-[#00a884]/50 dark:bg-[#202c33] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                filter === 'all'
                  ? 'bg-[#e7fce3] text-[#008069] dark:bg-[#00a884]/25 dark:text-[#00a884]'
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-black/8 dark:bg-[#202c33] dark:text-[#aebac1]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('missed')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                filter === 'missed'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-black/8 dark:bg-[#202c33] dark:text-[#aebac1]'
              }`}
            >
              Missed
              {missedCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                  {missedCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="wa-scroll flex-1 overflow-y-auto px-3 pb-24">
          {/* WhatsApp "Create call link" row */}
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="mt-1 flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white dark:bg-[#00a884] dark:text-[#111b21]">
              <Link2 className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Create call link</div>
              <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                Share a link for your WhatsApp Me call
              </div>
            </div>
          </button>

          {/* Favorites / Quick call strip */}
          {favoriteContacts.length > 0 && (
            <div className="mt-3">
              <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#008069] dark:text-[#00a884]">
                Quick call
              </div>
              <div className="flex gap-2 overflow-x-auto px-1 pb-2">
                {favoriteContacts.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => onCallBack(u.uid, 'audio')}
                    className="flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl p-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Avatar src={u.photoURL} name={u.displayName} size="md" isOnline={u.isOnline} />
                    <span className="w-full truncate text-center text-[11px] font-medium">
                      {u.displayName.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Call history section */}
          <div className="mt-2 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#667781] dark:text-[#8696a0]">
            Recent
          </div>

          {filteredCalls.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f2f5] text-[#54656f] dark:bg-[#202c33] dark:text-[#8696a0]">
                <Phone className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium">
                {filter === 'missed' ? 'No missed calls' : search ? 'No matching calls' : 'No calls yet'}
              </p>
              <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                Tap the call button above to start an audio or video call.
              </p>
            </div>
          ) : (
            filteredCalls.map((c) => {
              const isOutgoing = c.callerId === currentUid;
              const otherUid = isOutgoing ? c.receiverId : c.callerId;
              const otherUser = publicUsers[otherUid];
              const name = otherUser?.displayName || (isOutgoing ? c.receiverName : c.callerName) || 'Contact';
              const photo = otherUser?.photoURL || (isOutgoing ? c.receiverPhoto : c.callerPhoto);
              const missed = c.status === 'missed' || c.status === 'declined';
              const incomingMissed = missed && !isOutgoing;

              return (
                <div
                  key={c.id}
                  className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Avatar src={photo} name={name} size="md" isOnline={otherUser?.isOnline} />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-sm font-medium ${
                        incomingMissed ? 'text-rose-600 dark:text-rose-400' : ''
                      }`}
                    >
                      {name}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#667781] tabular-nums dark:text-[#8696a0]">
                      {missed ? (
                        <PhoneMissed className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      ) : isOutgoing ? (
                        <PhoneOutgoing className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
                      ) : (
                        <PhoneIncoming className="h-3.5 w-3.5 shrink-0 text-[#008069] dark:text-[#00a884]" />
                      )}
                      <span className="truncate">
                        {incomingMissed
                          ? c.status === 'declined'
                            ? 'Declined'
                            : 'Missed'
                          : isOutgoing && missed
                          ? c.status === 'declined'
                            ? 'Declined'
                            : 'No answer'
                          : formatChatListTime(tsToDate(c.createdAt))}
                      </span>
                      {!missed && c.durationSeconds > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatDuration(c.durationSeconds)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onCallBack(otherUid, c.type)}
                      aria-label={`${c.type === 'video' ? 'Video' : 'Voice'} call ${name}`}
                      title={`Call back (${c.type})`}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                    >
                      {c.type === 'video' ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCall(c.id)}
                      aria-label="Delete call log"
                      title="Remove from log"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#8696a0] hover:bg-rose-50 hover:text-rose-600 md:opacity-0 md:group-hover:opacity-100 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Floating New Call FAB */}
        <button
          type="button"
          onClick={() => setShowNewCallPicker(true)}
          aria-label="New call"
          className="absolute right-4 bottom-5 z-20 flex h-13 w-13 items-center justify-center rounded-2xl bg-[#008069] text-white shadow-lg transition-transform hover:bg-[#006d59] active:scale-95 dark:bg-[#00a884] dark:text-[#111b21]"
        >
          <PhoneCall className="h-5 w-5" />
        </button>
      </div>

      {/* Desktop right preview pane */}
      <div className="hidden flex-1 flex-col items-center justify-center bg-[#f0f2f5] p-8 text-center md:flex dark:bg-[#0b141a]">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
          <Video className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">WhatsApp Me Calls</h2>
        <p className="mt-1.5 max-w-sm text-sm text-[#54656f] dark:text-[#8696a0]">
          Make crystal-clear audio and video calls with mid-call video switching, screen sharing, emoji reactions, call hold, and instant call links.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowNewCallPicker(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#008069] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
          >
            <Phone className="h-4 w-4" />
            New call
          </button>
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="inline-flex items-center gap-2 rounded-full border border-black/15 bg-white px-5 py-2.5 text-sm font-semibold text-[#111b21] hover:bg-black/5 dark:border-white/15 dark:bg-[#202c33] dark:text-white dark:hover:bg-white/10"
          >
            <Link2 className="h-4 w-4" />
            Create call link
          </button>
        </div>
        <div className="mt-8 inline-flex items-center gap-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
          <Lock className="h-3.5 w-3.5" />
          <span>Your personal calls are end-to-end encrypted</span>
        </div>
      </div>

      {/* Create Call Link Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#202c33]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Create call link</h3>
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
              Anyone with WhatsApp Me can tap this link to start a direct call with you.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLinkType('video')}
                className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                  linkType === 'video'
                    ? 'bg-[#008069] text-white dark:bg-[#00a884] dark:text-[#111b21]'
                    : 'bg-[#f0f2f5] text-[#54656f] dark:bg-[#2a3942] dark:text-[#aebac1]'
                }`}
              >
                <Video className="h-4 w-4" />
                Video call
              </button>
              <button
                type="button"
                onClick={() => setLinkType('audio')}
                className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                  linkType === 'audio'
                    ? 'bg-[#008069] text-white dark:bg-[#00a884] dark:text-[#111b21]'
                    : 'bg-[#f0f2f5] text-[#54656f] dark:bg-[#2a3942] dark:text-[#aebac1]'
                }`}
              >
                <Phone className="h-4 w-4" />
                Voice call
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#f0f2f5] px-3 py-2.5 text-xs dark:bg-[#111b21]">
              <Link2 className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
              <span className="truncate font-mono text-[11px]">{generatedCallLink}</span>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => void handleCopyCallLink()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-black/15 py-2.5 text-xs font-semibold hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
              >
                {linkCopied ? <Check className="h-4 w-4 text-[#00a884]" /> : <Copy className="h-4 w-4" />}
                {linkCopied ? 'Copied' : 'Copy link'}
              </button>
              <button
                type="button"
                onClick={() => void handleShareCallLink()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#008069] py-2.5 text-xs font-semibold text-white hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
              >
                <Share2 className="h-4 w-4" />
                Share link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Call Contact Picker Modal */}
      {showNewCallPicker && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="flex max-h-[80vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#202c33]">
            <div className="flex items-center justify-between border-b border-black/8 px-4 py-3 dark:border-white/10">
              <h3 className="text-base font-semibold">Select contact to call</h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewCallPicker(false);
                  setContactSearch('');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667781] dark:text-[#8696a0]" />
                <input
                  type="search"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Search contacts..."
                  className="w-full rounded-xl bg-[#f0f2f5] py-2 pr-3 pl-9 text-sm focus:outline-none focus:ring-2 focus:ring-[#00a884]/50 dark:bg-[#2a3942]"
                />
              </div>
            </div>
            <div className="wa-scroll flex-1 overflow-y-auto px-2 pb-3">
              {filteredContacts.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#667781] dark:text-[#8696a0]">No contacts found.</p>
              ) : (
                filteredContacts.map((u) => (
                  <div
                    key={u.uid}
                    className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Avatar src={u.photoURL} name={u.displayName} size="md" isOnline={u.isOnline} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{u.displayName}</div>
                      <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                        {u.isOnline ? 'Online' : u.about || 'Hey there! I am using WhatsApp Me.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCallPicker(false);
                        setContactSearch('');
                        onCallBack(u.uid, 'audio');
                      }}
                      aria-label={`Voice call ${u.displayName}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                    >
                      <Phone className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCallPicker(false);
                        setContactSearch('');
                        onCallBack(u.uid, 'video');
                      }}
                      aria-label={`Video call ${u.displayName}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                    >
                      <Video className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clear Call Log Confirmation */}
      {confirmClear && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl dark:bg-[#202c33]">
            <h3 className="text-base font-semibold">Clear call log?</h3>
            <p className="mt-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
              This will remove all {calls.length} call history entries from your list.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="flex-1 rounded-xl border border-black/15 py-2 text-xs font-semibold hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  onClearCallLog();
                }}
                className="flex-1 rounded-xl bg-rose-600 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
