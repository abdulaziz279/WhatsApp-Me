import { useCallback, useEffect, useState } from 'react';
import { Bell, Camera, CheckCircle2, Mic, ShieldCheck, X } from 'lucide-react';
import {
  queryDevicePermissions,
  requestAllDevicePermissions,
  requestCameraPermission,
  requestMicrophonePermission,
  requestNotificationPermission,
  showTestPanelNotification,
  subscribePermissionChanges,
  type DevicePermissionsState,
  type DevicePermissionStatus,
} from '../lib/devicePermissions';

interface DevicePermissionsPanelProps {
  onStatusChange?: (state: DevicePermissionsState) => void;
  onNotify?: (message: string) => void;
}

const INITIAL_STATE: DevicePermissionsState = {
  microphone: 'prompt',
  camera: 'prompt',
  notifications: 'prompt',
};

function statusLabel(status: DevicePermissionStatus): string {
  switch (status) {
    case 'granted': return 'Allowed';
    case 'denied': return 'Blocked';
    case 'unsupported': return 'Unavailable';
    default: return 'Not allowed yet';
  }
}

function statusClass(status: DevicePermissionStatus): string {
  switch (status) {
    case 'granted': return 'text-[#008069] dark:text-[#00a884]';
    case 'denied': return 'text-rose-600 dark:text-rose-400';
    case 'unsupported': return 'text-[#8696a0]';
    default: return 'text-amber-700 dark:text-amber-300';
  }
}

