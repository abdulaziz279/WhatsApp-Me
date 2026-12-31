import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlarmClock,
  BellOff,
  Check,
  ChevronDown,
  Hand,
  Link2,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  Pause,
  Phone,
  PhoneOff,
  Play,
  RefreshCcw,
  Send,
  Smile,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { formatDuration } from '../lib/mediaUtils';
import {
  createAudioLevelMonitor,
  getAudioOutputDevices,
  getCallQualityStats,
  isScreenShareSupported,
  setAudioOutputDevice,
  type CallQualityStats,
} from '../lib/webrtc';
import type { CallSession } from '../types';

const QUICK_REPLIES = [
  "Can't talk right now. What's up?",
  "I'll call you right back.",
  "I'm in a meeting.",
  'On my way!',
];

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  isMine: boolean;
  offsetClass: string;
}

interface CallOverlayProps {
  call: CallSession;
  currentUid: string;
  mode: 'incoming' | 'outgoing' | 'active';
  pc: RTCPeerConnection | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  durationSec: number;
  connectionState?: RTCPeerConnectionState | null;
  notice?: string | null;
  ringerSilenced?: boolean;
  minimized: boolean;
  onMinimizedChange: (next: boolean) => void;
  onAccept: () => void;
  onDecline: () => void;
  onQuickReplyDecline: (text: string) => void;
  onSilenceRinger: () => void;
  onRemindLater: () => void;
  onEnd: () => void;
  onOpenChat: () => void;
  onCopyCallLink: () => void;
  onToggleMute: () => boolean;
  onToggleCamera: () => boolean;
  onSwitchCamera: () => Promise<{ ok: boolean; facingMode: 'user' | 'environment' } | void>;
  onToggleScreenShare: () => Promise<{ active: boolean; supported: boolean; stream?: MediaStream } | void>;
  onRequestVideoUpgrade: () => void;
  onRespondVideoUpgrade: (accept: boolean) => void;
  onToggleHold: (nextHold: boolean) => void;
  onToggleHandRaise: (nextRaised: boolean) => void;
  onSendReaction: (emoji: string) => void;
}

