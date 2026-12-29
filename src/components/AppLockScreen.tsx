import { useState } from 'react';
import { Lock } from 'lucide-react';
import { hashPin } from '../lib/appPreferences';

interface AppLockScreenProps {
  expectedPinHash: string;
  onUnlock: () => void;
}

export function AppLockScreen({ expectedPinHash, onUnlock }: AppLockScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (value: string) => {
    setChecking(true);
    setError(null);
    const hashed = await hashPin(value);
    setChecking(false);
    if (hashed === expectedPinHash) {
      setPin('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#f0f2f5] p-6 text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      <div className="w-full max-w-xs rounded-2xl border border-black/8 bg-white p-7 text-center shadow-lg dark:border-white/10 dark:bg-[#202c33]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
          <Lock className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-lg font-bold">WhatsApp Me Locked</h1>
        <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
          Enter your 4-digit App Lock PIN to unlock your chats.
        </p>

        <form
          className="mt-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length >= 4) void handleSubmit(pin);
          }}
        >
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            autoFocus
            value={pin}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
              setPin(cleaned);
              setError(null);
            }}
            placeholder="••••"
            className="w-full rounded-xl border border-black/15 bg-transparent px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] focus:border-[#008069] focus:outline-none dark:border-white/15"
          />
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          <button
            type="submit"
            disabled={checking || pin.length < 4}
            className="min-h-[44px] w-full rounded-lg bg-[#008069] text-sm font-semibold text-white hover:bg-[#006d59] disabled:opacity-40"
          >
            {checking ? 'Checking...' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}
