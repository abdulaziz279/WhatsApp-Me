import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Send, Trash2 } from 'lucide-react';
import { formatDuration } from '../lib/mediaUtils';

interface VoiceRecorderProps {
  onSend: (blob: Blob, durationSec: number, mime: string) => void;
  onCancel: () => void;
  onRecordingState?: (active: boolean) => void;
}

export function VoiceRecorder({ onSend, onCancel, onRecordingState }: VoiceRecorderProps) {
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const shouldSendRef = useRef(false);
  const elapsedRef = useRef(0);
  const mimeRef = useRef('audio/webm');

  useEffect(() => {
    elapsedRef.current = elapsed;
  }, [elapsed]);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone is not supported in this browser.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : 'audio/webm';
        mimeRef.current = mime;
        const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          onRecordingState?.(false);
          if (shouldSendRef.current && chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: mimeRef.current.split(';')[0] });
            onSend(blob, Math.max(1, elapsedRef.current), mimeRef.current.split(';')[0]);
          }
        };

        recorder.start(250);
        onRecordingState?.(true);
        timerRef.current = window.setInterval(() => {
          setElapsed((s) => s + 1);
        }, 1000);
      } catch {
        setError('Microphone permission was denied.');
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      } else {
        streamRef.current?.getTracks().forEach((t) => t.stop());
      }
      onRecordingState?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (paused) {
      rec.resume();
      setPaused(false);
      timerRef.current = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    } else {
      rec.pause();
      setPaused(true);
      if (timerRef.current) window.clearInterval(timerRef.current);
    }
  };

  const handleCancel = () => {
    shouldSendRef.current = false;
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    onCancel();
  };

  const handleSend = () => {
    shouldSendRef.current = true;
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">
        <span>{error}</span>
        <button type="button" onClick={onCancel} className="font-medium underline">
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center gap-3 rounded-xl bg-white px-3 py-1.5 dark:bg-[#2a3942]">
      <button
        type="button"
        onClick={handleCancel}
        aria-label="Cancel voice note"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
      >
        <Trash2 className="h-5 w-5" />
      </button>

      <div className="flex flex-1 items-center gap-3 overflow-hidden">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 ${paused ? '' : 'animate-pulse'}`} />
        <span className="min-w-[42px] font-mono text-sm font-medium text-[#111b21] tabular-nums dark:text-[#e9edef]">
          {formatDuration(elapsed)}
        </span>
        <div className="flex flex-1 items-center gap-0.5 h-6 overflow-hidden">
          {Array.from({ length: 24 }).map((_, i) => (
            <span
              key={i}
              style={{ animationDelay: `${(i % 8) * 90}ms` }}
              className={`w-1 flex-1 rounded-full bg-[#008069]/70 dark:bg-[#00a884]/80 ${
                paused ? 'h-1.5' : 'h-4 animate-voice-bar'
              }`}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={togglePause}
        aria-label={paused ? 'Resume recording' : 'Pause recording'}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
      >
        {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
      </button>

      <button
        type="button"
        onClick={handleSend}
        aria-label="Send voice note"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition-colors hover:bg-[#006d59] dark:bg-[#00a884] dark:text-[#111b21]"
      >
        <Send className="h-4 w-4" />
      </button>
    </div>
  );
}
