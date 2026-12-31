import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateId } from './mediaUtils';
import type { CallSession, PublicUser } from '../types';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ],
};

export interface CallQualityStats {
  bars: 1 | 2 | 3 | 4;
  label: 'Excellent' | 'Good' | 'Fair' | 'Poor';
  rttMs: number | null;
  packetLossPct: number | null;
  bitrateKbps: number | null;
  videoResolution: string | null;
  audioCodec: string | null;
}

export interface ActiveCallController {
  callId: string;
  pc: RTCPeerConnection;
  localStream: MediaStream | null;
  remoteStream: MediaStream;
  cleanup: () => void;
  toggleMute: () => boolean;
  toggleCamera: () => boolean;
  setHold: (onHold: boolean) => void;
  switchCamera: () => Promise<{ ok: boolean; facingMode: 'user' | 'environment' }>;
  toggleScreenShare: () => Promise<{ active: boolean; supported: boolean; stream?: MediaStream }>;
  attachLocalVideoTrack: () => Promise<{ ok: boolean; stream: MediaStream | null; error?: string }>;
  upgradeToVideo: (myUid: string) => Promise<{ ok: boolean; stream: MediaStream | null; error?: string }>;
  restartIce: (myUid: string) => Promise<void>;
}

export function isScreenShareSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

export async function getAudioOutputDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audiooutput' && d.deviceId);
  } catch {
    return [];
  }
}

export async function setAudioOutputDevice(
  el: HTMLMediaElement | null,
  deviceId: string
): Promise<boolean> {
  if (!el || !deviceId) return false;
  const sinkEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkEl.setSinkId !== 'function') return false;
  try {
    await sinkEl.setSinkId(deviceId);
    return true;
  } catch {
    return false;
  }
}

export async function getUserMediaSafe(type: 'audio' | 'video'): Promise<{ stream: MediaStream | null; error?: string }> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return { stream: null, error: 'Camera and microphone are unavailable in this browser.' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video:
        type === 'video'
          ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
          : false,
    });
    return { stream };
  } catch (err) {
    // Fallback to audio-only when video call lacks a camera
    if (type === 'video') {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        return { stream: audioOnly, error: 'Camera unavailable — joined with audio only.' };
      } catch {
        return { stream: null, error: 'Microphone and camera permission denied.' };
      }
    }
    return { stream: null, error: err instanceof Error ? err.message : 'Microphone permission denied.' };
  }
}

/**
 * Real-time client-side audio level monitor using Web Audio AnalyserNode.
 * Drives live WhatsApp speaking pulse rings on avatars with zero network overhead.
 */
export function createAudioLevelMonitor(
  stream: MediaStream | null,
  onLevel: (level: number) => void
): () => void {
  if (!stream || stream.getAudioTracks().length === 0) {
    onLevel(0);
    return () => undefined;
  }
  let rafId = 0;
  let stopped = false;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => undefined;
    ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (stopped) return;
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length;
      const normalized = Math.min(1, Math.max(0, (avg - 8) / 70));
      onLevel(normalized);
      rafId = window.requestAnimationFrame(tick);
    };
    tick();
  } catch {
    onLevel(0);
  }

  return () => {
    stopped = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    try {
      source?.disconnect();
    } catch {
      // ignore
    }
    if (ctx) void ctx.close().catch(() => undefined);
    onLevel(0);
  };
}

/**
 * Computes real WebRTC call quality stats (RTT, packet loss, resolution, codec, bitrate)
 * directly from RTCPeerConnection.getStats().
 */
