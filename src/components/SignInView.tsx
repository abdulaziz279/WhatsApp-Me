import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Globe,
  Loader2,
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

type RegistrationStep = 'welcome' | 'phone' | 'verify';

export function SignInView() {
  const { signInWithGoogle, savePendingRegistrationPhone, authError, clearAuthError } = useAuth();

  const [step, setStep] = useState<RegistrationStep>('welcome');
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>(COUNTRY_CODES[0]);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [localPhone, setLocalPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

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

  const handlePhoneNext = () => {
    clearAuthError();
    const localDigits = normalizePhone(localPhone);
    if (localDigits.length < 6 || localDigits.length > 14) {
      setPhoneError('Enter a valid phone number for your selected country (6–14 digits).');
      return;
    }
    setPhoneError(null);
    setConfirmOpen(true);
  };

  const handleVerifyWithGoogle = async () => {
    setSubmitting(true);
    clearAuthError();
    try {
      savePendingRegistrationPhone(formattedFullPhone);
      await signInWithGoogle(undefined, { isRegistration: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickSignIn = async () => {
    setSubmitting(true);
    clearAuthError();
    try {
      await signInWithGoogle(undefined, { isRegistration: false });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      {/* Emerald top band */}
      <div className="h-44 w-full shrink-0 bg-[#008069] dark:bg-[#005c4b]" />

      <div className="mx-auto -mt-28 w-full max-w-5xl flex-1 px-4 pb-10 sm:px-6">
        <div className="grid min-h-[540px] items-stretch overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm lg:grid-cols-12 dark:border-white/10 dark:bg-[#202c33]">
          {/* Left WhatsApp Registration Flow */}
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
                    Simple, reliable private messaging, voice and video calls, group chats, and offline sync across your devices.
                  </p>

                  <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-black/10 px-3.5 py-1.5 text-xs font-medium text-[#008069] dark:border-white/15 dark:text-[#00a884]">
                    <Globe className="h-3.5 w-3.5" />
                    English
                  </div>
                </div>

                <div className="mt-10 space-y-3">
                  {authError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200">
                      {authError}
                    </div>
                  )}

                  <p className="text-center text-xs leading-relaxed text-[#667781] dark:text-[#8696a0]">
                    Read our <span className="font-medium text-[#008069] dark:text-[#00a884]">Privacy Policy</span>. Tap &ldquo;Agree and continue&rdquo; to accept the <span className="font-medium text-[#008069] dark:text-[#00a884]">Terms of Service</span>.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      clearAuthError();
                      setStep('phone');
                    }}
                    className="flex min-h-[46px] w-full items-center justify-center rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008069]"
                  >
                    Agree and continue
                  </button>

                  <PWAInstallButton />

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleQuickSignIn()}
                    className="w-full py-2 text-center text-xs font-medium text-[#008069] hover:underline disabled:opacity-50 dark:text-[#00a884]"
                  >
                    {submitting ? 'Signing in...' : 'Already have an account? Sign in'}
                  </button>
                </div>
              </>
            )}

            {step === 'phone' && (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneError(null);
                        setStep('welcome');
                      }}
                      aria-label="Back"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <span className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">Step 1 of 3</span>
                  </div>

                  <h1 className="mt-4 text-center text-xl font-semibold text-[#008069] dark:text-[#00a884]">
                    Enter your phone number
                  </h1>
                  <p className="mt-2.5 text-center text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                    WhatsApp Me uses your number so contacts can find you easily. Carrier rates never apply.
                  </p>

                  {/* Country Selector */}
                  <div className="mx-auto mt-8 max-w-xs space-y-5">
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

                    {/* Split dial code + local phone input */}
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
                          setPhoneError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handlePhoneNext();
                        }}
                        placeholder="Phone number"
                        autoFocus
                        className="min-w-0 flex-1 border-b-2 border-[#008069] bg-transparent pb-2 text-sm tracking-wide focus:outline-none dark:border-[#00a884] dark:text-[#e9edef]"
                      />
                    </div>

                    {phoneError && (
                      <p className="text-center text-xs text-rose-600 dark:text-rose-400">{phoneError}</p>
                    )}
                  </div>
                </div>

                <div className="mt-10 space-y-3">
                  <button
                    type="button"
                    onClick={handlePhoneNext}
                    className="flex min-h-[46px] w-full items-center justify-center rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#006d59]"
                  >
                    Next
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleQuickSignIn()}
                    className="w-full py-1.5 text-center text-xs font-medium text-[#008069] hover:underline dark:text-[#00a884]"
                  >
                    Already registered? Sign in directly
                  </button>
                </div>
              </>
            )}

            {step === 'verify' && (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        clearAuthError();
                        setStep('phone');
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
                    <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
                      This web app verifies your identity securely using your Google account instead of SMS codes, then binds your confirmed phone number so contacts can reach you.
                    </p>

                    <div className="mt-5 flex items-center gap-2 rounded-xl bg-[#f0f2f5] px-4 py-2.5 text-sm font-medium dark:bg-[#2a3942]">
                      <Phone className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
                      <span className="tabular-nums">{formattedFullPhone}</span>
                      <button
                        type="button"
                        onClick={() => setStep('phone')}
                        className="ml-2 text-xs font-semibold text-[#008069] hover:underline dark:text-[#00a884]"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-10 space-y-3">
                  {authError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-200">
                      {authError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleVerifyWithGoogle()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-full bg-[#008069] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <svg className="h-5 w-5 rounded-full bg-white p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
                        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
                        <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
                        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
                      </svg>
                    )}
                    {submitting ? 'Verifying...' : 'Verify with Google'}
                  </button>

                  <p className="text-center text-xs text-[#667781] dark:text-[#8696a0]">
                    After verification, you&apos;ll set up your profile photo and name to start chatting.
                  </p>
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
              Is this OK, or would you like to edit the number?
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
                onClick={() => {
                  setConfirmOpen(false);
                  setStep('verify');
                }}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
