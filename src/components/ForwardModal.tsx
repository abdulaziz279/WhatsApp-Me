import { X } from 'lucide-react';
import { Avatar } from './Avatar';
import { getChatDisplayInfo } from './ChatListSidebar';
import type { Chat, Message, PublicUser } from '../types';

interface ForwardModalProps {
  message: Message;
  chats: Chat[];
  publicUsers: Record<string, PublicUser>;
  currentUid: string;
  onForward: (targetChatId: string) => void;
  onClose: () => void;
}

export function ForwardModal({ message, chats, publicUsers, currentUid, onForward, onClose }: ForwardModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[75vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-black/8 px-5 py-4 dark:border-white/10">
          <h2 className="text-base font-semibold">Forward message to</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-black/6 px-5 py-2 text-xs text-[#54656f] truncate dark:border-white/6 dark:text-[#aebac1]">
          {message.text || message.fileName || message.type}
        </div>

        <div className="wa-scroll flex-1 overflow-y-auto p-2">
          {chats.map((c) => {
            const info = getChatDisplayInfo(c, currentUid, publicUsers);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => { onForward(c.id); onClose(); }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Avatar src={info.photoURL} name={info.title} size="sm" isGroup={c.type === 'group'} />
                <span className="truncate text-sm font-medium">{info.title}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