export async function getCallQualityStats(
  pc: RTCPeerConnection | null,
  prevBytes?: { bytes: number; ts: number } | null
): Promise<{ stats: CallQualityStats; nextBytes: { bytes: number; ts: number } | null }> {
  const empty: CallQualityStats = {
    bars: 3,
    label: 'Good',
    rttMs: null,
    packetLossPct: null,
    bitrateKbps: null,
    videoResolution: null,
    audioCodec: null,
  };
  if (!pc || pc.connectionState === 'closed') {
    return { stats: empty, nextBytes: null };
  }
  try {
    const report = await pc.getStats();
    let rttMs: number | null = null;
    let packetsReceived = 0;
    let packetsLost = 0;
    let totalBytesReceived = 0;
    let videoResolution: string | null = null;
    let audioCodecId: string | null = null;
    const codecs = new Map<string, string>();
    const now = Date.now();

    report.forEach((entry) => {
      if (entry.type === 'codec' && entry.mimeType) {
        codecs.set(entry.id, entry.mimeType.replace(/^(audio|video)\//, ''));
      }
      if (entry.type === 'candidate-pair' && entry.state === 'succeeded' && entry.nominated !== false) {
        if (typeof entry.currentRoundTripTime === 'number') {
          rttMs = Math.round(entry.currentRoundTripTime * 1000);
        }
      }
      if (entry.type === 'inbound-rtp') {
        if (typeof entry.bytesReceived === 'number') {
          totalBytesReceived += entry.bytesReceived;
        }
        if (typeof entry.packetsReceived === 'number') packetsReceived += entry.packetsReceived;
        if (typeof entry.packetsLost === 'number') packetsLost += Math.max(0, entry.packetsLost);
        if (entry.kind === 'video' && entry.frameWidth && entry.frameHeight) {
          videoResolution = `${entry.frameWidth}×${entry.frameHeight}`;
        }
        if (entry.kind === 'audio' && entry.codecId) {
          audioCodecId = entry.codecId;
        }
      }
    });

    let packetLossPct: number | null = null;
    if (packetsReceived + packetsLost > 0) {
      packetLossPct = Math.round((packetsLost / (packetsReceived + packetsLost)) * 1000) / 10;
    }

    let bitrateKbps: number | null = null;
    if (prevBytes && totalBytesReceived >= prevBytes.bytes && now > prevBytes.ts) {
      const deltaBits = (totalBytesReceived - prevBytes.bytes) * 8;
      const deltaSec = (now - prevBytes.ts) / 1000;
      if (deltaSec > 0) bitrateKbps = Math.round(deltaBits / deltaSec / 1000);
    }

    let bars: 1 | 2 | 3 | 4 = 4;
    if (rttMs !== null || packetLossPct !== null) {
      const rtt = rttMs ?? 40;
      const loss = packetLossPct ?? 0;
      if (rtt > 400 || loss > 10) bars = 1;
      else if (rtt > 220 || loss > 5) bars = 2;
      else if (rtt > 110 || loss > 2) bars = 3;
      else bars = 4;
    } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
      bars = 1;
    } else if (pc.connectionState === 'connecting') {
      bars = 2;
    }

    const label: CallQualityStats['label'] =
      bars === 4 ? 'Excellent' : bars === 3 ? 'Good' : bars === 2 ? 'Fair' : 'Poor';

    return {
      stats: {
        bars,
        label,
        rttMs,
        packetLossPct,
        bitrateKbps,
        videoResolution,
        audioCodec: audioCodecId ? codecs.get(audioCodecId) || null : null,
      },
      nextBytes: { bytes: totalBytesReceived, ts: now },
    };
  } catch {
    return { stats: empty, nextBytes: prevBytes ?? null };
  }
}

async function sendRenegotiationOffer(
  callId: string,
  pc: RTCPeerConnection,
  myUid: string,
  options?: RTCOfferOptions & { switchToVideo?: boolean }
): Promise<void> {
  if (pc.signalingState === 'closed') return;
  const offer = await pc.createOffer(options);
  await pc.setLocalDescription(offer);
  const payload: Record<string, unknown> = {
    offer: { type: offer.type, sdp: offer.sdp || '' },
    renegotiateBy: myUid,
    updatedAt: serverTimestamp(),
  };
  if (options?.switchToVideo) {
    payload.type = 'video';
  }
  await updateDoc(doc(db, 'calls', callId), payload);
}

function attachMediaControls(params: {
  callId: string;
  pc: RTCPeerConnection;
  localStream: MediaStream | null;
  remoteStream: MediaStream;
  onLocalStreamChanged?: (stream: MediaStream) => void;
}) {
  const { callId, pc, localStream, remoteStream, onLocalStreamChanged } = params;
  let screenTrack: MediaStreamTrack | null = null;
  let facingMode: 'user' | 'environment' = 'user';
  let muted = false;
  let camOff = !localStream || localStream.getVideoTracks().length === 0;
  let onHold = false;

  const emitLocalSnapshot = () => {
    if (localStream && onLocalStreamChanged) {
      onLocalStreamChanged(new MediaStream(localStream.getTracks()));
    }
  };

  const applyTrackStates = () => {
    if (!localStream) return;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !onHold && !muted;
    });
    localStream.getVideoTracks().forEach((t) => {
      t.enabled = !onHold && !camOff;
    });
  };

  const toggleMute = () => {
    muted = !muted;
    applyTrackStates();
    return muted;
  };

  const toggleCamera = () => {
    if (!localStream || localStream.getVideoTracks().length === 0) return true;
    camOff = !camOff;
    applyTrackStates();
    return camOff;
  };

  const setHold = (nextHold: boolean) => {
    onHold = nextHold;
    applyTrackStates();
  };

  const switchCamera = async (): Promise<{ ok: boolean; facingMode: 'user' | 'environment' }> => {
    if (!localStream) return { ok: false, facingMode };
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = next.getVideoTracks()[0];
      if (!newTrack) return { ok: false, facingMode };
      const oldTrack = localStream.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      } else {
        pc.addTrack(newTrack, localStream);
      }
      if (oldTrack) {
        oldTrack.stop();
        localStream.removeTrack(oldTrack);
      }
      localStream.addTrack(newTrack);
      facingMode = nextMode;
      newTrack.enabled = !onHold && !camOff;
      emitLocalSnapshot();
      return { ok: true, facingMode };
    } catch {
      return { ok: false, facingMode };
    }
  };

  const toggleScreenShare = async (): Promise<{ active: boolean; supported: boolean; stream?: MediaStream }> => {
    if (!isScreenShareSupported()) {
      return { active: false, supported: false };
    }
    const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (screenTrack) {
      screenTrack.stop();
      screenTrack = null;
      const camTrack = localStream?.getVideoTracks()[0] || null;
      if (sender) {
        await sender.replaceTrack(camTrack);
      }
      if (localStream) emitLocalSnapshot();
      return { active: false, supported: true, stream: localStream || undefined };
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = display.getVideoTracks()[0];
      if (!track) return { active: false, supported: true };
      screenTrack = track;
      if (sender) {
        await sender.replaceTrack(track);
      } else {
        pc.addTrack(track, display);
      }
      track.onended = () => {
        screenTrack = null;
        const camTrack = localStream?.getVideoTracks()[0] || null;
        if (sender) void sender.replaceTrack(camTrack);
        if (localStream) emitLocalSnapshot();
      };
      return { active: true, supported: true, stream: display };
    } catch {
      return { active: false, supported: true };
    }
  };

  const attachLocalVideoTrack = async (): Promise<{ ok: boolean; stream: MediaStream | null; error?: string }> => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, stream: localStream, error: 'Camera unavailable in this browser.' };
    }
    try {
      let activeStream = localStream;
      let camTrack = activeStream?.getVideoTracks().find((t) => t.readyState === 'live') || null;
      if (!camTrack) {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        camTrack = videoStream.getVideoTracks()[0];
        if (!camTrack) return { ok: false, stream: localStream, error: 'Could not start camera.' };
        if (!activeStream) {
          activeStream = videoStream;
        } else {
          activeStream.addTrack(camTrack);
        }
      }
      if (!activeStream) {
        return { ok: false, stream: localStream, error: 'Could not start camera.' };
      }
      camTrack.enabled = !onHold;
      camOff = false;

      const existingSender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (existingSender) {
        await existingSender.replaceTrack(camTrack);
      } else {
        pc.addTrack(camTrack, activeStream);
      }
      const snapshot = new MediaStream(activeStream.getTracks());
      onLocalStreamChanged?.(snapshot);
      return { ok: true, stream: snapshot };
    } catch (err) {
      return {
        ok: false,
        stream: localStream,
        error: err instanceof Error ? err.message : 'Camera permission denied.',
      };
    }
  };

  const upgradeToVideo = async (
    myUid: string
  ): Promise<{ ok: boolean; stream: MediaStream | null; error?: string }> => {
    const attached = await attachLocalVideoTrack();
    if (!attached.ok) return attached;
    await sendRenegotiationOffer(callId, pc, myUid, {
      offerToReceiveAudio: true,
      offerToReceiveVideo: true,
      switchToVideo: true,
    });
    return attached;
  };

  const restartIce = async (myUid: string) => {
    try {
      await sendRenegotiationOffer(callId, pc, myUid, { iceRestart: true });
    } catch {
      // Ignore transient ICE restart errors
    }
  };

  const stopScreenShare = () => {
    if (screenTrack) {
      screenTrack.stop();
      screenTrack = null;
    }
  };

  return {
    toggleMute,
    toggleCamera,
    setHold,
    switchCamera,
    toggleScreenShare,
    attachLocalVideoTrack,
    upgradeToVideo,
    restartIce,
    stopScreenShare,
    remoteStream,
  };
}

