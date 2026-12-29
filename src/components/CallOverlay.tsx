import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCcw,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { formatDuration } from '../lib/mediaUtils';
import { getAudioOutputDevices, setAudioOutputDevice } from '../lib/webrtc';
import type { CallSession } from '../types';

interface CallOverlayProps {
  call: CallSession;
  mode: 'incoming' | 'outgoing' | 'active';
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  durationSec: number;
  connectionState?: RTCPeerConnectionState | null;
  notice?: string | null;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => boolean;
  onToggleCamera: () => boolean;
  onSwitchCamera: () => Promise<{ ok: boolean; facingMode: 'user' | 'environment' } | void>;
  onToggleScreenShare: () => Promise<boolean>;
}

export function CallOverlay({
  call,
  mode,
  localStream,
  remoteStream,
  durationSec,
  connectionState,
  notice,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
}: CallOverlayProps) {
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(call.type === 'audio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [screenSharing, setScreenSharing] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState<string>('');
  const [showAudioMenu, setShowAudioMenu] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    void getAudioOutputDevices().then((list) => {
      setAudioOutputs(list);
      if (list.length > 0 && !selectedOutputId) {
        setSelectedOutputId(list[0].deviceId);
      }
    });
  }, [selectedOutputId]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      void localVideoRef.current.play().catch(() => undefined);
    }
  }, [localStream, minimized, mode, camOff, facingMode]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
      void remoteVideoRef.current.play().catch(() => undefined);
    }
    if (remoteAudioRef.current && remoteStream) {
      const audioEl = remoteAudioRef.current;
      audioEl.srcObject = remoteStream;
      audioEl.muted = speakerMuted;
      audioEl.volume = 1;
      void audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  }, [remoteStream, minimized, mode, speakerMuted]);

  const handleSelectAudioOutput = async (deviceId: string) => {
    setSelectedOutputId(deviceId);
    setShowAudioMenu(false);
    await setAudioOutputDevice(remoteAudioRef.current, deviceId);
    if (remoteVideoRef.current) {
      await setAudioOutputDevice(remoteVideoRef.current, deviceId);
    }
  };

  const handleResumeAudio = () => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = 1;
      void remoteAudioRef.current
        .play()
        .then(() => {
          setSpeakerMuted(false);
          setAudioBlocked(false);
        })
        .catch(() => undefined);
    }
  };

  const peerName = mode === 'incoming' ? (call.callerName || 'Caller') : (call.receiverName || 'Contact');
  const peerPhoto = mode === 'incoming' ? call.callerPhoto : call.receiverPhoto;
  const isVideo = call.type === 'video';
  const hasRemoteVideo = !!remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState !== 'ended');

  const statusText = (() => {
    if (mode === 'incoming') return `Incoming ${isVideo ? 'video' : 'voice'} call...`;
    if (mode === 'outgoing') return 'Ringing...';
    if (connectionState === 'connecting' || connectionState === 'new') return 'Connecting...';
    if (connectionState === 'disconnected' || connectionState === 'failed') return 'Reconnecting...';
    return formatDuration(durationSec);
  })();

  if (minimized && mode === 'active') {
    return (
      <div className="fixed top-4 right-4 z-[95] flex items-center gap-3 rounded-2xl border border-white/10 bg-[#111b21] px-4 py-2.5 text-white shadow-xl">
        <audio ref={remoteAudioRef} autoPlay playsInline />
        <Avatar src={peerPhoto} name={peerName} size="xs" />
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold">{peerName}</div>
          <div className="font-mono text-[11px] text-[#00a884] tabular-nums">{statusText}</div>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          aria-label="Expand call"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onEnd}
          aria-label="End call"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-700"
        >
          <PhoneOff className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] flex flex-col bg-[#0b141a] text-white">
      {/* Dedicated unmuted remote audio element for both voice & video calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Video canvas or audio avatar */}
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden">
        {isVideo && mode === 'active' && hasRemoteVideo && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />
        )}

        {/* Scrim or Audio Background */}
        {(!isVideo || mode !== 'active' || !hasRemoteVideo) && (
          <div className="flex flex-col items-center px-6 text-center">
            <Avatar src={peerPhoto} name={peerName} size="xl" className="ring-4 ring-[#00a884]/30" />
            <h2 className="mt-6 text-2xl font-semibold">{peerName}</h2>
            <p className="mt-2 text-sm text-[#aebac1] tabular-nums">{statusText}</p>
            {notice && (
              <p className="mt-3 max-w-sm rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs text-amber-200">
                {notice}
              </p>
            )}
          </div>
        )}

        {/* Autoplay blocked fallback */}
        {audioBlocked && mode === 'active' && (
          <button
            type="button"
            onClick={handleResumeAudio}
            className="absolute top-20 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#0b141a] shadow-lg hover:bg-[#06cf9c]"
          >
            <Volume2 className="h-4 w-4" />
            Tap to enable call audio
          </button>
        )}

        {/* Top bar during active call */}
        {mode === 'active' && (
          <div className="absolute top-0 right-0 left-0 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-5 py-4">
            <div>
              <div className="text-sm font-semibold">{peerName}</div>
              <div className="font-mono text-xs text-white/80 tabular-nums">{statusText}</div>
            </div>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              aria-label="Minimize call"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            >
              <Minimize2 className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Local video preview PiP (mirrored when using front camera) */}
        {isVideo && localStream && !camOff && mode !== 'incoming' && (
          <div className="absolute right-4 bottom-28 h-40 w-28 overflow-hidden rounded-xl border border-white/20 bg-black shadow-lg sm:h-48 sm:w-36">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${facingMode === 'user' && !screenSharing ? 'scale-x-[-1]' : ''}`}
            />
          </div>
        )}

        {/* Speaker / audio output picker popover */}
        {showAudioMenu && audioOutputs.length > 1 && (
          <div className="absolute bottom-28 left-1/2 z-30 w-64 -translate-x-1/2 overflow-hidden rounded-xl border border-white/15 bg-[#1f2c33] shadow-2xl">
            <div className="border-b border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#aebac1]">
              Audio output
            </div>
            {audioOutputs.map((dev, idx) => (
              <button
                key={dev.deviceId}
                type="button"
                onClick={() => void handleSelectAudioOutput(dev.deviceId)}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-white/10 ${
                  selectedOutputId === dev.deviceId ? 'text-[#00a884] font-semibold' : 'text-white'
                }`}
              >
                <span className="truncate">{dev.label || `Speaker ${idx + 1}`}</span>
                {selectedOutputId === dev.deviceId && <span>✓</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="pb-safe flex flex-wrap items-center justify-center gap-3 bg-gradient-to-t from-black/80 via-[#0b141a]/90 to-transparent px-4 py-7 sm:gap-4">
        {mode === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={onDecline}
              aria-label="Decline call"
              className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition-transform hover:bg-rose-700 active:scale-95"
            >
              <PhoneOff className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={onAccept}
              aria-label="Accept call"
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#00a884] text-white shadow-lg transition-transform hover:bg-[#008069] active:scale-95"
            >
              {isVideo ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMuted(onToggleMute())}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              title={muted ? 'Unmute mic' : 'Mute mic'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors sm:h-13 sm:w-13 ${muted ? 'bg-white text-[#111b21]' : 'bg-white/15 text-white hover:bg-white/25'}`}
            >
              {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (audioOutputs.length > 1) {
                  setShowAudioMenu((v) => !v);
                } else {
                  setSpeakerMuted((m) => {
                    const next = !m;
                    if (remoteAudioRef.current) remoteAudioRef.current.muted = next;
                    return next;
                  });
                }
              }}
              aria-label={speakerMuted ? 'Unmute speaker' : 'Speaker options'}
              title={audioOutputs.length > 1 ? 'Choose speaker' : speakerMuted ? 'Turn speaker on' : 'Mute speaker'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors sm:h-13 sm:w-13 ${speakerMuted ? 'bg-white text-[#111b21]' : 'bg-white/15 text-white hover:bg-white/25'}`}
            >
              {speakerMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>

            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={() => setCamOff(onToggleCamera())}
                  aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                  title={camOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors sm:h-13 sm:w-13 ${camOff ? 'bg-white text-[#111b21]' : 'bg-white/15 text-white hover:bg-white/25'}`}
                >
                  {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await onSwitchCamera();
                    if (res && typeof res === 'object' && 'facingMode' in res) {
                      setFacingMode(res.facingMode);
                    }
                  }}
                  aria-label="Switch camera"
                  title="Switch camera"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 sm:h-13 sm:w-13"
                >
                  <RefreshCcw className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const active = await onToggleScreenShare();
                    setScreenSharing(active);
                  }}
                  aria-label="Share screen"
                  title="Share screen"
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors sm:h-13 sm:w-13 ${screenSharing ? 'bg-[#00a884] text-white' : 'bg-white/15 text-white hover:bg-white/25'}`}
                >
                  <MonitorUp className="h-5 w-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              title="End call"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition-transform hover:bg-rose-700 active:scale-95"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
