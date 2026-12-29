import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Trash2, Video } from 'lucide-react';
import { Avatar } from './Avatar';
import { formatChatListTime, formatDuration, tsToDate } from '../lib/mediaUtils';
import type { CallSession, PublicUser } from '../types';

interface CallsHistoryViewProps {
  calls: CallSession[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  onCallBack: (targetUid: string, type: 'audio' | 'video') => void;
  onDeleteCall: (callId: string) => void;
}

export function CallsHistoryView({
  calls,
  publicUsers,
  currentUid,
  onCallBack,
  onDeleteCall,
}: CallsHistoryViewProps) {
  return (
    <div className="flex h-full flex-1 flex-col bg-white md:flex-row dark:bg-[#111b21]">
      <div className="flex h-full w-full flex-col border-r border-black/8 md:w-[360px] shrink-0 dark:border-white/10">
        <header className="flex h-[60px] items-center justify-between px-4">
          <h1 className="text-xl font-bold tracking-tight">Calls</h1>
        </header>

        <div className="wa-scroll flex-1 overflow-y-auto px-3 pb-6">
          {calls.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f2f5] text-[#54656f] dark:bg-[#202c33] dark:text-[#8696a0]">
                <Phone className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium">No calls yet</p>
              <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                Start an audio or video call from any direct chat.
              </p>
            </div>
          ) : (
            calls.map((c) => {
              const isOutgoing = c.callerId === currentUid;
              const otherUid = isOutgoing ? c.receiverId : c.callerId;
              const otherUser = publicUsers[otherUid];
              const name = otherUser?.displayName || (isOutgoing ? c.receiverName : c.callerName) || 'Contact';
              const photo = otherUser?.photoURL || (isOutgoing ? c.receiverPhoto : c.callerPhoto);
              const missed = c.status === 'missed' || c.status === 'declined';

              return (
                <div
                  key={c.id}
                  className="group flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Avatar src={photo} name={name} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-sm font-medium ${missed && !isOutgoing ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                      {name}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#667781] tabular-nums dark:text-[#8696a0]">
                      {missed ? (
                        <PhoneMissed className="h-3.5 w-3.5 text-rose-500" />
                      ) : isOutgoing ? (
                        <PhoneOutgoing className="h-3.5 w-3.5 text-[#008069] dark:text-[#00a884]" />
                      ) : (
                        <PhoneIncoming className="h-3.5 w-3.5 text-[#008069] dark:text-[#00a884]" />
                      )}
                      <span>{formatChatListTime(tsToDate(c.createdAt))}</span>
                      {c.durationSeconds > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatDuration(c.durationSeconds)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onCallBack(otherUid, c.type)}
                      aria-label={`Call ${name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                    >
                      {c.type === 'video' ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCall(c.id)}
                      aria-label="Delete call log"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#8696a0] opacity-0 group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="hidden flex-1 flex-col items-center justify-center bg-[#f0f2f5] p-8 text-center md:flex dark:bg-[#0b141a]">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
          <Video className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">Crystal-clear audio &amp; video calls</h2>
        <p className="mt-1.5 max-w-sm text-sm text-[#54656f] dark:text-[#8696a0]">
          Direct peer-to-peer WebRTC calls with screen sharing, camera switching, mute controls, and automatic call history.
        </p>
      </div>
    </div>
  );
}