export function DevicePermissionsPanel({ onStatusChange, onNotify }: DevicePermissionsPanelProps) {
  const [state, setState] = useState<DevicePermissionsState>(INITIAL_STATE);
  const [busyKey, setBusyKey] = useState<'mic' | 'cam' | 'notif' | 'all' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await queryDevicePermissions();
    setState(next);
    onStatusChange?.(next);
  }, [onStatusChange]);

  useEffect(() => {
    void refresh();
    const unsub = subscribePermissionChanges(() => {
      void refresh();
    });
    const onVis = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh]);

  const handleGrantMic = async () => {
    setBusyKey('mic');
    setFeedback(null);
    const res = await requestMicrophonePermission();
    await refresh();
    setBusyKey(null);
    setFeedback(res.message);
    onNotify?.(res.message);
  };

  const handleGrantCam = async () => {
    setBusyKey('cam');
    setFeedback(null);
    const res = await requestCameraPermission();
    await refresh();
    setBusyKey(null);
    setFeedback(res.message);
    onNotify?.(res.message);
  };

  const handleGrantNotif = async () => {
    setBusyKey('notif');
    setFeedback(null);
    const res = await requestNotificationPermission(true);
    await refresh();
    setBusyKey(null);
    setFeedback(res.message);
    onNotify?.(res.message);
  };

  const handleGrantAll = async () => {
    setBusyKey('all');
    setFeedback(null);
    const res = await requestAllDevicePermissions();
    setState(res.state);
    onStatusChange?.(res.state);
    setBusyKey(null);
    const msg =
      res.messages.length === 0
        ? 'Microphone, camera, and notification permissions granted.'
        : res.messages.join(' ');
    setFeedback(msg);
    onNotify?.(msg);
  };

  const handleTestNotif = async () => {
    const ok = await showTestPanelNotification('WhatsApp Me', 'Message alerts will appear here in your notification panel.');
    const msg = ok ? 'Test notification sent.' : 'Allow notification permission first.';
    setFeedback(msg);
    onNotify?.(msg);
  };

  const allGranted =
    state.microphone === 'granted' &&
    state.camera === 'granted' &&
    state.notifications === 'granted';
  const anyDenied =
    state.microphone === 'denied' ||
    state.camera === 'denied' ||
    state.notifications === 'denied';

  const rows: Array<{
    key: 'mic' | 'cam' | 'notif';
    title: string;
    desc: string;
    icon: typeof Mic;
    status: DevicePermissionStatus;
    onAllow: () => void;
    onTest?: () => void;
  }> = [
    {
      key: 'mic',
      title: 'Device microphone',
      desc: 'Used for voice notes, audio calls, and video calls.',
      icon: Mic,
      status: state.microphone,
      onAllow: () => void handleGrantMic(),
    },
    {
      key: 'cam',
      title: 'Device camera',
      desc: 'Used for real-time video calls and taking photos.',
      icon: Camera,
      status: state.camera,
      onAllow: () => void handleGrantCam(),
    },
    {
      key: 'notif',
      title: 'Notification panel',
      desc: 'Shows incoming messages and calls when online, even in the background.',
      icon: Bell,
      status: state.notifications,
      onAllow: () => void handleGrantNotif(),
      onTest: () => void handleTestNotif(),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {rows.map(({ key, title, desc, icon: Icon, status, onAllow, onTest }) => (
          <div
            key={key}
            className="flex items-center gap-3.5 rounded-xl border border-black/8 bg-[#f8f9fa] p-3.5 dark:border-white/10 dark:bg-[#202c33]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold">{title}</span>
              </div>
              <p className="mt-0.5 text-xs leading-snug text-[#54656f] dark:text-[#aebac1]">{desc}</p>
              <div className={`mt-1 text-[11px] font-semibold ${statusClass(status)}`}>
                {statusLabel(status)}
              </div>
            </div>
            <div className="shrink-0">
              {status === 'granted' ? (
                onTest ? (
                  <button
                    type="button"
                    onClick={onTest}
                    className="rounded-lg border border-[#008069] px-3 py-1.5 text-xs font-semibold text-[#008069] hover:bg-[#008069]/8 dark:border-[#00a884] dark:text-[#00a884]"
                  >
                    Test
                  </button>
                ) : (
                  <span className="inline-flex h-8 w-8 items-center justify-center text-[#008069] dark:text-[#00a884]" title="Allowed">
                    <CheckCircle2 className="h-5 w-5" />
                  </span>
                )
              ) : status === 'unsupported' ? null : (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={onAllow}
                  className="min-h-[34px] rounded-lg bg-[#008069] px-3.5 text-xs font-semibold text-white hover:bg-[#006d59] disabled:opacity-50 dark:bg-[#00a884] dark:text-[#111b21]"
                >
                  {busyKey === key ? 'Requesting...' : status === 'denied' ? 'Retry' : 'Allow'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {!allGranted && (
        <button
          type="button"
          disabled={busyKey !== null}
          onClick={() => void handleGrantAll()}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#008069] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#006d59] disabled:opacity-50 dark:bg-[#00a884] dark:text-[#111b21]"
        >
          <ShieldCheck className="h-4 w-4" />
          {busyKey === 'all' ? 'Requesting permissions...' : 'Allow all permissions'}
        </button>
      )}

      {feedback && (
        <p className="rounded-lg bg-[#f0f2f5] px-3 py-2 text-xs leading-relaxed text-[#41525d] dark:bg-[#2a3942] dark:text-[#d1d7db]">
          {feedback}
        </p>
      )}

      {anyDenied && (
        <p className="text-[11px] leading-relaxed text-[#667781] dark:text-[#8696a0]">
          If a permission is marked Blocked, click the lock or site-settings icon in your browser address bar (or your phone&apos;s App Settings), switch it to <strong>Allow</strong>, and return here.
        </p>
      )}
    </div>
  );
}

interface DevicePermissionsModalProps {
  onClose: () => void;
  onStatusChange?: (state: DevicePermissionsState) => void;
  onNotify?: (message: string) => void;
}

export function DevicePermissionsModal({
  onClose,
  onStatusChange,
  onNotify,
}: DevicePermissionsModalProps) {
  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#111b21]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#111b21] dark:text-[#e9edef]">
              Device permissions
            </h2>
            <p className="mt-0.5 text-xs text-[#667781] dark:text-[#8696a0]">
              Grant access for calls, voice notes, and notification panel alerts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permissions dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <DevicePermissionsPanel onStatusChange={onStatusChange} onNotify={onNotify} />
      </div>
    </div>
  );
}
