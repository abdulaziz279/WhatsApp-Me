import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, Mail, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function VerifyEmailView() {
  const { user, authError, clearAuthError, checkEmailVerified, resendEmailVerification, signOut } = useAuth();
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Automatically check every 4 seconds so verification completes the moment the link is clicked
  useEffect(() => {
    const timer = window.setInterval(() => {
      void checkEmailVerified();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [checkEmailVerified]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const handleCheck = async () => {
    setChecking(true);
    setNotice(null);
    clearAuthError();
    try {
      const verified = await checkEmailVerified();
      if (!verified) {
        setNotice('Not verified yet. Open the verification email in your inbox (or spam folder), click the link, then tap here again.');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setNotice(null);
    clearAuthError();
    try {
      const res = await resendEmailVerification();
      if (res.ok) {
        setNotice(`A fresh verification email was sent to ${user?.email || 'your email address'}.`);
        setCooldown(45);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      <div className="h-44 w-full shrink-0 bg-[#008069] dark:bg-[#005c4b]" />

      <div className="mx-auto -mt-28 w-full max-w-md flex-1 px-4 pb-10">
        <div className="rounded-2xl border border-black/8 bg-white p-7 text-center shadow-sm sm:p-9 dark:border-white/10 dark:bg-[#202c33]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
            <Mail className="h-8 w-8" />
          </div>

          <h1 className="mt-5 text-xl font-semibold text-[#008069] dark:text-[#00a884]">
            Verify your email
          </h1>
          <p className="mt-2.5 text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
            We sent a verification link to{' '}
            <span className="font-semibold text-[#111b21] dark:text-[#e9edef]">
              {user?.email || 'your email'}
            </span>
            . Click that link to finish creating your account — this page will continue automatically.
          </p>

          {(authError || notice) && (
            <div
              className={`mt-5 rounded-lg border px-3.5 py-2.5 text-left text-xs ${
                authError
                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200'
              }`}
            >
              {authError || notice}
            </div>
          )}

          <div className="mt-7 space-y-3">
            <button
              type="button"
              disabled={checking}
              onClick={() => void handleCheck()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#008069] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
            >
              {checking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {checking ? 'Checking...' : "I've verified my email"}
            </button>

            <button
              type="button"
              disabled={resending || cooldown > 0}
              onClick={() => void handleResend()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-black/15 px-5 text-xs font-semibold text-[#111b21] transition-colors hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:text-[#e9edef] dark:hover:bg-white/10"
            >
              {resending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {cooldown > 0 ? `Resend email in ${cooldown}s` : 'Resend verification email'}
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center gap-1.5 pt-2 text-xs font-medium text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1] dark:hover:text-[#e9edef]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Use a different email or phone number
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