function wireRemoteTracks(
  pc: RTCPeerConnection,
  remoteStream: MediaStream,
  onRemoteStream: (stream: MediaStream) => void
) {
  pc.ontrack = (event) => {
    const existingIds = new Set(remoteStream.getTracks().map((t) => t.id));
    if (event.streams && event.streams[0]) {
      event.streams[0].getTracks().forEach((t) => {
        if (!existingIds.has(t.id)) remoteStream.addTrack(t);
      });
    } else if (event.track && !existingIds.has(event.track.id)) {
      remoteStream.addTrack(event.track);
    }
    // Emit a fresh MediaStream snapshot so React always re-renders when tracks arrive incrementally
    onRemoteStream(new MediaStream(remoteStream.getTracks()));
  };
}

function wireRenegotiationListener(params: {
  callId: string;
  pc: RTCPeerConnection;
  myUid: string;
  initialOfferSdp?: string;
  initialAnswerSdp?: string;
  flushCandidates: () => void;
}) {
  const { callId, pc, myUid, initialOfferSdp, initialAnswerSdp, flushCandidates } = params;
  let lastHandledOfferSdp = initialOfferSdp || '';
  let lastHandledAnswerSdp = initialAnswerSdp || '';
  let negotiating = false;

  return async (data: CallSession) => {
    if (negotiating || pc.signalingState === 'closed') return;

    // Handle fresh renegotiation offer initiated by the OTHER peer (e.g., voice -> video upgrade or ICE restart)
    if (
      data.renegotiateBy &&
      data.renegotiateBy !== myUid &&
      data.offer?.sdp &&
      data.offer.sdp !== lastHandledOfferSdp
    ) {
      negotiating = true;
      lastHandledOfferSdp = data.offer.sdp;
      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: data.offer.type as RTCSdpType, sdp: data.offer.sdp })
        );
        flushCandidates();
        const answerDesc = await pc.createAnswer();
        await pc.setLocalDescription(answerDesc);
        lastHandledAnswerSdp = answerDesc.sdp || '';
        await updateDoc(doc(db, 'calls', callId), {
          answer: { type: answerDesc.type, sdp: answerDesc.sdp || '' },
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore transient renegotiation race
      } finally {
        negotiating = false;
      }
      return;
    }

    // Handle answer to our own initial offer or our renegotiation offer
    if (
      data.answer?.sdp &&
      data.answer.sdp !== lastHandledAnswerSdp &&
      pc.signalingState === 'have-local-offer'
    ) {
      negotiating = true;
      lastHandledAnswerSdp = data.answer.sdp;
      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: data.answer.type as RTCSdpType, sdp: data.answer.sdp })
        );
        flushCandidates();
      } catch {
        // Ignore transient answer mismatch
      } finally {
        negotiating = false;
      }
    }
  };
}

