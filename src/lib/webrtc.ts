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

export interface ActiveCallController {
  callId: string;
  pc: RTCPeerConnection;
  localStream: MediaStream | null;
  remoteStream: MediaStream;
  cleanup: () => void;
  toggleMute: () => boolean;
  toggleCamera: () => boolean;
  switchCamera: () => Promise<{ ok: boolean; facingMode: 'user' | 'environment' }>;
  toggleScreenShare: () => Promise<boolean>;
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

function attachMediaControls(
  pc: RTCPeerConnection,
  localStream: MediaStream | null,
  remoteStream: MediaStream
) {
  let screenTrack: MediaStreamTrack | null = null;
  let facingMode: 'user' | 'environment' = 'user';

  const toggleMute = () => {
    if (!localStream) return true;
    const audioTracks = localStream.getAudioTracks();
    const nextEnabled = audioTracks.length > 0 ? !audioTracks[0].enabled : false;
    audioTracks.forEach((t) => { t.enabled = nextEnabled; });
    return !nextEnabled; // returns isMuted
  };

  const toggleCamera = () => {
    if (!localStream) return true;
    const videoTracks = localStream.getVideoTracks();
    const nextEnabled = videoTracks.length > 0 ? !videoTracks[0].enabled : false;
    videoTracks.forEach((t) => { t.enabled = nextEnabled; });
    return !nextEnabled; // returns isCamOff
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
      if (sender) await sender.replaceTrack(newTrack);
      if (oldTrack) {
        oldTrack.stop();
        localStream.removeTrack(oldTrack);
      }
      localStream.addTrack(newTrack);
      facingMode = nextMode;
      return { ok: true, facingMode };
    } catch {
      return { ok: false, facingMode };
    }
  };

  const toggleScreenShare = async (): Promise<boolean> => {
    const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (screenTrack) {
      screenTrack.stop();
      screenTrack = null;
      const camTrack = localStream?.getVideoTracks()[0] || null;
      if (sender && camTrack) await sender.replaceTrack(camTrack);
      return false;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = display.getVideoTracks()[0];
      if (!track) return false;
      screenTrack = track;
      if (sender) {
        await sender.replaceTrack(track);
      } else {
        pc.addTrack(track, display);
      }
      track.onended = () => {
        screenTrack = null;
        const camTrack = localStream?.getVideoTracks()[0] || null;
        if (sender && camTrack) void sender.replaceTrack(camTrack);
      };
      return true;
    } catch {
      return false;
    }
  };

  return { toggleMute, toggleCamera, switchCamera, toggleScreenShare, remoteStream };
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
    // Emit a fresh MediaStream snapshot so React always re-renders when video/audio tracks arrive incrementally
    onRemoteStream(new MediaStream(remoteStream.getTracks()));
  };
}

export async function startOutgoingCall(params: {
  caller: { uid: string; displayName: string; photoURL?: string };
  receiver: PublicUser;
  chatId: string;
  type: 'audio' | 'video';
  localStream: MediaStream | null;
  onRemoteStream: (stream: MediaStream) => void;
  onCallUpdate: (call: CallSession) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
}): Promise<ActiveCallController> {
  const { caller, receiver, chatId, type, localStream, onRemoteStream, onCallUpdate, onConnectionState } = params;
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

  unsubs.push(
    onSnapshot(
      callDocRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as CallSession;
        onCallUpdate(data);
        if (!pc.currentRemoteDescription && data.answer?.sdp) {
          const answerDesc = new RTCSessionDescription({
            type: data.answer.type as RTCSdpType,
            sdp: data.answer.sdp,
          });
          void pc
            .setRemoteDescription(answerDesc)
            .then(() => flushCandidates())
            .catch(() => undefined);
        }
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

  const controls = attachMediaControls(pc, localStream, remoteStream);
  const cleanup = () => {
    unsubs.forEach((u) => u());
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.close();
    localStream?.getTracks().forEach((t) => t.stop());
  };

  return { callId, pc, localStream, ...controls, cleanup };
}

export async function acceptIncomingCall(params: {
  call: CallSession;
  localStream: MediaStream | null;
  onRemoteStream: (stream: MediaStream) => void;
  onCallUpdate: (call: CallSession) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
}): Promise<ActiveCallController> {
  const { call, localStream, onRemoteStream, onCallUpdate, onConnectionState } = params;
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
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${callId}`, true);
  }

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
        if (snap.exists()) onCallUpdate(snap.data() as CallSession);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `calls/${callId}`)
    )
  );

  const controls = attachMediaControls(pc, localStream, remoteStream);
  const cleanup = () => {
    unsubs.forEach((u) => u());
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.close();
    localStream?.getTracks().forEach((t) => t.stop());
  };

  return { callId, pc, localStream, ...controls, cleanup };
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
