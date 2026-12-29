import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] font-medium text-white transition-colors hover:bg-[#006d59] ${
          compact ? 'min-h-[38px] px-3 py-1.5 text-xs' : 'min-h-[44px] w-full px-4 py-2.5 text-sm'
        } whitespace-nowrap shrink-0`}
      >
        <Download className="h-4 w-4" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-lg border border-black/15 bg-white font-medium text-[#111b21] transition-colors hover:bg-[#f0f2f5] dark:border-white/15 dark:bg-[#202c33] dark:text-[#e9edef] dark:hover:bg-[#2a3942] ${
            compact ? 'min-h-[38px] px-3 py-1.5 text-xs' : 'min-h-[44px] w-full px-4 py-2.5 text-sm'
          } whitespace-nowrap shrink-0`}
        >
          <Download className="h-4 w-4" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-[#202c33]">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">Install WhatsApp Me on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#54656f] dark:text-[#aebac1]">
                <li className="flex items-center gap-2">
                  <span className="font-semibold text-[#111b21] dark:text-[#e9edef]">1.</span>
                  Tap the <Share className="inline h-4 w-4 text-[#008069] dark:text-[#00a884]" /> Share button in Safari.
                </li>
                <li>
                  <span className="font-semibold text-[#111b21] dark:text-[#e9edef]">2.</span> Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  <span className="font-semibold text-[#111b21] dark:text-[#e9edef]">3.</span> Tap <strong>Add</strong> to launch offline-ready.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 min-h-[44px] w-full rounded-lg bg-[#008069] text-sm font-medium text-white hover:bg-[#006d59]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