export async function startOutgoingCall(params: {
  caller: { uid: string; displayName: string; photoURL?: string };
  receiver: PublicUser;
  chatId: string;
  type: 'audio' | 'video';
  localStream: MediaStream | null;
  onRemoteStream: (stream: MediaStream) => void;
  onLocalStreamChanged?: (stream: MediaStream) => void;
  onCallUpdate: (call: CallSession) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
}): Promise<ActiveCallController> {
  const {
    caller,
    receiver,
    chatId,
    type,
    localStream,
    onRemoteStream,
    onLocalStreamChanged,
    onCallUpdate,
    onConnectionState,
  } = params;
  const callId = generateId('call');
  const pc = new RTCPeerConnection(ICE_CONFIG);
  const remoteStream = new MediaStream();
  const unsubs: Unsubscribe[] = [];

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  wireRemoteTracks(pc, remoteStream, onRemoteStream);
  const pendingCandidates: RTCIceCandidateInit[] = [];
  const flushCandidates = () => {
    while (pendingCandidates.length > 0) {
      const next = pendingCandidates.shift();
      if (next) void pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => undefined);
    }
  };

  let restartedIceOnce = false;
  const emitConnState = () => {
    const s = pc.connectionState;
    if (s && s !== 'new') {
      onConnectionState?.(s);
    } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      onConnectionState?.('connected');
    } else if (pc.iceConnectionState === 'failed') {
      onConnectionState?.('failed');
    } else if (pc.iceConnectionState === 'disconnected') {
      onConnectionState?.('disconnected');
    } else {
      onConnectionState?.('connecting');
    }
    if ((s === 'failed' || pc.iceConnectionState === 'failed') && !restartedIceOnce) {
      restartedIceOnce = true;
      void sendRenegotiationOffer(callId, pc, caller.uid, { iceRestart: true }).catch(() => undefined);
    }
    if (s === 'connected') restartedIceOnce = false;
  };
  pc.onconnectionstatechange = emitConnState;
  pc.oniceconnectionstatechange = emitConnState;

  const offerCandidatesCol = collection(db, 'calls', callId, 'offerCandidates');
  const answerCandidatesCol = collection(db, 'calls', callId, 'answerCandidates');

  const offerDescription = await pc.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: type === 'video',
  });
  await pc.setLocalDescription(offerDescription);

  const callDocRef = doc(db, 'calls', callId);
  try {
    await setDoc(callDocRef, {
      id: callId,
      chatId,
      callerId: caller.uid,
      callerName: caller.displayName.slice(0, 80),
      callerPhoto: (caller.photoURL || '').slice(0, 2000),
      receiverId: receiver.uid,
      receiverName: receiver.displayName.slice(0, 80),
      receiverPhoto: (receiver.photoURL || '').slice(0, 2000),
      participantIds: [caller.uid, receiver.uid],
      type,
      status: 'ringing',
      calleeRinging: false,
      offer: { type: offerDescription.type, sdp: offerDescription.sdp || '' },
      durationSeconds: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${callId}`, true);
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      const c = event.candidate.toJSON();
      void addDoc(offerCandidatesCol, {
        candidate: (c.candidate || '').slice(0, 2000),
        sdpMid: c.sdpMid ?? null,
        sdpMLineIndex: c.sdpMLineIndex ?? null,
        usernameFragment: c.usernameFragment ?? null,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  const handleSignaling = wireRenegotiationListener({
    callId,
    pc,
    myUid: caller.uid,
    initialOfferSdp: offerDescription.sdp || '',
    flushCandidates,
  });

  unsubs.push(
    onSnapshot(
      callDocRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as CallSession;
        onCallUpdate(data);
        void handleSignaling(data);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `calls/${callId}`)
    )
  );

  unsubs.push(
    onSnapshot(
      answerCandidatesCol,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const d = change.doc.data();
            if (d.candidate) {
              const cand: RTCIceCandidateInit = {
                candidate: d.candidate,
                sdpMid: d.sdpMid ?? undefined,
                sdpMLineIndex: d.sdpMLineIndex ?? undefined,
              };
              if (pc.currentRemoteDescription) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
              } else {
                pendingCandidates.push(cand);
              }
            }
          }
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `calls/${callId}/answerCandidates`)
    )
  );

  const controls = attachMediaControls({
    callId,
    pc,
    localStream,
    remoteStream,
    onLocalStreamChanged,
  });
  const cleanup = () => {
    controls.stopScreenShare();
    unsubs.forEach((u) => u());
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.close();
    localStream?.getTracks().forEach((t) => t.stop());
  };

  return {
    callId,
    pc,
    localStream,
    remoteStream: controls.remoteStream,
    toggleMute: controls.toggleMute,
    toggleCamera: controls.toggleCamera,
    setHold: controls.setHold,
    switchCamera: controls.switchCamera,
    toggleScreenShare: controls.toggleScreenShare,
    attachLocalVideoTrack: controls.attachLocalVideoTrack,
    upgradeToVideo: controls.upgradeToVideo,
    restartIce: controls.restartIce,
    cleanup,
  };
}

export async function acceptIncomingCall(params: {
  call: CallSession;
  myUid: string;
  localStream: MediaStream | null;
  onRemoteStream: (stream: MediaStream) => void;
  onLocalStreamChanged?: (stream: MediaStream) => void;
  onCallUpdate: (call: CallSession) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
}): Promise<ActiveCallController> {
  const { call, myUid, localStream, onRemoteStream, onLocalStreamChanged, onCallUpdate, onConnectionState } = params;
  const callId = call.id;
  const pc = new RTCPeerConnection(ICE_CONFIG);
  const remoteStream = new MediaStream();
  const unsubs: Unsubscribe[] = [];

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  wireRemoteTracks(pc, remoteStream, onRemoteStream);
  const pendingCandidates: RTCIceCandidateInit[] = [];
  const flushCandidates = () => {
    while (pendingCandidates.length > 0) {
      const next = pendingCandidates.shift();
      if (next) void pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => undefined);
    }
  };

  let restartedIceOnce = false;
  const emitConnState = () => {
    const s = pc.connectionState;
    if (s && s !== 'new') {
      onConnectionState?.(s);
    } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      onConnectionState?.('connected');
    } else if (pc.iceConnectionState === 'failed') {
      onConnectionState?.('failed');
    } else if (pc.iceConnectionState === 'disconnected') {
      onConnectionState?.('disconnected');
    } else {
      onConnectionState?.('connecting');
    }
    if ((s === 'failed' || pc.iceConnectionState === 'failed') && !restartedIceOnce) {
      restartedIceOnce = true;
      void sendRenegotiationOffer(callId, pc, myUid, { iceRestart: true }).catch(() => undefined);
    }
    if (s === 'connected') restartedIceOnce = false;
  };
  pc.onconnectionstatechange = emitConnState;
  pc.oniceconnectionstatechange = emitConnState;

  const callDocRef = doc(db, 'calls', callId);
  const offerCandidatesCol = collection(db, 'calls', callId, 'offerCandidates');
  const answerCandidatesCol = collection(db, 'calls', callId, 'answerCandidates');

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      const c = event.candidate.toJSON();
      void addDoc(answerCandidatesCol, {
        candidate: (c.candidate || '').slice(0, 2000),
        sdpMid: c.sdpMid ?? null,
        sdpMLineIndex: c.sdpMLineIndex ?? null,
        usernameFragment: c.usernameFragment ?? null,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  if (call.offer?.sdp) {
    await pc.setRemoteDescription(
      new RTCSessionDescription({ type: call.offer.type as RTCSdpType, sdp: call.offer.sdp })
    );
    flushCandidates();
  }

  const answerDescription = await pc.createAnswer();
  await pc.setLocalDescription(answerDescription);

  try {
    await updateDoc(callDocRef, {
      answer: { type: answerDescription.type, sdp: answerDescription.sdp || '' },
      status: 'accepted',
      calleeRinging: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${callId}`, true);
  }

  const handleSignaling = wireRenegotiationListener({
    callId,
    pc,
    myUid,
    initialOfferSdp: call.offer?.sdp || '',
    initialAnswerSdp: answerDescription.sdp || '',
    flushCandidates,
  });

  unsubs.push(
    onSnapshot(
      offerCandidatesCol,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const d = change.doc.data();
            if (d.candidate) {
              const cand: RTCIceCandidateInit = {
                candidate: d.candidate,
                sdpMid: d.sdpMid ?? undefined,
                sdpMLineIndex: d.sdpMLineIndex ?? undefined,
              };
              if (pc.currentRemoteDescription) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
              } else {
                pendingCandidates.push(cand);
              }
            }
          }
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `calls/${callId}/offerCandidates`)
    )
  );

  unsubs.push(
    onSnapshot(
      callDocRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as CallSession;
        onCallUpdate(data);
        void handleSignaling(data);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `calls/${callId}`)
    )
  );

  const controls = attachMediaControls({
    callId,
    pc,
    localStream,
    remoteStream,
    onLocalStreamChanged,
  });
  const cleanup = () => {
    controls.stopScreenShare();
    unsubs.forEach((u) => u());
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.close();
    localStream?.getTracks().forEach((t) => t.stop());
  };

  return {
    callId,
    pc,
    localStream,
    remoteStream: controls.remoteStream,
    toggleMute: controls.toggleMute,
    toggleCamera: controls.toggleCamera,
    setHold: controls.setHold,
    switchCamera: controls.switchCamera,
    toggleScreenShare: controls.toggleScreenShare,
    attachLocalVideoTrack: controls.attachLocalVideoTrack,
    upgradeToVideo: controls.upgradeToVideo,
    restartIce: controls.restartIce,
    cleanup,
  };
}

