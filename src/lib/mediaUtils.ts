import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from './firebase';
import { LIMITS } from '../types';

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${rand}`.slice(0, 64);
}

export function getDirectChatId(uidA: string, uidB: string): string {
  const [first, second] = [uidA, uidB].sort();
  return `dm_${first.slice(0, 28)}_${second.slice(0, 28)}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function hashEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 64);
  }
  let h = 0;
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0;
  }
  return `em_${Math.abs(h).toString(16)}`;
}

export function normalizePhone(phone: string): string {
  return (phone || '').replace(/[^\d]/g, '');
}

export async function hashPhone(phone: string): Promise<string> {
  const digits = normalizePhone(phone);
  if (!digits) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(`tel:${digits}`);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 64);
  }
  let h = 0;
  for (let i = 0; i < digits.length; i++) {
    h = (Math.imul(31, h) + digits.charCodeAt(i)) | 0;
  }
  return `ph_${Math.abs(h).toString(16)}`;
}

export function parseVCFOrCSV(text: string): Array<{ name: string; phone?: string; email?: string }> {
  const results: Array<{ name: string; phone?: string; email?: string }> = [];
  if (/BEGIN:VCARD/i.test(text)) {
    const cards = text.split(/BEGIN:VCARD/i).slice(1);
    for (const card of cards) {
      const fnMatch = card.match(/^FN[^:]*:(.*)$/im);
      const telMatch = card.match(/^TEL[^:]*:(.*)$/im);
      const emailMatch = card.match(/^EMAIL[^:]*:(.*)$/im);
      const name = fnMatch?.[1]?.trim() || telMatch?.[1]?.trim() || emailMatch?.[1]?.trim() || '';
      const phone = telMatch?.[1]?.trim();
      const email = emailMatch?.[1]?.trim();
      if (name && (phone || email)) {
        results.push({ name, phone, email });
      }
    }
    return results;
  }

  // Fallback CSV parsing: Name,Phone,Email
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, '').trim());
    if (i === 0 && /name|contact/i.test(cols[0]) && /phone|tel|number|email/i.test(cols.join(' '))) {
      continue;
    }
    const name = cols[0] || '';
    const phone = cols.find((c, idx) => idx > 0 && /[\d]{6,}/.test(c.replace(/\D/g, '')));
    const email = cols.find((c) => c.includes('@'));
    if (name && (phone || email)) {
      results.push({ name, phone, email });
    }
  }
  return results;
}

