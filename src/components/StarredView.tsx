import { Star } from 'lucide-react';
import { formatChatListTime, tsToDate } from '../lib/mediaUtils';
import type { Chat, Message, PublicUser } from '../types';
import { getChatDisplayInfo } from './ChatListSidebar';

interface StarredViewProps {
  messages: Message[];
  chats: Chat[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  onJumpToChat: (chatId: string) => void;
}

export function StarredView({ messages, chats, publicUsers, currentUid, onJumpToChat }: StarredViewProps) {
  const chatMap = new Map(chats.map((c) => [c.id, c]));

  return (
    <div className="flex h-full flex-1 flex-col bg-[#f0f2f5] dark:bg-[#0b141a]">
      <header className="flex h-[60px] shrink-0 items-center border-b border-black/8 bg-white px-5 dark:border-white/10 dark:bg-[#111b21]">
        <h1 className="text-xl font-bold tracking-tight">Starred messages</h1>
      </header>

      <div className="wa-scroll mx-auto w-full max-w-3xl flex-1 space-y-2.5 overflow-y-auto p-4 sm:p-6">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#54656f] shadow-sm dark:bg-[#202c33] dark:text-[#8696a0]">
              <Star className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium">No starred messages yet</p>
            <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
              Open any message menu and choose Star message to bookmark it here.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const chat = chatMap.get(m.chatId);
            const info = chat ? getChatDisplayInfo(chat, currentUid, publicUsers) : null;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onJumpToChat(m.chatId)}
                className="w-full rounded-xl border border-black/6 bg-white p-4 text-left shadow-xs transition-colors hover:bg-[#fafafa] dark:border-white/10 dark:bg-[#202c33] dark:hover:bg-[#26353d]"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[#667781] dark:text-[#8696a0]">
                  <span className="font-semibold text-[#008069] dark:text-[#00a884]">
                    {m.senderName} {info ? `· ${info.title}` : ''}
                  </span>
                  <span className="tabular-nums">{formatChatListTime(tsToDate(m.createdAt))}</span>
                </div>
                <p className="mt-1.5 text-sm text-[#111b21] dark:text-[#e9edef]">
                  {m.text || m.fileName || `[${m.type}]`}
                </p>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
