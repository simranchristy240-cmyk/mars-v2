import { useCallback, useEffect, useRef, useState } from 'react';

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const VOICE_NOTE_MAX_SECONDS = 120;

export const isVoiceRecordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia;

/** Records one short voice note with the browser's MediaRecorder; stops itself at the time limit. */
export const useVoiceRecorder = (maxSeconds: number = VOICE_NOTE_MAX_SECONDS) => {
  const [status, setStatus] = useState<'idle' | 'recording' | 'ready'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const discardedRef = useRef(false);

  const release = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!isVoiceRecordingSupported()) {
      setError('Voice notes are not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      discardedRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        release();
        if (discardedRef.current) return;
        const recorded = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
        if (recorded.size === 0) {
          setStatus('idle');
          setError('Nothing was recorded. Please try again.');
          return;
        }
        setSeconds(Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)));
        setBlob(recorded);
        setStatus('ready');
      };

      streamRef.current = stream;
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setSeconds(0);
      setBlob(null);
      setStatus('recording');
      recorder.start();

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setSeconds(elapsed);
        if (elapsed >= maxSeconds) stop();
      }, 250);
    } catch {
      release();
      setStatus('idle');
      setError('Microphone access was blocked. Allow it in your browser to record a voice note.');
    }
  }, [maxSeconds, release, stop]);

  const discard = useCallback(() => {
    discardedRef.current = true;
    stop();
    release();
    setBlob(null);
    setSeconds(0);
    setStatus('idle');
  }, [release, stop]);

  // Release the microphone if the component goes away mid-recording.
  useEffect(
    () => () => {
      discardedRef.current = true;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      release();
    },
    [release]
  );

  return { status, seconds, blob, error, start, stop, discard };
};
