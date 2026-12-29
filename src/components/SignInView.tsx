import { Phone, Video, Mic, Paperclip, WifiOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import heroDevicesImg from '../assets/images/signin_hero_devices_1798505501580.jpg';

export function SignInView() {
  const { signInWithGoogle, authError } = useAuth();

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      {/* Subtle emerald top band echoing WhatsApp Web */}
      <div className="h-44 w-full shrink-0 bg-[#008069] dark:bg-[#005c4b]" />

      <div className="mx-auto -mt-28 w-full max-w-5xl flex-1 px-4 pb-10 sm:px-6">
        <div className="grid items-stretch overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm lg:grid-cols-12 dark:border-white/10 dark:bg-[#202c33]">
          {/* Left Sign-In Zone */}
          <div className="flex flex-col justify-between p-8 sm:p-10 lg:col-span-6">
            <div>
              <div className="flex items-center gap-3">
                <img
                  src="./icon.svg"
                  alt="WhatsApp Me"
                  className="h-11 w-11 rounded-xl shadow-xs"
                />
                <span className="text-xl font-bold tracking-tight whitespace-nowrap">WhatsApp Me</span>
              </div>

              <h1 className="mt-8 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
                Simple, fast messaging across all your devices
              </h1>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                Real-time chats, voice notes, audio and video calls, file sharing, disappearing messages, and offline sync backed by cloud storage.
              </p>

              <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 text-sm text-[#3b4a54] dark:text-[#d1d7db]">
                <div className="flex items-center gap-2.5">
                  <Video className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Video calls</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Audio calls</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Mic className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Voice notes</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Paperclip className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Any file type</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <WifiOff className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Works offline</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#008069] dark:text-[#00a884]" />
                  <span>Cloud synced</span>
                </div>
              </div>
            </div>

            <div className="mt-10 space-y-3">
              {authError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-lg bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008069]"
              >
                <svg className="h-5 w-5 rounded-full bg-white p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
                </svg>
                Continue with Google
              </button>

              <PWAInstallButton />

              <p className="pt-1 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                Sign in to sync your messages, contacts, media, and call history across devices.
              </p>
            </div>
          </div>

          {/* Right Editorial Media Panel */}
          <div className="relative hidden overflow-hidden bg-[#dfe5e7] lg:col-span-6 lg:block dark:bg-[#111b21]">
            <img
              src={heroDevicesImg}
              alt="Smartphone and laptop ready for messaging on a modern stone desk"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
            <div className="absolute right-8 bottom-8 left-8 text-white">
              <p className="text-sm font-medium text-white/95">
                Online &amp; offline ready
              </p>
              <p className="mt-1 text-xs leading-relaxed text-white/80">
                Messages drafted offline are queued safely on your device and delivered automatically as soon as your connection returns.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
