import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Mail,
  Phone,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { COUNTRY_CODES, type CountryCode } from '../lib/countries';
import { normalizePhone } from '../lib/mediaUtils';
import { PWAInstallButton } from './PWAInstallButton';
import heroDevicesImg from '../assets/images/signin_hero_devices_1798505501580.jpg';

type RegistrationStep = 'welcome' | 'auth' | 'sms-code';
type AuthMethod = 'phone' | 'email';
type EmailMode = 'signup' | 'signin';

const RECAPTCHA_CONTAINER_ID = 'wm-recaptcha-container';

export function SignInView() {
  const {
    sendPhoneOtp,
    verifyPhoneOtp,
    cancelPhoneOtp,
    registerWithEmail,
    signInWithEmail,
    sendPasswordReset,
    savePendingRegistrationPhone,
    authError,
    clearAuthError,
  } = useAuth();

  const [step, setStep] = useState<RegistrationStep>('welcome');
  const [method, setMethod] = useState<AuthMethod>('phone');
  const [emailMode, setEmailMode] = useState<EmailMode>('signup');

  // Phone SMS state
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>(COUNTRY_CODES[0]);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [localPhone, setLocalPhone] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Email state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Shared feedback state
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    return () => cancelPhoneOtp();
  }, [cancelPhoneOtp]);

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRY_CODES;
    return COUNTRY_CODES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.includes(q) ||
        c.iso.toLowerCase().includes(q)
    );
  }, [countryQuery]);

  const formattedFullPhone = useMemo(() => {
    const cleaned = localPhone.replace(/[^\d\s-]/g, '').trim();
    return cleaned ? `${selectedCountry.code} ${cleaned}` : selectedCountry.code;
  }, [selectedCountry.code, localPhone]);

  const e164Phone = useMemo(() => {
    const countryDigits = selectedCountry.code.replace(/\D/g, '');
    let localDigits = normalizePhone(localPhone);
    // Strip leading national trunk zero (e.g. 0241234567 -> +233241234567)
    if (localDigits.startsWith('0')) {
      localDigits = localDigits.replace(/^0+/, '');
    }
    return `+${countryDigits}${localDigits}`;
  }, [selectedCountry.code, localPhone]);

  const displayError = localError || authError;

  const resetMessages = () => {
    setLocalError(null);
    setNotice(null);
    clearAuthError();
  };

  const handlePhoneNext = () => {
    resetMessages();
    const localDigits = normalizePhone(localPhone).replace(/^0+/, '');
    if (localDigits.length < 6 || localDigits.length > 14) {
      setLocalError('Enter a valid phone number for your selected country (6–14 digits).');
      return;
    }
    setConfirmOpen(true);
  };

  const handleSendSms = async () => {
    setConfirmOpen(false);
    resetMessages();
    setSubmitting(true);
    try {
      savePendingRegistrationPhone(e164Phone);
      const res = await sendPhoneOtp(e164Phone, RECAPTCHA_CONTAINER_ID);
      if (res.ok) {
        setOtpCode('');
        setStep('sms-code');
        setResendCooldown(60);
        setNotice(`A 6-digit verification SMS was sent to ${formattedFullPhone}.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySms = async () => {
    resetMessages();
    const digits = otpCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setLocalError('Enter the 6-digit verification code from your SMS message.');
      return;
    }
    setSubmitting(true);
    try {
      await verifyPhoneOtp(digits);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters long.');
      return;
    }
    if (emailMode === 'signup' && password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (emailMode === 'signup') {
        await registerWithEmail(cleanEmail, password);
      } else {
        await signInWithEmail(cleanEmail, password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    resetMessages();
    setSubmitting(true);
    try {
      const res = await sendPasswordReset(email);
      if (res.ok) {
        setNotice(`Password reset link sent to ${email.trim()}. Check your inbox.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      {/* Invisible Firebase reCAPTCHA mount point */}
      <div id={RECAPTCHA_CONTAINER_ID} />

      {/* Emerald top band */}
      <div className="h-44 w-full shrink-0 bg-[#008069] dark:bg-[#005c4b]" />

      <div className="mx-auto -mt-28 w-full max-w-5xl flex-1 px-4 pb-10 sm:px-6">
        <div className="grid min-h-[560px] items-stretch overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm lg:grid-cols-12 dark:border-white/10 dark:bg-[#202c33]">
          {/* Left WhatsApp Registration & Sign-In Flow */}
          <div className="flex flex-col justify-between p-7 sm:p-10 lg:col-span-6">
            {step === 'welcome' && (
              <>
                <div className="flex flex-col items-center pt-4 text-center sm:pt-8">
                  <img
                    src="./icon.svg"
                    alt="WhatsApp Me"
                    className="h-20 w-20 rounded-2xl shadow-sm"
                  />
                  <h1 className="mt-7 text-2xl font-semibold tracking-tight text-[#111b21] sm:text-3xl dark:text-[#e9edef]">
                    Welcome to WhatsApp Me
                  </h1>
                  <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                    Register or sign in securely with your real phone number (SMS code) or your email address.
                  </p>

                  <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-black/10 px-3.5 py-1.5 text-xs font-medium text-[#008069] dark:border-white/15 dark:text-[#00a884]">
                    <Globe className="h-3.5 w-3.5" />
                    English
                  </div>
                </div>

                <div className="mt-10 space-y-3">
                  {displayError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200">
                      {displayError}
                    </div>
                  )}

                  <p className="text-center text-xs leading-relaxed text-[#667781] dark:text-[#8696a0]">
                    Read our <span className="font-medium text-[#008069] dark:text-[#00a884]">Privacy Policy</span>. Tap &ldquo;Agree and continue&rdquo; to accept the <span className="font-medium text-[#008069] dark:text-[#00a884]">Terms of Service</span>.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setEmailMode('signup');
                      setStep('auth');
                    }}
                    className="flex min-h-[46px] w-full items-center justify-center rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008069]"
                  >
                    Agree and continue
                  </button>

                  <PWAInstallButton />

                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setEmailMode('signin');
                      setStep('auth');
                    }}
                    className="w-full py-2 text-center text-xs font-medium text-[#008069] hover:underline dark:text-[#00a884]"
                  >
                    Already have an account? Sign in
                  </button>
                </div>
              </>
            )}

            {step === 'auth' && (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        cancelPhoneOtp();
                        setStep('welcome');
                      }}
                      aria-label="Back"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <span className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">
                      {method === 'phone' ? 'Step 1 of 3' : emailMode === 'signup' ? 'Create account' : 'Sign in'}
                    </span>
                  </div>

                  {/* Method Switcher: Phone number | Email */}
                  <div className="mt-5 grid grid-cols-2 rounded-xl bg-[#f0f2f5] p-1 dark:bg-[#2a3942]">
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        setMethod('phone');
                      }}
                      className={`flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors ${
                        method === 'phone'
                          ? 'bg-white text-[#008069] shadow-xs dark:bg-[#202c33] dark:text-[#00a884]'
                          : 'text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1] dark:hover:text-[#e9edef]'
                      }`}
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Phone number
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        cancelPhoneOtp();
                        setMethod('email');
                      }}
                      className={`flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors ${
                        method === 'email'
                          ? 'bg-white text-[#008069] shadow-xs dark:bg-[#202c33] dark:text-[#00a884]'
                          : 'text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1] dark:hover:text-[#e9edef]'
                      }`}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email
                    </button>
                  </div>

                  {method === 'phone' ? (
                    <div className="mt-6">
                      <h1 className="text-center text-xl font-semibold text-[#008069] dark:text-[#00a884]">
                        Enter your phone number
                      </h1>
                      <p className="mt-2 text-center text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                        We will send a real 6-digit SMS verification code to your phone number.
                      </p>

                      <div className="mx-auto mt-7 max-w-xs space-y-5">
                        <button
                          type="button"
                          onClick={() => {
                            setCountryQuery('');
                            setCountryPickerOpen(true);
                          }}
                          className="flex w-full items-center justify-between border-b-2 border-[#008069] pb-2 text-sm font-medium text-[#111b21] dark:border-[#00a884] dark:text-[#e9edef]"
                        >
                          <span className="flex items-center gap-2.5">
                            <span className="text-base">{selectedCountry.flag}</span>
                            <span>{selectedCountry.name}</span>
                          </span>
                          <ChevronDown className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
                        </button>

                        <div className="flex items-center gap-3">
                          <div className="flex w-20 shrink-0 items-center justify-center border-b-2 border-[#008069] pb-2 text-sm font-medium dark:border-[#00a884]">
                            {selectedCountry.code}
                          </div>
                          <input
                            type="tel"
                            inputMode="tel"
                            value={localPhone}
                            onChange={(e) => {
                              setLocalPhone(e.target.value);
                              setLocalError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handlePhoneNext();
                            }}
                            placeholder="Phone number"
                            autoFocus
                            className="min-w-0 flex-1 border-b-2 border-[#008069] bg-transparent pb-2 text-sm tracking-wide focus:outline-none dark:border-[#00a884] dark:text-[#e9edef]"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <form id="wm-email-form" onSubmit={(e) => void handleEmailSubmit(e)} className="mt-6 space-y-4">
                      <div className="text-center">
                        <h1 className="text-xl font-semibold text-[#008069] dark:text-[#00a884]">
                          {emailMode === 'signup' ? 'Register with email' : 'Sign in with email'}
                        </h1>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                          {emailMode === 'signup'
                            ? 'We will send a real verification link to your email to complete registration.'
                            : 'Enter your registered email and password to open your chats.'}
                        </p>
                      </div>

                      <div className="space-y-3 pt-1">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                            Email address
                          </label>
                          <input
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              setLocalError(null);
                            }}
                            placeholder="you@example.com"
                            className="h-11 w-full rounded-xl border border-black/15 bg-transparent px-3.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15 dark:focus:border-[#00a884]"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                            Password
                          </label>
                          <div className="relative">
                            <input
                              type={showPassword ? 'text' : 'password'}
                              autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                setLocalError(null);
                              }}
                              placeholder={emailMode === 'signup' ? 'At least 6 characters' : 'Your password'}
                              className="h-11 w-full rounded-xl border border-black/15 bg-transparent pr-10 pl-3.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15 dark:focus:border-[#00a884]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((s) => !s)}
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#54656f] hover:text-[#111b21] dark:text-[#aebac1]"
                            >
                              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>

                        {emailMode === 'signup' && (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                              Confirm password
                            </label>
                            <input
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={confirmPassword}
                              onChange={(e) => {
                                setConfirmPassword(e.target.value);
                                setLocalError(null);
                              }}
                              placeholder="Re-enter password"
                              className="h-11 w-full rounded-xl border border-black/15 bg-transparent px-3.5 text-sm focus:border-[#008069] focus:outline-none dark:border-white/15 dark:focus:border-[#00a884]"
                            />
                          </div>
                        )}

                        {emailMode === 'signin' && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleForgotPassword()}
                              className="text-xs font-medium text-[#008069] hover:underline disabled:opacity-50 dark:text-[#00a884]"
                            >
                              Forgot password?
                            </button>
                          </div>
                        )}
                      </div>
                    </form>
                  )}
                </div>

                <div className="mt-8 space-y-3">
                  {(displayError || notice) && (
                    <div
                      className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                        displayError
                          ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200'
                      }`}
                    >
                      {displayError || notice}
                    </div>
                  )}

                  {method === 'phone' ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handlePhoneNext}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? 'Sending SMS...' : 'Next'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="submit"
                        form="wm-email-form"
                        disabled={submitting}
                        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
                      >
                        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                        {submitting
                          ? emailMode === 'signup'
                            ? 'Sending verification email...'
                            : 'Signing in...'
                          : emailMode === 'signup'
                            ? 'Send verification email'
                            : 'Sign in'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          resetMessages();
                          setEmailMode((m) => (m === 'signup' ? 'signin' : 'signup'));
                        }}
                        className="w-full py-1.5 text-center text-xs font-medium text-[#008069] hover:underline dark:text-[#00a884]"
                      >
                        {emailMode === 'signup'
                          ? 'Already have an account? Sign in'
                          : 'Need an account? Register with email'}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}

            {step === 'sms-code' && (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        cancelPhoneOtp();
                        setStep('auth');
                      }}
                      aria-label="Back"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <span className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">Step 2 of 3</span>
                  </div>

                  <div className="mt-6 flex flex-col items-center text-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
                      <ShieldCheck className="h-8 w-8" />
                    </div>
                    <h1 className="mt-5 text-xl font-semibold text-[#008069] dark:text-[#00a884]">
                      Verify {formattedFullPhone}
                    </h1>
                    <p className="mt-2.5 max-w-sm text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                      Enter the 6-digit SMS code sent to your phone number to complete registration.
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        cancelPhoneOtp();
                        setStep('auth');
                      }}
                      className="mt-2 text-xs font-semibold text-[#008069] hover:underline dark:text-[#00a884]"
                    >
                      Wrong number?
                    </button>

                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        setLocalError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleVerifySms();
                      }}
                      placeholder="— — — — — —"
                      autoFocus
                      className="mt-7 h-14 w-56 rounded-xl border-2 border-[#008069] bg-transparent text-center font-mono text-2xl font-bold tracking-[0.35em] focus:outline-none dark:border-[#00a884]"
                    />
                  </div>
                </div>

                <div className="mt-8 space-y-3">
                  {(displayError || notice) && (
                    <div
                      className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                        displayError
                          ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200'
                      }`}
                    >
                      {displayError || notice}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting || otpCode.length !== 6}
                    onClick={() => void handleVerifySms()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#008069] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? 'Verifying code...' : 'Verify & Continue'}
                  </button>

                  <button
                    type="button"
                    disabled={submitting || resendCooldown > 0}
                    onClick={() => void handleSendSms()}
                    className="w-full py-1.5 text-center text-xs font-medium text-[#008069] hover:underline disabled:opacity-50 dark:text-[#00a884]"
                  >
                    {resendCooldown > 0 ? `Resend SMS in ${resendCooldown}s` : 'Resend SMS code'}
                  </button>
                </div>
              </>
            )}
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

      {/* Country Picker Modal */}
      {countryPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[80vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-[#202c33]">
            <div className="flex items-center justify-between border-b border-black/8 px-4 py-3 dark:border-white/10">
              <h2 className="text-sm font-semibold">Choose a country</h2>
              <button
                type="button"
                onClick={() => setCountryPickerOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-black/8 p-3 dark:border-white/10">
              <div className="flex h-9 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 dark:bg-[#2a3942]">
                <Search className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#8696a0]" />
                <input
                  type="text"
                  value={countryQuery}
                  onChange={(e) => setCountryQuery(e.target.value)}
                  placeholder="Search country or code"
                  autoFocus
                  className="w-full bg-transparent text-sm focus:outline-none dark:text-[#e9edef]"
                />
              </div>
            </div>
            <div className="wa-scroll flex-1 overflow-y-auto p-1.5">
              {filteredCountries.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#667781] dark:text-[#8696a0]">No matching country</p>
              ) : (
                filteredCountries.map((country) => {
                  const isActive = country.iso === selectedCountry.iso;
                  return (
                    <button
                      key={`${country.iso}-${country.code}`}
                      type="button"
                      onClick={() => {
                        setSelectedCountry(country);
                        setCountryPickerOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm ${
                        isActive
                          ? 'bg-[#008069]/10 font-semibold text-[#008069] dark:bg-[#00a884]/15 dark:text-[#00a884]'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span className="text-base">{country.flag}</span>
                        <span className="truncate">{country.name}</span>
                      </span>
                      <span className="ml-2 shrink-0 text-xs text-[#667781] tabular-nums dark:text-[#8696a0]">
                        {country.code}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Classic WhatsApp Phone Confirmation Dialog */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xs rounded-2xl bg-white p-6 shadow-xl dark:bg-[#202c33]">
            <p className="text-[13px] text-[#54656f] dark:text-[#aebac1]">You entered the phone number:</p>
            <p className="mt-3 text-base font-bold tracking-wide text-[#111b21] tabular-nums dark:text-[#e9edef]">
              {formattedFullPhone}
            </p>
            <p className="mt-3 text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
              We will send a real SMS verification code to this number. Is this OK?
            </p>
            <div className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => void handleSendSms()}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
              >
                Send SMS
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