export function CallOverlay({
  call,
  currentUid,
  mode,
  pc,
  localStream,
  remoteStream,
  durationSec,
  connectionState,
  notice,
  ringerSilenced = false,
  minimized,
  onMinimizedChange,
  onAccept,
  onDecline,
  onQuickReplyDecline,
  onSilenceRinger,
  onRemindLater,
  onEnd,
  onOpenChat,
  onCopyCallLink,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
  onRequestVideoUpgrade,
  onRespondVideoUpgrade,
  onToggleHold,
  onToggleHandRaise,
  onSendReaction,
}: CallOverlayProps) {
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(call.type === 'audio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [screenSharing, setScreenSharing] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showCallStats, setShowCallStats] = useState(false);
  const [showQuickReply, setShowQuickReply] = useState(false);
  const [customReply, setCustomReply] = useState('');
  const [controlsVisible, setControlsVisible] = useState(true);
  const [swappedFeeds, setSwappedFeeds] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>('bottom-right');
  const [miniCorner, setMiniCorner] = useState<PipCorner>('top-right');
  const [linkCopied, setLinkCopied] = useState(false);
  const [localAudioLevel, setLocalAudioLevel] = useState(0);
  const [remoteAudioLevel, setRemoteAudioLevel] = useState(0);
  const [quality, setQuality] = useState<CallQualityStats>({
    bars: 4,
    label: 'Excellent',
    rttMs: null,
    packetLossPct: null,
    bitrateKbps: null,
    videoResolution: null,
    audioCodec: null,
  });
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [incomingPreviewStream, setIncomingPreviewStream] = useState<MediaStream | null>(null);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [acceptDragY, setAcceptDragY] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const miniVideoRef = useRef<HTMLVideoElement | null>(null);
  const incomingPreviewRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastReactionSeqRef = useRef<number>(call.lastReaction?.seq ?? 0);
  const prevBytesRef = useRef<{ bytes: number; ts: number } | null>(null);
  const pipDragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const acceptStartYRef = useRef<number | null>(null);
  const swipedAcceptRef = useRef(false);

  const peerUid = mode === 'incoming' ? call.callerId : call.callerId === currentUid ? call.receiverId : call.callerId;
  const peerName =
    mode === 'incoming'
      ? call.callerName || 'Caller'
      : call.callerId === currentUid
      ? call.receiverName || 'Contact'
      : call.callerName || 'Caller';
  const peerPhoto =
    mode === 'incoming'
      ? call.callerPhoto
      : call.callerId === currentUid
      ? call.receiverPhoto
      : call.callerPhoto;

  const isVideo = call.type === 'video';
  const myOnHold = !!call.onHoldBy?.includes(currentUid);
  const peerOnHold = !!call.onHoldBy?.includes(peerUid);
  const myHandRaised = !!call.handRaisedBy?.includes(currentUid);
  const peerHandRaised = !!call.handRaisedBy?.includes(peerUid);
  const screenShareCapable = useMemo(() => isScreenShareSupported(), []);

  const hasLocalVideo =
    !!localStream && localStream.getVideoTracks().some((t) => t.readyState !== 'ended' && t.enabled);
  const hasRemoteVideo =
    !!remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState !== 'ended');

  // Keep camera state aligned if call upgrades to video mid-call
  useEffect(() => {
    if (call.type === 'video' && localStream && localStream.getVideoTracks().some((t) => t.enabled)) {
      setCamOff(false);
    }
  }, [call.type, localStream]);

  // Enumerate speaker / audio output devices
  useEffect(() => {
    void getAudioOutputDevices().then((list) => {
      setAudioOutputs(list);
      if (list.length > 0 && !selectedOutputId) {
        setSelectedOutputId(list[0].deviceId);
      }
    });
  }, [selectedOutputId]);

  // Subtle front-camera preview on incoming video calls (like real WhatsApp)
  useEffect(() => {
    if (mode !== 'incoming' || !isVideo || !previewEnabled) {
      return;
    }
    let active = true;
    let stream: MediaStream | null = null;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
        .then((s) => {
          if (!active) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = s;
          setIncomingPreviewStream(s);
        })
        .catch(() => {
          // Graceful fallback to blurred avatar background
        });
    }
    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
      setIncomingPreviewStream(null);
    };
  }, [mode, isVideo, previewEnabled]);

  useEffect(() => {
    if (incomingPreviewRef.current && incomingPreviewStream) {
      incomingPreviewRef.current.srcObject = incomingPreviewStream;
      void incomingPreviewRef.current.play().catch(() => undefined);
    }
  }, [incomingPreviewStream]);

  // Bind local / remote / mini video streams respecting feed swap
  useEffect(() => {
    const mainStream = swappedFeeds ? localStream : remoteStream;
    const pipStream = swappedFeeds ? remoteStream : localStream;
    if (remoteVideoRef.current && mainStream) {
      remoteVideoRef.current.srcObject = mainStream;
      void remoteVideoRef.current.play().catch(() => undefined);
    }
    if (localVideoRef.current && pipStream) {
      localVideoRef.current.srcObject = pipStream;
      void localVideoRef.current.play().catch(() => undefined);
    }
    if (miniVideoRef.current && remoteStream) {
      miniVideoRef.current.srcObject = remoteStream;
      void miniVideoRef.current.play().catch(() => undefined);
    }
    if (remoteAudioRef.current && remoteStream) {
      const audioEl = remoteAudioRef.current;
      audioEl.srcObject = remoteStream;
      audioEl.muted = speakerMuted || myOnHold;
      audioEl.volume = 1;
      void audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  }, [localStream, remoteStream, minimized, mode, camOff, facingMode, swappedFeeds, speakerMuted, myOnHold, isVideo]);

  // Real-time audio level monitoring for WhatsApp speaking pulse rings
  useEffect(() => {
    if (mode !== 'active') return;
    const stopLocal = createAudioLevelMonitor(localStream, (lvl) => setLocalAudioLevel(muted || myOnHold ? 0 : lvl));
    const stopRemote = createAudioLevelMonitor(remoteStream, (lvl) =>
      setRemoteAudioLevel(peerOnHold || speakerMuted ? 0 : lvl)
    );
    return () => {
      stopLocal();
      stopRemote();
    };
  }, [localStream, remoteStream, mode, muted, myOnHold, peerOnHold, speakerMuted]);

  // Poll real WebRTC connection quality stats every 2.5s
  useEffect(() => {
    if (mode !== 'active' || !pc) return;
    let active = true;
    const poll = async () => {
      const { stats, nextBytes } = await getCallQualityStats(pc, prevBytesRef.current);
      if (!active) return;
      prevBytesRef.current = nextBytes;
      setQuality(stats);
    };
    void poll();
    const id = window.setInterval(() => void poll(), 2500);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [mode, pc]);

  // Display incoming floating emoji reactions from either participant
  useEffect(() => {
    const r = call.lastReaction;
    if (!r || !r.seq || r.seq <= lastReactionSeqRef.current) return;
    lastReactionSeqRef.current = r.seq;
    const offsets = ['left-[20%]', 'left-[35%]', 'left-[50%]', 'left-[65%]', 'left-[78%]'];
    const id = `rx_${r.seq}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: FloatingReaction = {
      id,
      emoji: r.emoji,
      senderName: r.senderId === currentUid ? 'You' : r.senderName || peerName,
      isMine: r.senderId === currentUid,
      offsetClass: offsets[r.seq % offsets.length],
    };
    setReactions((prev) => [...prev.slice(-8), entry]);
    const t = window.setTimeout(() => {
      setReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
    return () => window.clearTimeout(t);
  }, [call.lastReaction, currentUid, peerName]);

  // Show controls whenever a modal/sheet opens or hold state changes
  useEffect(() => {
    if (showMoreSheet || showAudioMenu || !isVideo || mode !== 'active') {
      setControlsVisible(true);
    }
  }, [showMoreSheet, showAudioMenu, isVideo, mode]);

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

  const handleCopyLinkClick = () => {
    onCopyCallLink();
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const handleSendQuickReply = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setShowQuickReply(false);
    setCustomReply('');
    onQuickReplyDecline(trimmed);
  };

  const snapCornerFromPoint = (clientX: number, clientY: number): PipCorner => {
    const horiz = clientX < window.innerWidth / 2 ? 'left' : 'right';
    const vert = clientY < window.innerHeight / 2 ? 'top' : 'bottom';
    return `${vert}-${horiz}` as PipCorner;
  };

  const cornerClass = (corner: PipCorner, variant: 'pip' | 'mini') => {
    if (variant === 'mini') {
      switch (corner) {
        case 'top-left':
          return 'top-4 left-4';
        case 'top-right':
          return 'top-4 right-4';
        case 'bottom-left':
          return 'bottom-20 left-4';
        default:
          return 'bottom-20 right-4';
      }
    }
    switch (corner) {
      case 'top-left':
        return 'top-20 left-4';
      case 'top-right':
        return 'top-20 right-4';
      case 'bottom-left':
        return 'bottom-32 left-4';
      default:
        return 'bottom-32 right-4';
    }
  };

  const statusText = (() => {
    if (mode === 'incoming') return isVideo ? 'WhatsApp Me video call' : 'WhatsApp Me voice call';
    if (mode === 'outgoing') return call.calleeRinging ? 'Ringing...' : 'Calling...';
    if (myOnHold) return 'Call on hold';
    if (peerOnHold) return `${peerName} put call on hold`;
    if (connectionState === 'connecting' || connectionState === 'new') return 'Connecting...';
    if (connectionState === 'disconnected' || connectionState === 'failed') return 'Reconnecting...';
    return formatDuration(durationSec);
  })();

  const pendingUpgradeFromPeer =
    call.videoUpgradeRequest?.status === 'pending' && call.videoUpgradeRequest.fromId !== currentUid;
  const waitingForUpgradeAck =
    call.videoUpgradeRequest?.status === 'pending' && call.videoUpgradeRequest.fromId === currentUid;

  const remoteSpeaking = remoteAudioLevel > 0.14;
  const localSpeaking = localAudioLevel > 0.14;
  const showMainVideo = isVideo && mode === 'active' && (swappedFeeds ? hasLocalVideo : hasRemoteVideo);
  const showPipVideo =
    mode !== 'incoming' &&
    isVideo &&
    ((swappedFeeds && hasRemoteVideo) || (!swappedFeeds && localStream && !camOff && hasLocalVideo));

  const qualityBarsEl = (
    <span
      className="inline-flex items-end gap-[2px]"
      title={`Call quality: ${quality.label}${quality.rttMs !== null ? ` (${quality.rttMs} ms)` : ''}`}
      aria-label={`Signal quality ${quality.label}`}
    >
      {[1, 2, 3, 4].map((bar) => {
        const active = bar <= quality.bars;
        const heightCls = bar === 1 ? 'h-1.5' : bar === 2 ? 'h-2' : bar === 3 ? 'h-2.5' : 'h-3';
        const colorCls = !active
          ? 'bg-white/25'
          : quality.bars <= 1
          ? 'bg-rose-500'
          : quality.bars === 2
          ? 'bg-amber-400'
          : 'bg-[#00a884]';
        return <span key={bar} className={`w-[3px] rounded-full transition-colors ${heightCls} ${colorCls}`} />;
      })}
    </span>
  );

  // Minimized floating PiP bubble (WhatsApp multitasking while chatting!)
  if (minimized && mode === 'active') {
    return (
      <div
        onPointerDown={(e) => {
          pipDragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          if (!pipDragStartRef.current) return;
          if (Math.hypot(e.clientX - pipDragStartRef.current.x, e.clientY - pipDragStartRef.current.y) > 12) {
            pipDragStartRef.current.moved = true;
          }
        }}
        onPointerUp={(e) => {
          if (pipDragStartRef.current?.moved) {
            setMiniCorner(snapCornerFromPoint(e.clientX, e.clientY));
          }
          pipDragStartRef.current = null;
        }}
        onPointerCancel={() => {
          pipDragStartRef.current = null;
        }}
        className={`fixed z-[95] flex cursor-grab touch-none items-center gap-2.5 overflow-hidden rounded-2xl border border-white/15 bg-[#111b21]/95 text-white shadow-2xl backdrop-blur-md transition-all duration-200 active:cursor-grabbing ${cornerClass(
          miniCorner,
          'mini'
        )} ${isVideo && hasRemoteVideo ? 'w-44 flex-col p-0' : 'px-3.5 py-2.5'}`}
      >
        <audio ref={remoteAudioRef} autoPlay playsInline />
        {isVideo && hasRemoteVideo ? (
          <>
            <div className="relative h-28 w-full bg-black" onClick={() => onMinimizedChange(false)}>
              <video ref={miniVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-2.5 py-1.5">
                <span className="truncate text-[11px] font-semibold">{peerName}</span>
                <span className="font-mono text-[10px] text-[#00a884] tabular-nums">{formatDuration(durationSec)}</span>
              </div>
            </div>
            <div className="flex w-full items-center justify-around bg-[#1f2c33] py-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMuted(onToggleMute());
                }}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className={`flex h-8 w-8 items-center justify-center rounded-full ${muted ? 'bg-white text-[#111b21]' : 'bg-white/15'}`}
              >
                {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMinimizedChange(false);
                }}
                aria-label="Expand call"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEnd();
                }}
                aria-label="End call"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ea0038] hover:bg-rose-700"
              >
                <PhoneOff className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              onClick={() => onMinimizedChange(false)}
              className={`rounded-full p-0.5 transition-all ${remoteSpeaking ? 'ring-2 ring-[#00a884]' : ''}`}
            >
              <Avatar src={peerPhoto} name={peerName} size="xs" />
            </div>
            <div className="min-w-0 flex-1" onClick={() => onMinimizedChange(false)}>
              <div className="truncate text-xs font-semibold">{peerName}</div>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#00a884] tabular-nums">
                <span>{statusText}</span>
                {qualityBarsEl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMuted(onToggleMute())}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className={`flex h-8 w-8 items-center justify-center rounded-full ${muted ? 'bg-white text-[#111b21]' : 'bg-white/10 hover:bg-white/20'}`}
            >
              {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onMinimizedChange(false)}
              aria-label="Expand call"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ea0038] hover:bg-rose-700"
            >
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] flex flex-col overflow-hidden bg-[#0b141a] text-white select-none">
      {/* Dedicated unmuted remote audio element for both voice & video calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Background layer: blurred camera preview on incoming video call OR subtle blurred peer photo */}
      {mode === 'incoming' && isVideo && incomingPreviewStream && previewEnabled ? (
        <video
          ref={incomingPreviewRef}
          autoPlay
          muted
          playsInline
          className="pointer-events-none absolute inset-0 h-full w-full scale-x-[-1] object-cover opacity-55 blur-[2px]"
        />
      ) : peerPhoto && (!showMainVideo || mode !== 'active') ? (
        <img
          src={peerPhoto}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-3xl"
        />
      ) : null}
      <div
        className={`pointer-events-none absolute inset-0 ${
          showMainVideo && mode === 'active'
            ? 'bg-transparent'
            : 'bg-gradient-to-b from-[#0b141a]/80 via-[#0f1c24]/70 to-[#0b141a]/95'
        }`}
      />

      {/* Main Video / Voice Canvas */}
      <div
        className="relative flex flex-1 flex-col items-center justify-center overflow-hidden"
        onClick={() => {
          if (showMainVideo && mode === 'active') {
            setControlsVisible((v) => !v);
          }
          if (showAudioMenu) setShowAudioMenu(false);
        }}
      >
        {/* Fullscreen main video feed (remote by default, local when swapped) */}
        {showMainVideo && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${swappedFeeds && facingMode === 'user' && !screenSharing ? 'scale-x-[-1]' : ''}`}
          />
        )}

        {/* Voice call / camera-off / incoming / outgoing centered identity card */}
        {(!showMainVideo || mode !== 'active') && (
          <div className="relative z-10 flex flex-col items-center px-6 text-center">
            <div className="relative flex items-center justify-center">
              {(mode === 'incoming' || mode === 'outgoing' || remoteSpeaking) && (
                <>
                  <span
                    className={`absolute h-44 w-44 rounded-full bg-[#00a884]/15 ${
                      remoteSpeaking ? 'scale-110 transition-transform duration-150' : 'animate-ping'
                    }`}
                  />
                  <span className="absolute h-36 w-36 rounded-full border border-[#00a884]/40" />
                </>
              )}
              <div
                className={`relative rounded-full p-1 transition-all duration-150 ${
                  remoteSpeaking
                    ? 'ring-4 ring-[#00a884] shadow-[0_0_32px_rgba(0,168,132,0.55)]'
                    : 'ring-2 ring-white/15'
                }`}
              >
                <Avatar src={peerPhoto} name={peerName} size="xl" />
              </div>
              {peerHandRaised && (
                <span className="absolute -right-1 -bottom-1 flex h-9 w-9 items-center justify-center rounded-full bg-amber-400 text-[#111b21] shadow-lg">
                  <Hand className="h-5 w-5" />
                </span>
              )}
            </div>

            <h2 className="mt-7 text-3xl font-semibold tracking-tight">{peerName}</h2>
            <div className="mt-2 flex items-center gap-2 text-sm text-[#aebac1] tabular-nums">
              {mode === 'active' && qualityBarsEl}
              <span className={peerOnHold || myOnHold ? 'font-medium text-amber-300' : ''}>{statusText}</span>
            </div>

            {/* Subtle audio equalizer bars during active voice call */}
            {mode === 'active' && !isVideo && (
              <div className="mt-4 flex h-6 items-end gap-1" aria-hidden="true">
                {[0.4, 0.85, 1, 0.7, 0.45].map((mult, idx) => {
                  const pct = Math.max(18, Math.round(remoteAudioLevel * 100 * mult));
                  return (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-[#00a884]/90 transition-all duration-75"
                      style={{ height: `${Math.min(100, pct)}%` }}
                    />
                  );
                })}
              </div>
            )}

            {notice && (
              <p className="mt-4 max-w-sm rounded-xl border border-amber-400/20 bg-amber-500/20 px-3.5 py-2 text-xs text-amber-100">
                {notice}
              </p>
            )}
          </div>
        )}

        {/* Top WhatsApp Call Header */}
        <div
          className={`absolute top-0 right-0 left-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/70 via-black/35 to-transparent px-4 pt-4 pb-6 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2">
            {mode !== 'incoming' && (
              <button
                type="button"
                onClick={() => onMinimizedChange(true)}
                aria-label="Minimize call"
                title="Minimize call"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 backdrop-blur-xs hover:bg-white/20"
              >
                <Minimize2 className="h-5 w-5" />
              </button>
            )}
            <div className="min-w-0">
              {mode === 'active' && showMainVideo && (
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold">{peerName}</span>
                  {peerHandRaised && <Hand className="h-4 w-4 text-amber-300" />}
                </div>
              )}
              <div className="flex items-center gap-1.5 text-[11px] text-[#aebac1]">
                <Lock className="h-3 w-3 shrink-0" />
                <span>End-to-end encrypted</span>
              </div>
              {mode === 'active' && showMainVideo && (
                <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-white/85 tabular-nums">
                  {qualityBarsEl}
                  <span>{statusText}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {mode === 'incoming' && isVideo && incomingPreviewStream && (
              <button
                type="button"
                onClick={() => setPreviewEnabled((v) => !v)}
                aria-label={previewEnabled ? 'Hide camera preview' : 'Show camera preview'}
                title={previewEnabled ? 'Hide preview' : 'Show preview'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 hover:bg-white/22"
              >
                {previewEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
              </button>
            )}
            {mode !== 'incoming' && (
              <>
                <button
                  type="button"
                  onClick={onOpenChat}
                  aria-label="Open chat"
                  title="Message while calling"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 hover:bg-white/22"
                >
                  <MessageSquare className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyLinkClick}
                  aria-label="Copy call link"
                  title="Copy call link"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 hover:bg-white/22"
                >
                  {linkCopied ? <Check className="h-4 w-4 text-[#00a884]" /> : <Link2 className="h-4 w-4" />}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Status banners: Autoplay blocked, Screen sharing, Hold, Video upgrade */}
        <div
          className="absolute top-20 left-1/2 z-30 flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2 px-4"
          onClick={(e) => e.stopPropagation()}
        >
          {audioBlocked && mode === 'active' && (
            <button
              type="button"
              onClick={handleResumeAudio}
              className="inline-flex items-center gap-2 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#0b141a] shadow-lg hover:bg-[#06cf9c]"
            >
              <Volume2 className="h-4 w-4" />
              Tap to enable call audio
            </button>
          )}

          {screenSharing && (
            <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#00a884]/35 bg-[#005c4b]/90 px-3.5 py-2 text-xs shadow-lg backdrop-blur-md">
              <span className="inline-flex items-center gap-2 font-medium">
                <MonitorUp className="h-4 w-4 text-[#25d366]" />
                You are sharing your screen
              </span>
              <button
                type="button"
                onClick={async () => {
                  const res = await onToggleScreenShare();
                  if (res && typeof res === 'object' && 'active' in res) {
                    setScreenSharing(res.active);
                  } else {
                    setScreenSharing(false);
                  }
                }}
                className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/30"
              >
                Stop
              </button>
            </div>
          )}

          {(myOnHold || peerOnHold) && (
            <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-[#1f2c33]/95 px-3.5 py-2 text-xs text-amber-100 shadow-lg backdrop-blur-md">
              <span className="inline-flex items-center gap-2 font-medium">
                <Pause className="h-4 w-4 text-amber-400" />
                {myOnHold ? 'You put this call on hold' : `${peerName} put this call on hold`}
              </span>
              {myOnHold && (
                <button
                  type="button"
                  onClick={() => onToggleHold(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#00a884] px-2.5 py-1 text-[11px] font-semibold text-[#0b141a]"
                >
                  <Play className="h-3 w-3" />
                  Resume
                </button>
              )}
            </div>
          )}

          {waitingForUpgradeAck && (
            <div className="rounded-full bg-[#1f2c33]/95 px-4 py-1.5 text-xs text-[#d1d7db] shadow-lg backdrop-blur-md">
              Requesting to switch to video...
            </div>
          )}

          {pendingUpgradeFromPeer && (
            <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/15 bg-[#1f2c33]/95 p-3.5 text-left shadow-2xl backdrop-blur-md">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00a884]/20 text-[#00a884]">
                  <Video className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{peerName}</div>
                  <div className="text-[11px] text-[#aebac1]">wants to switch to a video call</div>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onRespondVideoUpgrade(false)}
                  className="flex-1 rounded-full bg-white/12 py-1.5 text-xs font-medium hover:bg-white/20"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => onRespondVideoUpgrade(true)}
                  className="flex-1 rounded-full bg-[#00a884] py-1.5 text-xs font-semibold text-[#0b141a] hover:bg-[#06cf9c]"
                >
                  Switch
                </button>
              </div>
            </div>
          )}

          {myHandRaised && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/90 px-3 py-1 text-[11px] font-semibold text-[#111b21] shadow-md">
              <Hand className="h-3.5 w-3.5" />
              You raised your hand
            </div>
          )}
        </div>

        {/* Floating emoji reactions */}
        {reactions.map((rx) => (
          <div
            key={rx.id}
            className={`pointer-events-none absolute bottom-36 z-30 flex -translate-x-1/2 flex-col items-center animate-bounce ${rx.offsetClass}`}
          >
            <span className="text-4xl drop-shadow-lg">{rx.emoji}</span>
            <span className="mt-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white">
              {rx.senderName}
            </span>
          </div>
        ))}

        {/* Draggable & Tap-to-Swap Picture-in-Picture preview */}
        {showPipVideo && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              pipDragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
            }}
            onPointerMove={(e) => {
              if (!pipDragStartRef.current) return;
              if (Math.hypot(e.clientX - pipDragStartRef.current.x, e.clientY - pipDragStartRef.current.y) > 10) {
                pipDragStartRef.current.moved = true;
              }
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (pipDragStartRef.current?.moved) {
                setPipCorner(snapCornerFromPoint(e.clientX, e.clientY));
              } else {
                setSwappedFeeds((v) => !v);
              }
              pipDragStartRef.current = null;
            }}
            onPointerCancel={() => {
              pipDragStartRef.current = null;
            }}
            title="Drag to move corner · Tap to swap video"
            className={`absolute z-20 h-40 w-28 cursor-grab touch-none overflow-hidden rounded-2xl border bg-black shadow-2xl transition-all duration-200 active:cursor-grabbing sm:h-48 sm:w-36 ${
              localSpeaking && !swappedFeeds ? 'border-[#00a884] ring-2 ring-[#00a884]/70' : 'border-white/25'
            } ${cornerClass(pipCorner, 'pip')}`}
          >
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${
                !swappedFeeds && facingMode === 'user' && !screenSharing ? 'scale-x-[-1]' : ''
              }`}
            />
            {muted && !swappedFeeds && (
              <span className="absolute right-2 bottom-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white">
                <MicOff className="h-3 w-3" />
              </span>
            )}
          </div>
        )}

        {/* Audio Output Device Picker Popover */}
        {showAudioMenu && audioOutputs.length > 0 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-32 left-1/2 z-40 w-64 -translate-x-1/2 overflow-hidden rounded-2xl border border-white/15 bg-[#1f2c33] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#aebac1]">Audio output</span>
              <button
                type="button"
                onClick={() => setShowAudioMenu(false)}
                className="text-[#8696a0] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {audioOutputs.map((dev, idx) => (
              <button
                key={dev.deviceId}
                type="button"
                onClick={() => void handleSelectAudioOutput(dev.deviceId)}
                className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-white/10 ${
                  selectedOutputId === dev.deviceId ? 'font-semibold text-[#00a884]' : 'text-white'
                }`}
              >
                <span className="truncate">{dev.label || `Speaker ${idx + 1}`}</span>
                {selectedOutputId === dev.deviceId && <Check className="h-4 w-4 shrink-0" />}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const next = !speakerMuted;
                setSpeakerMuted(next);
                if (remoteAudioRef.current) remoteAudioRef.current.muted = next;
                setShowAudioMenu(false);
              }}
              className="flex w-full items-center gap-2 border-t border-white/10 px-3.5 py-2.5 text-left text-xs text-rose-300 hover:bg-white/10"
            >
              {speakerMuted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {speakerMuted ? 'Unmute call audio' : 'Mute call audio'}
            </button>
          </div>
        )}

        {/* Quick-reply sheet when declining an incoming call */}
        {showQuickReply && mode === 'incoming' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-0 bottom-0 z-40 rounded-t-3xl border-t border-white/15 bg-[#1f2c33] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Decline with a message</h3>
              <button
                type="button"
                onClick={() => setShowQuickReply(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {QUICK_REPLIES.map((txt) => (
                <button
                  key={txt}
                  type="button"
                  onClick={() => handleSendQuickReply(txt)}
                  className="w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-left text-sm text-white transition-colors hover:bg-white/15"
                >
                  {txt}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendQuickReply(customReply);
              }}
              className="mt-3 flex items-center gap-2"
            >
              <input
                type="text"
                value={customReply}
                onChange={(e) => setCustomReply(e.target.value)}
                placeholder="Write a custom reply..."
                maxLength={200}
                className="flex-1 rounded-full bg-[#2a3942] px-4 py-2.5 text-sm text-white placeholder:text-[#8696a0] focus:outline-none focus:ring-2 focus:ring-[#00a884]"
              />
              <button
                type="submit"
                disabled={!customReply.trim()}
                aria-label="Send reply and decline"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] text-[#0b141a] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}

        {/* More (⋯) WhatsApp Bottom Sheet during active call */}
        {showMoreSheet && mode === 'active' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-0 bottom-0 z-40 rounded-t-3xl border-t border-white/15 bg-[#1f2c33]/98 px-5 pt-3 pb-7 shadow-2xl backdrop-blur-lg"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
            <div className="mb-4 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#aebac1]">Call controls</span>
              <button
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  setShowCallStats(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>

            {/* Emoji reactions strip */}
            <div className="mb-4 flex items-center justify-between rounded-2xl bg-white/8 px-3 py-2">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onSendReaction(emoji);
                    setShowMoreSheet(false);
                  }}
                  aria-label={`React with ${emoji}`}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-2xl transition-transform hover:scale-125 active:scale-95"
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onToggleHandRaise(!myHandRaised);
                  setShowMoreSheet(false);
                }}
                className={`flex flex-col items-center gap-1.5 rounded-2xl py-3 text-xs font-medium ${
                  myHandRaised ? 'bg-amber-400 text-[#111b21]' : 'bg-white/8 hover:bg-white/15'
                }`}
              >
                <Hand className="h-5 w-5" />
                <span>{myHandRaised ? 'Lower hand' : 'Raise hand'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleHold(!myOnHold);
                  setShowMoreSheet(false);
                }}
                className={`flex flex-col items-center gap-1.5 rounded-2xl py-3 text-xs font-medium ${
                  myOnHold ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400/50' : 'bg-white/8 hover:bg-white/15'
                }`}
              >
                {myOnHold ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                <span>{myOnHold ? 'Resume' : 'Hold call'}</span>
              </button>

              <button
                type="button"
                disabled={!screenShareCapable}
                onClick={async () => {
                  const res = await onToggleScreenShare();
                  if (res && typeof res === 'object' && 'active' in res) {
                    setScreenSharing(res.active);
                  }
                  setShowMoreSheet(false);
                }}
                className={`flex flex-col items-center gap-1.5 rounded-2xl py-3 text-xs font-medium disabled:opacity-40 ${
                  screenSharing ? 'bg-[#00a884] text-[#0b141a]' : 'bg-white/8 hover:bg-white/15'
                }`}
              >
                <MonitorUp className="h-5 w-5" />
                <span>{screenSharing ? 'Stop share' : 'Share screen'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoreSheet(false);
                  onOpenChat();
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl bg-white/8 py-3 text-xs font-medium hover:bg-white/15"
              >
                <MessageSquare className="h-5 w-5" />
                <span>Send message</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  handleCopyLinkClick();
                  setShowMoreSheet(false);
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl bg-white/8 py-3 text-xs font-medium hover:bg-white/15"
              >
                <Link2 className="h-5 w-5" />
                <span>Copy link</span>
              </button>

              <button
                type="button"
                onClick={() => setShowCallStats((v) => !v)}
                className={`flex flex-col items-center gap-1.5 rounded-2xl py-3 text-xs font-medium ${
                  showCallStats ? 'bg-[#00a884]/25 text-[#00a884]' : 'bg-white/8 hover:bg-white/15'
                }`}
              >
                <Activity className="h-5 w-5" />
                <span>Call stats</span>
              </button>
            </div>

            {showCallStats && (
              <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-[#111b21] p-3 text-xs">
                <div>
                  <span className="text-[#8696a0]">Quality: </span>
                  <span className="font-semibold text-[#00a884]">{quality.label}</span>
                </div>
                <div>
                  <span className="text-[#8696a0]">Latency: </span>
                  <span className="font-mono tabular-nums">{quality.rttMs !== null ? `${quality.rttMs} ms` : '—'}</span>
                </div>
                <div>
                  <span className="text-[#8696a0]">Packet loss: </span>
                  <span className="font-mono tabular-nums">
                    {quality.packetLossPct !== null ? `${quality.packetLossPct}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[#8696a0]">Bitrate: </span>
                  <span className="font-mono tabular-nums">
                    {quality.bitrateKbps !== null ? `${quality.bitrateKbps} kbps` : '—'}
                  </span>
                </div>
                {quality.videoResolution && (
                  <div>
                    <span className="text-[#8696a0]">Video: </span>
                    <span className="font-mono tabular-nums">{quality.videoResolution}</span>
                  </div>
                )}
                {quality.audioCodec && (
                  <div>
                    <span className="text-[#8696a0]">Codec: </span>
                    <span className="font-mono uppercase">{quality.audioCodec}</span>
                  </div>
                )}
              </div>
            )}

            {!screenShareCapable && (
              <p className="mt-3 text-center text-[11px] text-[#8696a0]">
                Screen sharing is not supported in this mobile browser.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div
        className={`pb-safe relative z-20 flex flex-col items-center px-4 pt-3 pb-7 transition-opacity duration-200 ${
          controlsVisible || mode !== 'active' ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {mode === 'incoming' ? (
          <div className="flex w-full max-w-sm flex-col items-center gap-6">
            {/* Secondary WhatsApp incoming actions: Silence, Remind me, Message */}
            <div className="grid w-full grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onSilenceRinger}
                className="flex flex-col items-center gap-1.5 rounded-2xl py-2 text-[11px] text-[#d1d7db] hover:bg-white/10"
              >
                <span className={`flex h-11 w-11 items-center justify-center rounded-full ${ringerSilenced ? 'bg-amber-400/25 text-amber-300' : 'bg-white/12'}`}>
                  <BellOff className="h-5 w-5" />
                </span>
                <span>{ringerSilenced ? 'Silenced' : 'Silence'}</span>
              </button>
              <button
                type="button"
                onClick={onRemindLater}
                className="flex flex-col items-center gap-1.5 rounded-2xl py-2 text-[11px] text-[#d1d7db] hover:bg-white/10"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/12">
                  <AlarmClock className="h-5 w-5" />
                </span>
                <span>Remind me</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQuickReply(true)}
                className="flex flex-col items-center gap-1.5 rounded-2xl py-2 text-[11px] text-[#d1d7db] hover:bg-white/10"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/12">
                  <MessageSquare className="h-5 w-5" />
                </span>
                <span>Message</span>
              </button>
            </div>

            {/* Primary Decline & Accept (with WhatsApp swipe-up to answer on touch) */}
            <div className="flex w-full items-end justify-around px-4">
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onDecline}
                  aria-label="Decline call"
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ea0038] text-white shadow-xl transition-transform hover:bg-rose-700 active:scale-95"
                >
                  <PhoneOff className="h-7 w-7" />
                </button>
                <span className="text-xs text-[#aebac1]">Decline</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#aebac1]">
                  {acceptDragY < -20 ? 'Release to answer' : 'Tap or swipe up'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (swipedAcceptRef.current) {
                      swipedAcceptRef.current = false;
                      return;
                    }
                    onAccept();
                  }}
                  onPointerDown={(e) => {
                    swipedAcceptRef.current = false;
                    acceptStartYRef.current = e.clientY;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerMove={(e) => {
                    if (acceptStartYRef.current === null) return;
                    const dy = Math.min(0, Math.max(-72, e.clientY - acceptStartYRef.current));
                    setAcceptDragY(dy);
                  }}
                  onPointerUp={() => {
                    const shouldAccept = acceptDragY < -40;
                    acceptStartYRef.current = null;
                    setAcceptDragY(0);
                    if (shouldAccept) {
                      swipedAcceptRef.current = true;
                      onAccept();
                    }
                  }}
                  onPointerCancel={() => {
                    acceptStartYRef.current = null;
                    setAcceptDragY(0);
                  }}
                  style={{ transform: `translateY(${acceptDragY}px)` }}
                  aria-label="Accept call"
                  className="flex h-16 w-16 touch-none items-center justify-center rounded-full bg-[#00a884] text-white shadow-xl ring-4 ring-[#00a884]/30 transition-colors hover:bg-[#06cf9c] active:scale-95"
                >
                  {isVideo ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
                </button>
                <span className="text-xs text-[#aebac1]">Accept</span>
              </div>
            </div>
          </div>
        ) : (
          /* Rounded WhatsApp Floating Control Pill */
          <div className="flex w-full max-w-md flex-col items-center gap-2.5 rounded-[28px] border border-white/10 bg-[#1f2c33]/92 px-3 py-3 shadow-2xl backdrop-blur-md">
            <button
              type="button"
              onClick={() => mode === 'active' && setShowMoreSheet((v) => !v)}
              aria-label="More call options"
              className="h-1 w-10 rounded-full bg-white/25 hover:bg-white/45"
            />
            <div className="flex w-full items-center justify-around gap-1.5">
              {mode === 'active' && (
                <button
                  type="button"
                  onClick={() => setShowMoreSheet((v) => !v)}
                  aria-label="More options"
                  title="Reactions, Hold, Screen share, Stats"
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    showMoreSheet ? 'bg-white text-[#111b21]' : 'bg-white/12 text-white hover:bg-white/22'
                  }`}
                >
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isVideo) {
                    setCamOff(onToggleCamera());
                  } else if (mode === 'active') {
                    onRequestVideoUpgrade();
                  }
                }}
                aria-label={isVideo ? (camOff ? 'Turn camera on' : 'Turn camera off') : 'Switch to video call'}
                title={isVideo ? (camOff ? 'Turn camera on' : 'Turn camera off') : 'Switch to video call'}
                className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                  isVideo && camOff
                    ? 'bg-white text-[#111b21]'
                    : !isVideo && mode === 'active'
                    ? 'bg-white/12 text-white hover:bg-[#00a884]/40'
                    : 'bg-white/12 text-white hover:bg-white/22'
                }`}
              >
                {isVideo && camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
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
                aria-label={speakerMuted ? 'Turn speaker on' : 'Speaker options'}
                title={audioOutputs.length > 1 ? 'Choose audio output' : speakerMuted ? 'Turn speaker on' : 'Mute speaker'}
                className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                  speakerMuted ? 'bg-white text-[#111b21]' : 'bg-white/12 text-white hover:bg-white/22'
                }`}
              >
                {speakerMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => setMuted(onToggleMute())}
                aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                title={muted ? 'Unmute mic' : 'Mute mic'}
                className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                  muted ? 'bg-white text-[#111b21]' : 'bg-white/12 text-white hover:bg-white/22'
                }`}
              >
                {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              {isVideo && !camOff && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await onSwitchCamera();
                    if (res && typeof res === 'object' && 'facingMode' in res) {
                      setFacingMode(res.facingMode);
                    }
                  }}
                  aria-label="Flip camera"
                  title="Flip camera"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22"
                >
                  <RefreshCcw className="h-5 w-5" />
                </button>
              )}

              {mode === 'active' && !isVideo && (
                <button
                  type="button"
                  onClick={() => onSendReaction('👍')}
                  aria-label="Send quick reaction"
                  title="Send thumbs up"
                  className="hidden h-12 w-12 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22 sm:flex"
                >
                  <Smile className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={onEnd}
                aria-label="End call"
                title="End call"
                className="flex h-12 w-14 items-center justify-center rounded-full bg-[#ea0038] text-white shadow-lg transition-transform hover:bg-rose-700 active:scale-95"
              >
                <PhoneOff className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