export async function markCallRinging(callId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      calleeRinging: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call already ended/answered
  }
}

export async function sendCallReaction(
  callId: string,
  emoji: string,
  senderId: string,
  senderName: string,
  seq: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      lastReaction: {
        emoji: emoji.slice(0, 16),
        senderId: senderId.slice(0, 128),
        senderName: senderName.slice(0, 80),
        seq,
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call ended
  }
}

export async function setCallHandRaised(
  callId: string,
  currentList: string[] | undefined,
  uid: string,
  raised: boolean
): Promise<void> {
  const base = Array.isArray(currentList) ? currentList.filter((id) => id !== uid) : [];
  const next = raised ? [...base, uid].slice(0, 10) : base;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      handRaisedBy: next,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call ended
  }
}

export async function setCallHoldState(
  callId: string,
  currentList: string[] | undefined,
  uid: string,
  onHold: boolean
): Promise<void> {
  const base = Array.isArray(currentList) ? currentList.filter((id) => id !== uid) : [];
  const next = onHold ? [...base, uid].slice(0, 10) : base;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      onHoldBy: next,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call ended
  }
}

export async function requestVideoUpgrade(callId: string, fromId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      videoUpgradeRequest: {
        fromId: fromId.slice(0, 128),
        status: 'pending',
        at: Date.now(),
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call ended
  }
}

export async function respondVideoUpgrade(
  callId: string,
  fromId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      videoUpgradeRequest: {
        fromId: fromId.slice(0, 128),
        status,
        at: Date.now(),
      },
      ...(status === 'accepted' ? { type: 'video' } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call ended
  }
}

export async function updateCallStatus(
  callId: string,
  status: 'declined' | 'ended' | 'missed',
  durationSeconds = 0
): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status,
      durationSeconds: Math.max(0, Math.floor(durationSeconds)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${callId}`);
  }
}
