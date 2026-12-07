import React from 'react';
import { Sparkles, GraduationCap, UserRound, Clock } from 'lucide-react';
import { IDoubtMessage } from '@mars/shared';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { formatTime } from './VimeoPlayer';
import '../../styles/components/doubt-panel.css';

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

interface DoubtMessagesProps {
  doubtId: string;
  messages: IDoubtMessage[];
  /** Whose view this is: decides which side is "You" and how the student is labelled. */
  viewer: 'student' | 'teacher';
  studentName?: string;
}

/** The conversation itself, shared by the student panel and the teacher inbox. Text is rendered as plain text. */
export const DoubtMessages: React.FC<DoubtMessagesProps> = ({ doubtId, messages, viewer, studentName }) => (
  <ol className="doubt-messages">
    {messages.map((message) => {
      const mine = viewer === 'student' ? message.author === 'student' : message.author === 'teacher';
      const label =
        message.author === 'ai'
          ? 'AI tutor'
          : message.author === 'teacher'
            ? viewer === 'teacher' && mine ? message.authorName || 'You' : message.authorName || 'Teacher'
            : viewer === 'student' ? 'You' : studentName || 'Student';
      const icon =
        message.author === 'ai' ? <Sparkles size={12} /> : message.author === 'teacher' ? <GraduationCap size={12} /> : <UserRound size={12} />;

      return (
        <li key={message._id} className={`doubt-msg is-${message.author}${mine ? ' is-mine' : ''}`}>
          <div className="doubt-msg-meta">
            <span className="doubt-msg-author">{icon} {label}</span>
            <span>{formatWhen(message.createdAt)}</span>
          </div>
          <div className="doubt-bubble">
            {typeof message.videoTime === 'number' && (
              <span className="doubt-time-chip" title="Position in the video when this was asked">
                <Clock size={11} /> at {formatTime(message.videoTime)}
              </span>
            )}
            {message.audio && (
              <VoiceNotePlayer doubtId={doubtId} messageId={message._id} durationSec={message.audio.durationSec} />
            )}
            {message.text && <p className="doubt-text">{message.text}</p>}
            {message.audio && (
              <p className="doubt-transcript">
                {message.transcript ? <>Transcript: {message.transcript}</> : 'No transcript available for this voice note.'}
              </p>
            )}
          </div>
        </li>
      );
    })}
  </ol>
);