export function readVideoDurationSec(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const done = (dur: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) ? dur : 0);
    };
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(0);
    video.src = url;
  });
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatMessageTime(date?: Date | null): string {
  if (!date) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatChatListTime(date?: Date | null): string {
  if (!date) return '';
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (diffDays < 7) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDateDivider(date: Date): string {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

export function formatLastSeen(date?: Date | null, isOnline?: boolean): string {
  if (isOnline) return 'online';
  if (!date) return 'offline';
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `last seen today at ${timeStr}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `last seen yesterday at ${timeStr}`;
  return `last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
}

export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

export async function compressImageBlob(file: Blob, maxDim = 1024, quality = 0.72): Promise<Blob> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => resolve(blob || file),
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export async function uploadMediaWithFallback(
  path: string,
  blob: Blob,
  mime: string,
  onProgress?: (pct: number) => void
): Promise<{ fileUrl?: string; fileInlineData?: string; storageUsed: boolean }> {
  // For images, compress if large so inline fallback works nicely too
  let uploadBlob = blob;
  if (mime.startsWith('image/') && !mime.includes('gif') && blob.size > 220 * 1024) {
    uploadBlob = await compressImageBlob(blob, 1100, 0.74);
  }

  // Try Firebase Storage first with a sensible timeout
  if (navigator.onLine) {
    try {
      const storageRef = ref(storage, path);
      const url = await new Promise<string>((resolve, reject) => {
        const task = uploadBytesResumable(storageRef, uploadBlob, { contentType: mime || 'application/octet-stream' });
        const timeout = setTimeout(() => {
          task.cancel();
          reject(new Error('Storage upload timed out'));
        }, 12000);
        task.on(
          'state_changed',
          (snap) => {
            if (snap.totalBytes > 0 && onProgress) {
              onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
            }
          },
          (err) => {
            clearTimeout(timeout);
            reject(err);
          },
          async () => {
            clearTimeout(timeout);
            try {
              const dl = await getDownloadURL(task.snapshot.ref);
              resolve(dl);
            } catch (err) {
              reject(err);
            }
          }
        );
      });
      return { fileUrl: url, storageUsed: true };
    } catch (err) {
      console.warn('Firebase Storage unavailable, using compact inline sync fallback:', err);
    }
  }

  // Compact inline fallback for cross-device sync of images, voice notes, and small docs
  let inlineCandidate = uploadBlob;
  if (mime.startsWith('image/') && inlineCandidate.size > LIMITS.INLINE_MEDIA_MAX_BYTES) {
    inlineCandidate = await compressImageBlob(uploadBlob, 760, 0.56);
    if (inlineCandidate.size > LIMITS.INLINE_MEDIA_MAX_BYTES) {
      inlineCandidate = await compressImageBlob(uploadBlob, 560, 0.48);
    }
  }

  if (inlineCandidate.size <= LIMITS.INLINE_MEDIA_MAX_BYTES) {
    const dataUrl = await blobToDataURL(inlineCandidate);
    if (dataUrl.length <= LIMITS.INLINE_MEDIA_MAX_CHARS) {
      onProgress?.(100);
      return { fileInlineData: dataUrl, storageUsed: false };
    }
  }

  return { storageUsed: false };
}

export function tsToDate(ts: unknown): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate();
  }
  if (typeof ts === 'number') return new Date(ts);
  if (typeof ts === 'string') return new Date(ts);
  return null;
}

// Gentle Web Audio notification chime (no external audio assets needed)
export function playNotificationSound(kind: 'send' | 'receive' = 'receive'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(kind === 'send' ? 587 : 698, ctx.currentTime);
    if (kind === 'receive') {
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    }
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
  } catch {
    // Ignore autoplay blocks
  }
}

export function startRingtone(): () => void {
  let stopped = false;
  let timer: number | undefined;
  const playBurst = () => {
    if (stopped) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const g = ctx.createGain();
      o1.frequency.setValueAtTime(440, now);
      o2.frequency.setValueAtTime(480, now);
      o1.type = 'sine';
      o2.type = 'sine';
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
      o1.connect(g);
      o2.connect(g);
      g.connect(ctx.destination);
      o1.start(now);
      o2.start(now);
      o1.stop(now + 0.68);
      o2.stop(now + 0.68);
      window.setTimeout(() => void ctx.close().catch(() => undefined), 900);
    } catch {
      // Ignore autoplay blocks
    }
    timer = window.setTimeout(playBurst, 2000);
  };
  playBurst();
  return () => {
    stopped = true;
    if (timer) window.clearTimeout(timer);
  };
}

export function startOutgoingRingtone(): () => void {
  let stopped = false;
  let timer: number | undefined;
  const playRingback = () => {
    if (stopped) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(425, now);
      g.gain.setValueAtTime(0.045, now);
      g.gain.setValueAtTime(0.045, now + 0.85);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.05);
      window.setTimeout(() => void ctx.close().catch(() => undefined), 1200);
    } catch {
      // Ignore autoplay blocks
    }
    timer = window.setTimeout(playRingback, 3200);
  };
  playRingback();
  return () => {
    stopped = true;
    if (timer) window.clearTimeout(timer);
  };
}

export function playCallTone(kind: 'connect' | 'hangup'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(ctx.destination);

    if (kind === 'connect') {
      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(523.25, now);
      o1.frequency.setValueAtTime(659.25, now + 0.11);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      o1.connect(g);
      o1.start(now);
      o1.stop(now + 0.36);
    } else {
      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(480, now);
      o1.frequency.setValueAtTime(340, now + 0.14);
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      o1.connect(g);
      o1.start(now);
      o1.stop(now + 0.4);
    }
    window.setTimeout(() => void ctx.close().catch(() => undefined), 600);
  } catch {
    // Ignore autoplay blocks
  }
}

export function getInitials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}
