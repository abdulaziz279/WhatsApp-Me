import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  RecaptchaVerifier,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut as firebaseSignOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { GOOGLE_CONTACTS_SCOPES } from '../lib/googleContacts';
import { hashEmail, hashPhone, normalizePhone } from '../lib/mediaUtils';
import { clearLocalMediaCache } from '../lib/offlineDb';
import { LIMITS, type SavedAccount, type UserProfile } from '../types';

const SAVED_ACCOUNTS_KEY = 'whatsapp-me-saved-accounts';
const PENDING_REG_PHONE_KEY = 'whatsapp-me-pending-reg-phone';
const NEEDS_PROFILE_SETUP_KEY = 'whatsapp-me-needs-profile-setup';

// Keep Google Workspace OAuth token strictly in memory (never localStorage/sessionStorage)
let inMemoryGoogleToken: string | null = null;
let inMemoryGoogleTokenUid: string | null = null;

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  isSwitchingAccount: boolean;
  savedAccounts: SavedAccount[];
  hasGoogleContactsToken: boolean;
  needsEmailVerification: boolean;
  needsProfileSetup: boolean;
  pendingRegistrationPhone: string;
  clearAuthError: () => void;
  savePendingRegistrationPhone: (phone: string) => void;
  clearPendingRegistrationPhone: () => void;
  completeOnboarding: (data: {
    displayName: string;
    photoURL?: string;
    about?: string;
    phoneNumber?: string;
  }) => Promise<void>;
  sendPhoneOtp: (e164Phone: string, recaptchaContainerId: string) => Promise<{ ok: boolean; error?: string }>;
  verifyPhoneOtp: (code: string) => Promise<{ ok: boolean; error?: string }>;
  cancelPhoneOtp: () => void;
  registerWithEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signInWithEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  resendEmailVerification: () => Promise<{ ok: boolean; error?: string }>;
  checkEmailVerified: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  signInWithGoogle: (loginHintEmail?: string, opts?: { isRegistration?: boolean }) => Promise<void>;
  connectGoogleContacts: () => Promise<{ token: string | null; error?: string | null; cancelled?: boolean }>;
  clearGoogleContactsToken: () => void;
  switchAccount: (email?: string) => Promise<void>;
  removeSavedAccount: (uid: string) => void;
  signOut: () => Promise<void>;
  deleteMyAccount: () => Promise<void>;
  updateProfileSettings: (patch: Partial<UserProfile>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedAccounts(list: SavedAccount[]) {
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {
    // Ignore storage quota issues
  }
}

function applyTheme(theme?: 'light' | 'dark' | 'system') {
  let savedTheme: 'light' | 'dark' | 'system' = 'system';
  try {
    savedTheme = (localStorage.getItem('chatflow-theme') as 'light' | 'dark' | 'system') || 'system';
  } catch {
    // ignore storage restrictions
  }
  const mode = theme || savedTheme;
  try {
    localStorage.setItem('chatflow-theme', mode);
  } catch {
    // ignore storage restrictions
  }
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const shouldDark = mode === 'dark' || (mode === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldDark);
}

function formatGoogleAuthError(err: unknown, activeEmail?: string | null): string | null {
  const code = (err as { code?: string })?.code || '';
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return null;
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  switch (code) {
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return `The domain "${host}" is not authorized yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/network-request-failed':
      return 'Network connection interrupted during Google verification. Check your internet and try again.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in Firebase Authentication yet.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google sign-in popup is not supported in this browser window. Open the app in Chrome, Safari, or Edge and try again.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage or cookies are blocked, which prevents Google sign-in.';
    case 'auth/user-disabled':
      return 'This Google account has been disabled.';
    case 'auth/user-mismatch':
      return activeEmail
        ? `Please select the same Google account you are signed in with (${activeEmail}).`
        : 'Please select the same Google account that is currently signed in.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a moment and try again.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'Firebase authentication configuration is not authorized for this app.';
    case 'auth/admin-restricted-operation':
      return 'Sign-in is temporarily restricted by Firebase project settings.';
    case 'auth/invalid-phone-number':
      return 'Enter a valid phone number including the country code (for example +233241234567).';
    case 'auth/missing-phone-number':
      return 'Please enter your phone number first.';
    case 'auth/invalid-verification-code':
      return 'That verification code is incorrect. Check the SMS and try again.';
    case 'auth/missing-verification-code':
      return 'Please enter the 6-digit verification code sent to your phone.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'That verification code has expired. Tap Resend code to receive a new SMS.';
    case 'auth/captcha-check-failed':
      return 'Security verification failed. Reload the page and try sending the SMS code again.';
    case 'auth/billing-not-enabled':
      return 'Real SMS sending requires Firebase Phone Auth billing (Blaze plan) or test phone numbers configured in Firebase Console.';
    case 'auth/quota-exceeded':
      return 'SMS quota has been reached for now. Please try again later or sign in with email.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Switch to Sign in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please check your details and try again.';
    case 'auth/internal-error':
      return 'Authentication encountered an internal error. Verify that Phone and Email/Password sign-in are enabled in Firebase Console.';
    default: {
      const rawMsg = err instanceof Error ? err.message : '';
      if (/access blocked|verification process|not completed/i.test(rawMsg)) {
        return 'Google blocked access because the OAuth consent screen for this project is unverified or in Testing mode. Use Phone number or Email sign-in instead.';
      }
      return rawMsg || 'Unable to complete verification right now.';
    }
  }
}

function isPhoneAuthUser(u: User): boolean {
  return Boolean(
    u.phoneNumber && u.providerData.some((p) => p.providerId === 'phone')
  );
}

function isAccountVerified(u: User): boolean {
  return Boolean(u.emailVerified || isPhoneAuthUser(u));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => loadSavedAccounts());
  const [hasGoogleContactsToken, setHasGoogleContactsToken] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const signInInFlightRef = useRef(false);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const confirmationResultRef = useRef<ConfirmationResult | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(NEEDS_PROFILE_SETUP_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [pendingRegistrationPhone, setPendingRegistrationPhone] = useState<string>(() => {
    try {
      return sessionStorage.getItem(PENDING_REG_PHONE_KEY) || '';
    } catch {
      return '';
    }
  });

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const savePendingRegistrationPhone = useCallback((phone: string) => {
    const clean = phone.trim().slice(0, LIMITS.PHONE_MAX);
    setPendingRegistrationPhone(clean);
    try {
      if (clean) sessionStorage.setItem(PENDING_REG_PHONE_KEY, clean);
      else sessionStorage.removeItem(PENDING_REG_PHONE_KEY);
    } catch {
      // ignore sessionStorage failures
    }
  }, []);

  const clearPendingRegistrationPhone = useCallback(() => {
    setPendingRegistrationPhone('');
    try {
      sessionStorage.removeItem(PENDING_REG_PHONE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const recordSavedAccount = useCallback((acct: SavedAccount) => {
    setSavedAccounts((prev) => {
      const next = [acct, ...prev.filter((a) => a.uid !== acct.uid)].slice(0, 8);
      persistSavedAccounts(next);
      return next;
    });
  }, []);

  const removeSavedAccount = useCallback((uid: string) => {
    setSavedAccounts((prev) => {
      const next = prev.filter((a) => a.uid !== uid);
      persistSavedAccounts(next);
      return next;
    });
  }, []);

  const clearGoogleContactsToken = useCallback(() => {
    inMemoryGoogleToken = null;
    inMemoryGoogleTokenUid = null;
    setHasGoogleContactsToken(false);
  }, []);

  useEffect(() => {
    let resolved = false;
    const safetyTimer = window.setTimeout(() => {
      if (!resolved) {
        resolved = true;
        setAuthReady(true);
      }
    }, 6000);
    const unsub = onAuthStateChanged(
      auth,
      (nextUser) => {
        resolved = true;
        window.clearTimeout(safetyTimer);
        if (!nextUser) {
          inMemoryGoogleToken = null;
          inMemoryGoogleTokenUid = null;
          setHasGoogleContactsToken(false);
          setProfile(null);
          setNeedsEmailVerification(false);
        } else {
          if (inMemoryGoogleTokenUid && inMemoryGoogleTokenUid !== nextUser.uid) {
            inMemoryGoogleToken = null;
            inMemoryGoogleTokenUid = null;
            setHasGoogleContactsToken(false);
            setProfile(null);
          }
          setNeedsEmailVerification(!isAccountVerified(nextUser));
        }
        setUser(nextUser);
        setAuthReady(true);
      },
      () => {
        resolved = true;
        window.clearTimeout(safetyTimer);
        setAuthReady(true);
      }
    );
    return () => {
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, []);

  // Ensure profile + publicUser + emailDirectory + phoneDirectory hash exist and sync presence
  useEffect(() => {
    if (!authReady || !user || needsEmailVerification) return;
    let active = true;
    const uid = user.uid;
    const userRef = doc(db, 'users', uid);
    const pubRef = doc(db, 'publicUsers', uid);

    const isStillCurrent = () => active && auth.currentUser?.uid === uid;

    const bootstrap = async () => {
      try {
        const snap = await getDoc(userRef);
        if (!isStillCurrent()) return;

        const displayName = (
          user.displayName ||
          user.email?.split('@')[0] ||
          user.phoneNumber ||
          'User'
        ).slice(0, LIMITS.DISPLAY_NAME_MAX);
        const photoURL = (user.photoURL || '').slice(0, LIMITS.PHOTO_URL_MAX);
        const handle = displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 80);

        let regPhone = '';
        let cameFromRegistration = false;
        try {
          regPhone = (sessionStorage.getItem(PENDING_REG_PHONE_KEY) || '').trim().slice(0, LIMITS.PHONE_MAX);
          cameFromRegistration = sessionStorage.getItem(NEEDS_PROFILE_SETUP_KEY) === '1';
        } catch {
          // ignore
        }

        const isNewUser = !snap.exists();
        const existingPhone = snap.exists() ? String(snap.data().phoneNumber || '') : '';
        const targetPhone =
          regPhone && (!existingPhone || cameFromRegistration)
            ? regPhone
            : existingPhone || user.phoneNumber || '';

        if (isNewUser) {
          await setDoc(userRef, {
            uid,
            email: (user.email || '').slice(0, 254),
            phoneNumber: targetPhone,
            displayName,
            photoURL,
            about: 'Hey there! I am using WhatsApp Me.',
            privacyLastSeen: 'everyone',
            privacyPhoto: 'everyone',
            privacyReadReceipts: true,
            theme: (() => {
              try {
                return (localStorage.getItem('chatflow-theme') as 'light' | 'dark' | 'system') || 'system';
              } catch {
                return 'system' as const;
              }
            })(),
            enterToSend: true,
            soundEnabled: true,
            blockedUsers: [],
            archivedChats: [],
            pinnedChats: [],
            mutedChats: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (regPhone && regPhone !== existingPhone) {
          await updateDoc(userRef, {
            phoneNumber: regPhone,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        if (!isStillCurrent()) return;

        // First-time registration (or explicit registration flow on a new account) enters Profile Info screen
        if (isNewUser || cameFromRegistration) {
          try {
            sessionStorage.setItem(NEEDS_PROFILE_SETUP_KEY, '1');
          } catch {
            // ignore
          }
          setNeedsProfileSetup(true);
        }

        const pubSnap = await getDoc(pubRef);
        if (!isStillCurrent()) return;

        const showLastSeen = snap.exists() ? snap.data().privacyLastSeen !== 'nobody' : true;
        if (!pubSnap.exists()) {
          await setDoc(pubRef, {
            uid,
            displayName,
            handle,
            photoURL,
            about: snap.exists() ? (snap.data().about || 'Hey there! I am using WhatsApp Me.') : 'Hey there! I am using WhatsApp Me.',
            isOnline: navigator.onLine,
            showLastSeen,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(pubRef, {
            isOnline: navigator.onLine,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (!isStillCurrent()) return;

        if (user.email) {
          const emailHash = await hashEmail(user.email);
          if (!isStillCurrent()) return;
          const dirRef = doc(db, 'emailDirectory', emailHash);
          const dirSnap = await getDoc(dirRef).catch(() => null);
          if (isStillCurrent() && (!dirSnap || !dirSnap.exists())) {
            await setDoc(dirRef, { uid, createdAt: serverTimestamp() }).catch(() => undefined);
          }
        }

        if (normalizePhone(targetPhone) && isStillCurrent()) {
          const pHash = await hashPhone(targetPhone);
          if (pHash && isStillCurrent()) {
            const pRef = doc(db, 'phoneDirectory', pHash);
            const pSnap = await getDoc(pRef).catch(() => null);
            if (isStillCurrent() && (!pSnap || !pSnap.exists())) {
              await setDoc(pRef, { uid, createdAt: serverTimestamp() }).catch(() => undefined);
            }
          }
        }

        if (regPhone && isStillCurrent()) {
          try {
            sessionStorage.removeItem(PENDING_REG_PHONE_KEY);
          } catch {
            // ignore
          }
          setPendingRegistrationPhone('');
        }
      } catch (err) {
        // Ignore transient permission errors after the user switched accounts or signed out
        if (isStillCurrent()) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
        }
      }
    };

    void bootstrap();

    const unsubProfile = onSnapshot(
      userRef,
      (snap) => {
        if (!isStillCurrent() || !snap.exists()) return;
        const data = snap.data() as UserProfile;
        setProfile(data);
        applyTheme(data.theme);
        recordSavedAccount({
          uid,
          email: data.email || user.email || '',
          displayName: data.displayName || user.displayName || 'User',
          photoURL: data.photoURL || user.photoURL || '',
          phoneNumber: data.phoneNumber || '',
          lastUsedMs: Date.now(),
        });
      },
      (err) => {
        if (isStillCurrent()) {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        }
      }
    );

    const setPresence = (online: boolean) => {
      // Never write presence to a previous user's document after an account switch
      if (auth.currentUser?.uid !== uid) return;
      void updateDoc(pubRef, {
        isOnline: online,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    };

    const onVisibility = () => setPresence(document.visibilityState === 'visible' && navigator.onLine);
    const onOnline = () => setPresence(true);
    const onOffline = () => setPresence(false);
    const onBeforeUnload = () => setPresence(false);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      active = false;
      unsubProfile();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onBeforeUnload);
      setPresence(false);
    };
  }, [authReady, user, needsEmailVerification, recordSavedAccount]);

  const clearRecaptcha = useCallback(() => {
    try {
      recaptchaVerifierRef.current?.clear();
    } catch {
      // ignore cleanup errors
    }
    recaptchaVerifierRef.current = null;
  }, []);

  const cancelPhoneOtp = useCallback(() => {
    confirmationResultRef.current = null;
    clearRecaptcha();
    setAuthError(null);
  }, [clearRecaptcha]);

  const sendPhoneOtp = useCallback(
    async (e164Phone: string, recaptchaContainerId: string): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      const cleanPhone = e164Phone.replace(/[^\d+]/g, '');
      if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
        const msg = 'Enter a valid phone number including your country code (e.g. +233241234567).';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      try {
        // Reset previous reCAPTCHA instance cleanly so resending never errors
        clearRecaptcha();
        const container = document.getElementById(recaptchaContainerId);
        if (!container) {
          const msg = 'Verification widget could not be initialized. Reload the page and try again.';
          setAuthError(msg);
          return { ok: false, error: msg };
        }
        container.innerHTML = '';

        const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
          size: 'invisible',
        });
        recaptchaVerifierRef.current = verifier;
        await verifier.render();

        const confirmation = await signInWithPhoneNumber(auth, cleanPhone, verifier);
        confirmationResultRef.current = confirmation;
        return { ok: true };
      } catch (err: unknown) {
        clearRecaptcha();
        const msg = formatGoogleAuthError(err) || 'Could not send SMS verification code right now.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [clearRecaptcha]
  );

  const verifyPhoneOtp = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      const digits = code.replace(/\D/g, '');
      if (digits.length !== 6) {
        const msg = 'Enter the 6-digit verification code from your SMS message.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      const confirmation = confirmationResultRef.current;
      if (!confirmation) {
        const msg = 'Your verification session expired. Please request a new SMS code.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      try {
        const cred = await confirmation.confirm(digits);
        confirmationResultRef.current = null;
        clearRecaptcha();
        if (cred.user.phoneNumber) {
          savePendingRegistrationPhone(cred.user.phoneNumber);
        }
        setNeedsEmailVerification(false);
        return { ok: true };
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err) || 'Invalid verification code. Please try again.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [clearRecaptcha, savePendingRegistrationPhone]
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      const cleanEmail = email.trim();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        const msg = 'Please enter a valid email address.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      if (password.length < 6) {
        const msg = 'Password must be at least 6 characters long.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      try {
        try {
          sessionStorage.setItem(NEEDS_PROFILE_SETUP_KEY, '1');
        } catch {
          // ignore
        }
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await sendEmailVerification(cred.user);
        setNeedsEmailVerification(true);
        return { ok: true };
      } catch (err: unknown) {
        try {
          sessionStorage.removeItem(NEEDS_PROFILE_SETUP_KEY);
        } catch {
          // ignore
        }
        const msg = formatGoogleAuthError(err) || 'Could not create your account right now.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        const msg = 'Enter both your email address and password.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (!isAccountVerified(cred.user)) {
          setNeedsEmailVerification(true);
        } else {
          setNeedsEmailVerification(false);
        }
        return { ok: true };
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err) || 'Incorrect email or password.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const resendEmailVerification = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    const activeUser = auth.currentUser;
    if (!activeUser) {
      return { ok: false, error: 'Sign in with your email first to resend the verification email.' };
    }
    try {
      await sendEmailVerification(activeUser);
      return { ok: true };
    } catch (err: unknown) {
      const msg = formatGoogleAuthError(err) || 'Could not resend the verification email yet. Wait a moment and try again.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const checkEmailVerified = useCallback(async (): Promise<boolean> => {
    const activeUser = auth.currentUser;
    if (!activeUser) return false;
    try {
      await reload(activeUser);
      if (isAccountVerified(activeUser)) {
        await activeUser.getIdToken(true);
        setNeedsEmailVerification(false);
        setUser(auth.currentUser);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = 'Enter a valid email address first to receive a reset link.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return { ok: true };
    } catch (err: unknown) {
      const msg = formatGoogleAuthError(err) || 'Could not send password reset email.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  // Standard Google Sign-In WITHOUT blocking sensitive scopes so verification completes cleanly
  const signInWithGoogle = useCallback(
    async (loginHintEmail?: string, opts?: { isRegistration?: boolean }) => {
      if (signInInFlightRef.current) return;
      signInInFlightRef.current = true;
      setAuthError(null);
      try {
        if (opts?.isRegistration) {
          sessionStorage.setItem(NEEDS_PROFILE_SETUP_KEY, '1');
        } else {
          sessionStorage.removeItem(NEEDS_PROFILE_SETUP_KEY);
          setNeedsProfileSetup(false);
        }
      } catch {
        // ignore
      }
      try {
        const provider = new GoogleAuthProvider();
        const params: Record<string, string> = { prompt: 'select_account' };
        if (loginHintEmail) params.login_hint = loginHintEmail;
        provider.setCustomParameters(params);
        await signInWithPopup(auth, provider);
      } catch (err: unknown) {
        if (opts?.isRegistration) {
          try {
            sessionStorage.removeItem(NEEDS_PROFILE_SETUP_KEY);
          } catch {
            // ignore
          }
          setNeedsProfileSetup(false);
        }
        const msg = formatGoogleAuthError(err);
        if (msg) setAuthError(msg);
      } finally {
        signInInFlightRef.current = false;
      }
    },
    []
  );

  // Incremental Google Contacts permission requested only when syncing Gmail contacts
  const connectGoogleContacts = useCallback(async (): Promise<{
    token: string | null;
    error?: string | null;
    cancelled?: boolean;
  }> => {
    const activeUser = auth.currentUser;
    if (inMemoryGoogleToken && inMemoryGoogleTokenUid === activeUser?.uid) {
      return { token: inMemoryGoogleToken };
    }
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      for (const scope of GOOGLE_CONTACTS_SCOPES) {
        provider.addScope(scope);
      }
      const params: Record<string, string> = {
        prompt: 'consent',
        include_granted_scopes: 'true',
      };
      if (activeUser?.email) params.login_hint = activeUser.email;
      provider.setCustomParameters(params);

      // Use reauthenticateWithPopup when signed in so Google grants Contacts permission
      // to the exact active account without accidentally switching users.
      const result = activeUser
        ? await reauthenticateWithPopup(activeUser, provider)
        : await signInWithPopup(auth, provider);

      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        inMemoryGoogleToken = credential.accessToken;
        inMemoryGoogleTokenUid = result.user.uid;
        setHasGoogleContactsToken(true);
        return { token: credential.accessToken };
      }
      return {
        token: null,
        error: 'Google did not return a Contacts access token. Try again and allow reading Google Contacts.',
      };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { token: null, cancelled: true, error: null };
      }
      const msg = formatGoogleAuthError(err, activeUser?.email);
      if (msg) setAuthError(msg);
      return { token: null, error: msg || 'Unable to connect Google Contacts right now.' };
    }
  }, []);

  // Smooth account switcher: marks outgoing user offline first, preserves session on cancel,
  // clears stale chat hash & Contacts token only when switching succeeds.
  const switchAccount = useCallback(
    async (email?: string) => {
      if (isSwitchingAccount) return;
      setAuthError(null);
      setIsSwitchingAccount(true);
      const previousUid = auth.currentUser?.uid || null;
      try {
        const provider = new GoogleAuthProvider();
        const params: Record<string, string> = { prompt: 'select_account' };
        if (email) params.login_hint = email;
        provider.setCustomParameters(params);

        // Perform popup FIRST so cancelling keeps current user fully online & untouched
        const result = await signInWithPopup(auth, provider);
        if (result.user.uid !== previousUid) {
          clearGoogleContactsToken();
          // Clear previous account's deep link hash so new account never opens old chat ID
          if (window.location.hash.startsWith('#/chat/')) {
            window.location.hash = '';
          }
        }
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err);
        if (msg) setAuthError(msg);
      } finally {
        setIsSwitchingAccount(false);
      }
    },
    [isSwitchingAccount, clearGoogleContactsToken]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    clearGoogleContactsToken();
    const uid = auth.currentUser?.uid;
    if (uid) {
      await updateDoc(doc(db, 'publicUsers', uid), {
        isOnline: false,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    try {
      sessionStorage.removeItem(NEEDS_PROFILE_SETUP_KEY);
      sessionStorage.removeItem(PENDING_REG_PHONE_KEY);
    } catch {
      // ignore
    }
    setNeedsProfileSetup(false);
    setPendingRegistrationPhone('');
    if (window.location.hash.startsWith('#/chat/')) {
      window.location.hash = '';
    }
    await firebaseSignOut(auth);
  }, [clearGoogleContactsToken]);

  const deleteMyAccount = useCallback(async () => {
    const activeUser = auth.currentUser;
    if (!activeUser) return;
    const uid = activeUser.uid;
    try {
      if (profile?.phoneNumber) {
        const pHash = await hashPhone(profile.phoneNumber);
        if (pHash) await deleteDoc(doc(db, 'phoneDirectory', pHash)).catch(() => undefined);
      }
      if (activeUser.email) {
        const eHash = await hashEmail(activeUser.email);
        await deleteDoc(doc(db, 'emailDirectory', eHash)).catch(() => undefined);
      }
      await deleteDoc(doc(db, 'publicUsers', uid)).catch(() => undefined);
      await deleteDoc(doc(db, 'users', uid)).catch(() => undefined);
      removeSavedAccount(uid);
      await clearLocalMediaCache().catch(() => undefined);
    } finally {
      clearGoogleContactsToken();
      if (window.location.hash.startsWith('#/chat/')) {
        window.location.hash = '';
      }
      await firebaseSignOut(auth);
    }
  }, [profile?.phoneNumber, removeSavedAccount, clearGoogleContactsToken]);

  const updateProfileSettings = useCallback(
    async (patch: Partial<UserProfile>) => {
      const activeUser = auth.currentUser;
      if (!activeUser) return;
      const uid = activeUser.uid;
      const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (patch.displayName !== undefined) cleanPatch.displayName = patch.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || 'User';
      if (patch.photoURL !== undefined) cleanPatch.photoURL = patch.photoURL.slice(0, LIMITS.PHOTO_URL_MAX);
      if (patch.about !== undefined) cleanPatch.about = patch.about.slice(0, LIMITS.ABOUT_MAX);
      if (patch.phoneNumber !== undefined) cleanPatch.phoneNumber = patch.phoneNumber.trim().slice(0, LIMITS.PHONE_MAX);
      if (patch.privacyLastSeen !== undefined) cleanPatch.privacyLastSeen = patch.privacyLastSeen;
      if (patch.privacyPhoto !== undefined) cleanPatch.privacyPhoto = patch.privacyPhoto;
      if (patch.privacyReadReceipts !== undefined) cleanPatch.privacyReadReceipts = patch.privacyReadReceipts;
      if (patch.theme !== undefined) {
        cleanPatch.theme = patch.theme;
        applyTheme(patch.theme);
      }
      if (patch.enterToSend !== undefined) cleanPatch.enterToSend = patch.enterToSend;
      if (patch.soundEnabled !== undefined) cleanPatch.soundEnabled = patch.soundEnabled;
      if (patch.blockedUsers !== undefined) cleanPatch.blockedUsers = patch.blockedUsers.slice(0, 50);
      if (patch.archivedChats !== undefined) cleanPatch.archivedChats = patch.archivedChats.slice(0, 50);
      if (patch.pinnedChats !== undefined) cleanPatch.pinnedChats = patch.pinnedChats.slice(0, 20);
      if (patch.mutedChats !== undefined) cleanPatch.mutedChats = patch.mutedChats.slice(0, 50);

      try {
        const oldPhone = profile?.phoneNumber || '';
        await updateDoc(doc(db, 'users', uid), cleanPatch);

        if (cleanPatch.phoneNumber !== undefined) {
          const nextPhone = String(cleanPatch.phoneNumber);
          if (normalizePhone(oldPhone) && normalizePhone(oldPhone) !== normalizePhone(nextPhone)) {
            const oldHash = await hashPhone(oldPhone);
            if (oldHash) await deleteDoc(doc(db, 'phoneDirectory', oldHash)).catch(() => undefined);
          }
          if (normalizePhone(nextPhone)) {
            const newHash = await hashPhone(nextPhone);
            if (newHash) {
              await setDoc(doc(db, 'phoneDirectory', newHash), {
                uid,
                createdAt: serverTimestamp(),
              }).catch(() => undefined);
            }
          }
        }

        const pubPatch: Record<string, unknown> = {};
        if (cleanPatch.displayName !== undefined) {
          pubPatch.displayName = cleanPatch.displayName;
          pubPatch.handle = String(cleanPatch.displayName).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 80);
        }
        if (cleanPatch.photoURL !== undefined) pubPatch.photoURL = cleanPatch.photoURL;
        if (cleanPatch.about !== undefined) pubPatch.about = cleanPatch.about;
        if (cleanPatch.privacyLastSeen !== undefined) pubPatch.showLastSeen = cleanPatch.privacyLastSeen !== 'nobody';
        if (Object.keys(pubPatch).length > 0) {
          pubPatch.updatedAt = serverTimestamp();
          await updateDoc(doc(db, 'publicUsers', uid), pubPatch);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`, true);
      }
    },
    [profile?.phoneNumber]
  );

  const completeOnboarding = useCallback(
    async (data: { displayName: string; photoURL?: string; about?: string; phoneNumber?: string }) => {
      const patch: Partial<UserProfile> = {
        displayName: data.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || 'User',
      };
      if (data.photoURL !== undefined) patch.photoURL = data.photoURL.slice(0, LIMITS.PHOTO_URL_MAX);
      if (data.about !== undefined) patch.about = data.about.trim().slice(0, LIMITS.ABOUT_MAX);
      if (data.phoneNumber !== undefined && data.phoneNumber.trim()) {
        patch.phoneNumber = data.phoneNumber.trim().slice(0, LIMITS.PHONE_MAX);
      }
      await updateProfileSettings(patch);
      try {
        sessionStorage.removeItem(NEEDS_PROFILE_SETUP_KEY);
        sessionStorage.removeItem(PENDING_REG_PHONE_KEY);
      } catch {
        // ignore
      }
      setPendingRegistrationPhone('');
      setNeedsProfileSetup(false);
    },
    [updateProfileSettings]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        authError,
        isSwitchingAccount,
        savedAccounts,
        hasGoogleContactsToken,
        needsEmailVerification,
        needsProfileSetup,
        pendingRegistrationPhone,
        clearAuthError,
        savePendingRegistrationPhone,
        clearPendingRegistrationPhone,
        completeOnboarding,
        sendPhoneOtp,
        verifyPhoneOtp,
        cancelPhoneOtp,
        registerWithEmail,
        signInWithEmail,
        resendEmailVerification,
        checkEmailVerified,
        sendPasswordReset,
        signInWithGoogle,
        connectGoogleContacts,
        clearGoogleContactsToken,
        switchAccount,
        removeSavedAccount,
        signOut,
        deleteMyAccount,
        updateProfileSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
