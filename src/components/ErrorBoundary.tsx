import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('WhatsApp Me ErrorBoundary caught:', error);
    const msg = error?.message || '';
    const isStaleModuleError =
      msg.includes("reading 'useState'") ||
      msg.includes("reading 'useEffect'") ||
      msg.includes("reading 'useContext'") ||
      msg.includes('Invalid hook call') ||
      msg.includes('Failed to fetch dynamically imported module');

    if (isStaleModuleError) {
      try {
        const flag = 'whatsapp-me-hook-recover-attempted';
        if (!sessionStorage.getItem(flag)) {
          sessionStorage.setItem(flag, '1');
          const tasks: Promise<unknown>[] = [];
          if (navigator.serviceWorker?.getRegistrations) {
            tasks.push(
              navigator.serviceWorker.getRegistrations().then((regs) =>
                Promise.all(regs.map((r) => r.unregister()))
              )
            );
          }
          if ('caches' in window) {
            tasks.push(
              caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            );
          }
          void Promise.all(tasks).finally(() => window.location.reload());
        }
      } catch {
        // Ignore storage errors and show manual Clear Cache button
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#f0f2f5] p-6 text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
          <div className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-8 text-center shadow-sm dark:border-white/10 dark:bg-[#202c33]">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold">Something interrupted WhatsApp Me</h1>
            <p className="mt-2 text-sm text-[#54656f] dark:text-[#aebac1]">
              {this.state.message.startsWith('{') ? 'A database permission or sync error occurred. Please reload.' : this.state.message}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#008069] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#006d59]"
              >
                <RefreshCw className="h-4 w-4" />
                Reload App
              </button>
              <button
                type="button"
                onClick={() => {
                  const tasks: Promise<unknown>[] = [];
                  try {
                    if (navigator.serviceWorker?.getRegistrations) {
                      tasks.push(
                        navigator.serviceWorker.getRegistrations().then((regs) =>
                          Promise.all(regs.map((r) => r.unregister()))
                        )
                      );
                    }
                  } catch {
                    // ignore
                  }
                  try {
                    if ('caches' in window && typeof window.caches?.keys === 'function') {
                      tasks.push(
                        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
                      );
                    }
                  } catch {
                    // ignore
                  }
                  void Promise.all(tasks).finally(() => window.location.reload());
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-black/15 px-4 py-2.5 text-sm font-medium text-[#111b21] transition-colors hover:bg-black/5 dark:border-white/15 dark:text-[#e9edef] dark:hover:bg-white/10"
              >
                Clear Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
