import { useRef, useState } from 'react';
import { Camera, Loader2, User, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { blobToDataURL, compressImageBlob } from '../lib/mediaUtils';
import { LIMITS } from '../types';

export function ProfileSetupView() {
  const { user, profile, pendingRegistrationPhone, completeOnboarding } = useAuth();
  const [displayName, setDisplayName] = useState(
    profile?.displayName || user?.displayName || ''
  );
  const [about, setAbout] = useState(
    profile?.about || 'Hey there! I am using WhatsApp Me.'
  );
  const [photoURL, setPhotoURL] = useState(
    profile?.photoURL || user?.photoURL || ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handlePickPhoto = async (file: File) => {
    setError(null);
    try {
      const compressed = await compressImageBlob(file, 256, 0.72);
      const dataUrl = await blobToDataURL(compressed);
      if (dataUrl.length <= LIMITS.PHOTO_URL_MAX) {
        setPhotoURL(dataUrl);
      } else {
        setError('That image is too large. Please choose a smaller photo.');
      }
    } catch {
      setError('Could not process that image.');
    }
  };

  const handleFinish = async (skip = false) => {
    const cleanName = skip
      ? displayName.trim() || user?.displayName || 'User'
      : displayName.trim();
    if (!cleanName) {
      setError('Please enter your name to finish setting up your profile.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await completeOnboarding({
        displayName: cleanName,
        photoURL: skip ? photoURL || user?.photoURL || '' : photoURL,
        about: about.trim() || 'Hey there! I am using WhatsApp Me.',
        phoneNumber: pendingRegistrationPhone || user?.phoneNumber || profile?.phoneNumber || undefined,
      });
    } catch {
      setError('Could not save your profile right now. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      <div className="h-44 w-full shrink-0 bg-[#008069] dark:bg-[#005c4b]" />

      <div className="mx-auto -mt-28 w-full max-w-md flex-1 px-4 pb-10">
        <div className="rounded-2xl border border-black/8 bg-white p-7 shadow-sm sm:p-9 dark:border-white/10 dark:bg-[#202c33]">
          <div className="text-center">
            <span className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">Step 3 of 3</span>
            <h1 className="mt-2 text-xl font-semibold text-[#008069] dark:text-[#00a884]">
              Profile info
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-[#54656f] dark:text-[#aebac1]">
              Please provide your name and an optional profile photo.
            </p>
          </div>

          {/* Circular Avatar Picker */}
          <div className="mt-7 flex justify-center">
            <div className="relative">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Choose profile photo"
                className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-[#e9edef] text-[#54656f] ring-4 ring-[#008069]/15 transition-colors hover:bg-[#dfe5e7] dark:bg-[#2a3942] dark:text-[#aebac1]"
              >
                {photoURL ? (
                  <img src={photoURL} alt="Profile preview" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-12 w-12 opacity-60" />
                )}
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Upload photo"
                className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full bg-[#008069] text-white shadow-md hover:bg-[#006d59]"
              >
                <Camera className="h-4 w-4" />
              </button>
              {photoURL && (
                <button
                  type="button"
                  onClick={() => setPhotoURL('')}
                  aria-label="Remove photo"
                  className="absolute top-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handlePickPhoto(file);
                }}
              />
            </div>
          </div>

          <div className="mt-7 space-y-5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#008069] dark:text-[#00a884]">
                Your name
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleFinish(false);
                  }}
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  placeholder="Type your name here"
                  autoFocus
                  className="w-full border-b-2 border-[#008069] bg-transparent pr-10 pb-2 text-sm focus:outline-none dark:border-[#00a884] dark:text-[#e9edef]"
                />
                <span className="absolute right-0 bottom-2 text-[11px] text-[#667781] tabular-nums dark:text-[#8696a0]">
                  {LIMITS.DISPLAY_NAME_MAX - displayName.length}
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                About (optional)
              </label>
              <input
                type="text"
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                maxLength={LIMITS.ABOUT_MAX}
                placeholder="Hey there! I am using WhatsApp Me."
                className="w-full border-b border-black/20 bg-transparent pb-2 text-sm focus:border-[#008069] focus:outline-none dark:border-white/20 dark:focus:border-[#00a884] dark:text-[#e9edef]"
              />
            </div>

            {(pendingRegistrationPhone || profile?.phoneNumber) && (
              <p className="rounded-lg bg-[#f0f2f5] px-3 py-2 text-center text-xs text-[#54656f] tabular-nums dark:bg-[#2a3942] dark:text-[#aebac1]">
                Linked number: <span className="font-semibold text-[#111b21] dark:text-[#e9edef]">{pendingRegistrationPhone || profile?.phoneNumber}</span>
              </p>
            )}

            {error && (
              <p className="text-center text-xs text-rose-600 dark:text-rose-400">{error}</p>
            )}
          </div>

          <div className="mt-8 space-y-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish(false)}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#008069] text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Saving profile...' : 'Next'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish(true)}
              className="w-full py-1.5 text-center text-xs font-medium text-[#667781] hover:text-[#111b21] dark:text-[#8696a0] dark:hover:text-[#e9edef]"
            >
              Skip for now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
