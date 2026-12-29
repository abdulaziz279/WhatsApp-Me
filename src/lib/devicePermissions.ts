export type DevicePermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface DevicePermissionsState {
  microphone: DevicePermissionStatus;
  camera: DevicePermissionStatus;
  notifications: DevicePermissionStatus;
}

export interface PermissionRequestResult {
  status: DevicePermissionStatus;
  message: string;
}

function mapNotificationPermission(): DevicePermissionStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const p = Notification.permission;
  if (p === 'granted') return 'granted';
  if (p === 'denied') return 'denied';
  return 'prompt';
}

async function queryMediaPermission(kind: 'microphone' | 'camera'): Promise<DevicePermissionStatus> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }

  // Try Permissions API first (Chromium, modern Firefox)
  if (navigator.permissions?.query) {
    try {
      const res = await navigator.permissions.query({ name: kind as PermissionName });
      if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
        return res.state;
      }
    } catch {
      // Safari / WebViews often reject 'microphone' or 'camera' in permissions.query
    }
  }

  // Fallback heuristic: browsers only expose non-empty device labels after permission is granted
  if (navigator.mediaDevices.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const targetKind = kind === 'microphone' ? 'audioinput' : 'videoinput';
      const matching = devices.filter((d) => d.kind === targetKind);
      if (matching.length === 0) return 'unsupported';
      if (matching.some((d) => Boolean(d.label && d.label.trim()))) {
        return 'granted';
      }
    } catch {
      // ignore
    }
  }

  return 'prompt';
}

export async function queryDevicePermissions(): Promise<DevicePermissionsState> {
  const [microphone, camera] = await Promise.all([
    queryMediaPermission('microphone'),
    queryMediaPermission('camera'),
  ]);
  const notifications = mapNotificationPermission();
  return { microphone, camera, notifications };
}

function classifyMediaError(err: unknown, label: string): PermissionRequestResult {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      status: 'denied',
      message: `${label} access is blocked. Allow it from your browser or device site settings.`,
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      status: 'unsupported',
      message: `No ${label.toLowerCase()} was found on this device.`,
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      status: 'prompt',
      message: `${label} is currently in use by another app. Close it and try again.`,
    };
  }
  return {
    status: 'denied',
    message: err instanceof Error ? err.message : `Could not access ${label.toLowerCase()}.`,
  };
}

export async function requestMicrophonePermission(): Promise<PermissionRequestResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { status: 'unsupported', message: 'Microphone access is not supported in this browser.' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((t) => t.stop());
    return { status: 'granted', message: 'Microphone access granted.' };
  } catch (err) {
    return classifyMediaError(err, 'Microphone');
  }
}

export async function requestCameraPermission(): Promise<PermissionRequestResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { status: 'unsupported', message: 'Camera access is not supported in this browser.' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    stream.getTracks().forEach((t) => t.stop());
    return { status: 'granted', message: 'Camera access granted.' };
  } catch (err) {
    return classifyMediaError(err, 'Camera');
  }
}

export async function showTestPanelNotification(
  title = 'WhatsApp Me',
  body = 'Notifications are active in your notification panel.'
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  const opts: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body,
    icon: './pwa-192x192.png',
    badge: './pwa-192x192.png',
    tag: 'whatsapp-me-perm-test',
    renotify: true,
    vibrate: [100, 50, 100],
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, opts);
        return true;
      }
    }
  } catch {
    // Fallback to window Notification
  }
  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(sendConfirmation = true): Promise<PermissionRequestResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { status: 'unsupported', message: 'Notifications are not supported in this browser.' };
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      if (sendConfirmation) {
        void showTestPanelNotification('WhatsApp Me', 'Notifications are now enabled.');
      }
      return { status: 'granted', message: 'Notification panel alerts enabled.' };
    }
    if (result === 'denied') {
      return {
        status: 'denied',
        message: 'Notifications are blocked. Allow them in your browser or device site settings.',
      };
    }
    return { status: 'prompt', message: 'Notification permission was dismissed.' };
  } catch {
    return { status: 'denied', message: 'Could not request notification permission.' };
  }
}

export async function requestAllDevicePermissions(): Promise<{
  state: DevicePermissionsState;
  messages: string[];
}> {
  const messages: string[] = [];
  let micRes: PermissionRequestResult;
  let camRes: PermissionRequestResult;

  // Attempt mic + camera together first so browsers show a single combined prompt when supported
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const combined = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      combined.getTracks().forEach((t) => t.stop());
      micRes = { status: 'granted', message: 'Microphone access granted.' };
      camRes = { status: 'granted', message: 'Camera access granted.' };
    } catch {
      // Fallback individually so a missing/blocked camera doesn't stop microphone access (or vice versa)
      micRes = await requestMicrophonePermission();
      camRes = await requestCameraPermission();
    }
  } else {
    micRes = { status: 'unsupported', message: 'Microphone access unavailable.' };
    camRes = { status: 'unsupported', message: 'Camera access unavailable.' };
  }

  const notifRes = await requestNotificationPermission(true);

  if (micRes.status !== 'granted') messages.push(micRes.message);
  if (camRes.status !== 'granted') messages.push(camRes.message);
  if (notifRes.status !== 'granted') messages.push(notifRes.message);

  return {
    state: {
      microphone: micRes.status,
      camera: camRes.status,
      notifications: notifRes.status,
    },
    messages,
  };
}

export function subscribePermissionChanges(onChange: () => void): () => void {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return () => undefined;
  }
  const cleanups: Array<() => void> = [];
  let cancelled = false;

  (['microphone', 'camera', 'notifications'] as const).forEach((name) => {
    void navigator.permissions
      .query({ name: name as PermissionName })
      .then((status) => {
        if (cancelled) return;
        const handler = () => onChange();
        status.addEventListener('change', handler);
        cleanups.push(() => status.removeEventListener('change', handler));
      })
      .catch(() => undefined);
  });

  return () => {
    cancelled = true;
    cleanups.forEach((fn) => fn());
  };
}
