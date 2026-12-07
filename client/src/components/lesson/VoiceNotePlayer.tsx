import React, { useEffect, useState } from 'react';
import { Mic, Play, Loader2 } from 'lucide-react';
import api from '../../services/api';

export const formatDuration = (seconds: number = 0) => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

interface VoiceNotePlayerProps {
  doubtId: string;
  messageId: string;
  durationSec?: number;
}

/**
 * Plays a stored voice note. The audio route needs the auth headers, so the file is fetched
 * through the API client and played from an object URL; it loads only when asked for.
 */
export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({ doubtId, messageId, durationSec }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const load = async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await api.get(`/doubts/${doubtId}/messages/${messageId}/audio`, { responseType: 'blob' });
      setUrl(URL.createObjectURL(res.data));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  if (url) return <audio className="voice-note-audio" src={url} controls autoPlay />;

  return (
    <button type="button" className="voice-note-btn" onClick={load} disabled={loading}>
      {loading ? <Loader2 size={15} className="voice-note-spin" /> : <Play size={15} />}
      <Mic size={13} />
      <span>{error ? 'Could not load. Tap to retry' : `Voice note${durationSec ? ` · ${formatDuration(durationSec)}` : ''}`}</span>
    </button>
  );
};
