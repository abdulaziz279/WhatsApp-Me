export type MessageTone = 'chime' | 'bubble' | 'ping' | 'mute';
export type RingtoneStyle = 'classic' | 'gentle' | 'modern';
export type FontSizeOption = 'small' | 'medium' | 'large';
export type MediaQualityOption = 'auto' | 'best' | 'saver';
export type AutoLockOption = 'immediately' | '1m' | '5m' | 'never';

export interface AutoDownloadRules {
  photos: boolean;
  audio: boolean;
  videos: boolean;
  documents: boolean;
}

export interface LocalAppPreferences {
  // Privacy & Security
  aboutPrivacy: 'everyone' | 'contacts' | 'nobody';
  statusPrivacy: 'contacts' | 'selected' | 'except';
  groupsPrivacy: 'everyone' | 'contacts';
  defaultDisappearingSeconds: 0 | 86400 | 604800 | 7776000;
  securityNotifications: boolean;
  twoStepEnabled: boolean;
  twoStepPinHash: string;
  twoStepHint: string;
  appLockEnabled: boolean;
  appLockPinHash: string;
  appLockTimeout: AutoLockOption;

  // Chats
  fontSize: FontSizeOption;
  mediaVisibility: boolean;
  keepArchived: boolean;
  linkPreviews: boolean;
  defaultWallpaper: string;

  // Notifications
  messageTone: MessageTone;
  groupTone: MessageTone;
  ringtone: RingtoneStyle;
  vibrate: boolean;
  reactionNotifications: boolean;
  highPriorityNotifications: boolean;

  // Storage & Data
  mediaQuality: MediaQualityOption;
  lessCallData: boolean;
  autoDownloadWifi: AutoDownloadRules;
  autoDownloadMobile: AutoDownloadRules;
  autoDownloadRoaming: AutoDownloadRules;

  // Accessibility & Language
  highContrast: boolean;
  reduceMotion: boolean;
  language: string;
}

export const PREFS_STORAGE_KEY = 'whatsapp-me-prefs-v1';

export const DEFAULT_PREFS: LocalAppPreferences = {
  aboutPrivacy: 'everyone',
  statusPrivacy: 'contacts',
  groupsPrivacy: 'everyone',
  defaultDisappearingSeconds: 0,
  securityNotifications: true,
  twoStepEnabled: false,
  twoStepPinHash: '',
  twoStepHint: '',
  appLockEnabled: false,
  appLockPinHash: '',
  appLockTimeout: '1m',
  fontSize: 'medium',
  mediaVisibility: true,
  keepArchived: true,
  linkPreviews: true,
  defaultWallpaper: 'doodle',
  messageTone: 'chime',
  groupTone: 'bubble',
  ringtone: 'classic',
  vibrate: true,
  reactionNotifications: true,
  highPriorityNotifications: true,
  mediaQuality: 'auto',
  lessCallData: false,
  autoDownloadWifi: { photos: true, audio: true, videos: true, documents: true },
  autoDownloadMobile: { photos: true, audio: true, videos: false, documents: false },
  autoDownloadRoaming: { photos: false, audio: false, videos: false, documents: false },
  highContrast: false,
  reduceMotion: false,
  language: 'en',
};

export function loadAppPreferences(): LocalAppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<LocalAppPreferences>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      autoDownloadWifi: { ...DEFAULT_PREFS.autoDownloadWifi, ...(parsed.autoDownloadWifi || {}) },
      autoDownloadMobile: { ...DEFAULT_PREFS.autoDownloadMobile, ...(parsed.autoDownloadMobile || {}) },
      autoDownloadRoaming: { ...DEFAULT_PREFS.autoDownloadRoaming, ...(parsed.autoDownloadRoaming || {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveAppPreferences(prefs: LocalAppPreferences): LocalAppPreferences {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
  applyAppPreferencesToDOM(prefs);
  return prefs;
}

export function applyAppPreferencesToDOM(prefs: LocalAppPreferences): void {
  const root = document.documentElement;
  root.dataset.fontSize = prefs.fontSize;
  root.classList.toggle('high-contrast', !!prefs.highContrast);
  root.classList.toggle('reduce-motion', !!prefs.reduceMotion);
  root.lang = prefs.language || 'en';
  root.dir = prefs.language === 'ar' ? 'rtl' : 'ltr';
}

export async function hashPin(pin: string): Promise<string> {
  const normalized = `wm-pin:${pin.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0;
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0;
  }
  return `pin_${Math.abs(h).toString(16)}`;
}

export function playTonePreview(tone: MessageTone): void {
  if (tone === 'mute') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    if (tone === 'chime') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(990, now + 0.12);
    } else if (tone === 'bubble') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.08);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
    }
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  } catch {
    // ignore autoplay restriction
  }
}

export function playRingtonePreview(style: RingtoneStyle): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    if (style === 'classic') {
      o1.frequency.setValueAtTime(440, now);
      o2.frequency.setValueAtTime(480, now);
    } else if (style === 'gentle') {
      o1.frequency.setValueAtTime(523.25, now);
      o2.frequency.setValueAtTime(659.25, now);
    } else {
      o1.frequency.setValueAtTime(587.33, now);
      o2.frequency.setValueAtTime(880, now);
    }
    o1.type = 'sine';
    o2.type = 'sine';
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    o1.connect(g);
    o2.connect(g);
    g.connect(ctx.destination);
    o1.start(now);
    o2.start(now);
    o1.stop(now + 0.72);
    o2.stop(now + 0.72);
  } catch {
    // ignore autoplay restriction
  }
}

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English (device default)' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية (Arabic)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'sw', label: 'Kiswahili' },
];
