import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Send, Mic, Square, Trash2, ChevronLeft, Plus, GraduationCap, RefreshCw, Sparkles } from 'lucide-react';
import { IDoubt } from '@mars/shared';
import api from '../../services/api';
import { DoubtMessages } from './DoubtMessages';
import { formatDuration } from './VoiceNotePlayer';
import { isVoiceRecordingSupported, useVoiceRecorder, VOICE_NOTE_MAX_SECONDS } from '../../hooks/useVoiceRecorder';

const MAX_TEXT_LENGTH = 2000;

const STATUS_LABEL: Record<IDoubt['status'], { text: string; tone: string }> = {
  ai: { text: 'AI answered', tone: 'is-accent' },
  'awaiting-teacher': { text: 'With your teacher', tone: 'is-warning' },
  answered: { text: 'Teacher replied', tone: 'is-success' },
};

/** The student's own question threads for one lesson section. Shared by the lesson page (unread dot) and the panel. */
export const useSectionDoubts = (lessonId?: string, sectionId?: string, enabled: boolean = true) =>
  useQuery({
    queryKey: ['doubts', lessonId, sectionId],
    queryFn: async () => {
      const res = await api.get('/doubts', { params: { lessonId, sectionId } });
      return (res.data.data || []) as IDoubt[];
    },
    enabled: enabled && !!lessonId && !!sectionId,
    // Poll only while a teacher's reply is pending.
    refetchInterval: (query) =>
      (query.state.data as IDoubt[] | undefined)?.some((d) => d.status === 'awaiting-teacher') ? 30000 : false,
  });

const previewOf = (doubt: IDoubt) => {
  const first = doubt.messages.find((m) => m.author === 'student');
  return first?.text || first?.transcript || 'Voice note';
};

interface DoubtPanelProps {
  open: boolean;
  onClose: () => void;
  lessonId: string;
  section: { _id: string; type: string; title?: string };
  /** Current playback position for video sections. */
  getVideoTime?: () => number | undefined;
  /** Thread to open straight away, e.g. from a "teacher replied" link. */
  initialDoubtId?: string | null;
}

type View = { mode: 'list' } | { mode: 'new' } | { mode: 'thread'; id: string };

export const DoubtPanel: React.FC<DoubtPanelProps> = ({ open, onClose, lessonId, section, getVideoTime, initialDoubtId }) => {
  const queryClient = useQueryClient();
  const queryKey = ['doubts', lessonId, section._id];
  const { data: doubts = [], isLoading } = useSectionDoubts(lessonId, section._id, open);

  const [view, setView] = useState<View | null>(null);
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const recorder = useVoiceRecorder();
  const canRecord = useMemo(isVoiceRecordingSupported, []);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Start over when the student moves to another section.
  useEffect(() => {
    setView(null);
    setText('');
    setSendError(null);
    recorder.discard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section._id]);

  // Pick the first screen once the threads have loaded.
  useEffect(() => {
    if (!open || isLoading || view) return;
    if (initialDoubtId && doubts.some((d) => d._id === initialDoubtId)) setView({ mode: 'thread', id: initialDoubtId });
    else if (doubts.length === 0) setView({ mode: 'new' });
    else if (doubts.length === 1) setView({ mode: 'thread', id: doubts[0]._id });
    else setView({ mode: 'list' });
  }, [open, isLoading, view, doubts, initialDoubtId]);

  const active = view?.mode === 'thread' ? doubts.find((d) => d._id === view.id) : undefined;
  const lastMessage = active?.messages[active.messages.length - 1];

  const store = (updated: IDoubt) => {
    queryClient.setQueryData<IDoubt[]>(queryKey, (current = []) =>
      current.some((d) => d._id === updated._id)
        ? current.map((d) => (d._id === updated._id ? updated : d))
        : [updated, ...current]
    );
    setView({ mode: 'thread', id: updated._id });
  };

  const errorText = (err: any) => err?.response?.data?.error || 'Something went wrong. Please try again.';

  const sendMutation = useMutation({
    mutationFn: async (payload: { text: string; audio: Blob | null; seconds: number; threadId?: string }) => {
      const form = new FormData();
      if (payload.text) form.append('text', payload.text);
      const videoTime = section.type === 'video' ? getVideoTime?.() : undefined;
      if (typeof videoTime === 'number') form.append('videoTime', String(Math.floor(videoTime)));
      if (!payload.threadId) {
        form.append('lessonId', lessonId);
        form.append('sectionId', section._id);
      }
      if (payload.audio) {
        form.append('durationSec', String(payload.seconds));
        form.append('audio', payload.audio, 'voice-note');
      }
      const url = payload.threadId ? `/doubts/${payload.threadId}/messages` : '/doubts';
      const res = await api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } });
      return res.data.data as IDoubt;
    },
    onSuccess: (updated) => {
      store(updated);
      setText('');
      recorder.discard();
      setSendError(null);
    },
    onError: (err) => setSendError(errorText(err)),
  });

  const actionMutation = useMutation({
    mutationFn: async (action: 'retry' | 'escalate') => {
      const res = await api.post(`/doubts/${active!._id}/${action}`);
      return res.data.data as IDoubt;
    },
    onSuccess: (updated) => {
      store(updated);
      setSendError(null);
    },
    onError: (err) => setSendError(errorText(err)),
  });

  // Opening a thread with a new teacher reply marks it as read.
  useEffect(() => {
    if (!open || !active?.studentUnread) return;
    api.post(`/doubts/${active._id}/read`).then(() => {
      queryClient.setQueryData<IDoubt[]>(queryKey, (current = []) =>
        current.map((d) => (d._id === active._id ? { ...d, studentUnread: false } : d))
      );
      queryClient.invalidateQueries({ queryKey: ['doubts-unread'] });
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active?._id, active?.studentUnread]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [active?.messages.length, sendMutation.isPending, view?.mode]);

  // Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const busy = sendMutation.isPending || actionMutation.isPending;
  const trimmed = text.trim();
  const canSend = !busy && recorder.status !== 'recording' && (!!trimmed || !!recorder.blob);
  const aiWillAnswer = !active || active.status === 'ai';

  const submit = () => {
    if (!canSend) return;
    sendMutation.mutate({ text: trimmed, audio: recorder.blob, seconds: recorder.seconds, threadId: active?._id });
  };

  const hasAiReply = !!active?.messages.some((m) => m.author === 'ai');
  const untranscribedVoice =
    active?.status === 'awaiting-teacher' && !hasAiReply && active.messages.some((m) => m.audio && !m.transcript && !m.text);

  // Rendered on <body>: inside the page it sits under the sticky top bar, which hid the header and its close button.
  return createPortal(
    <>
      <div className="doubt-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="doubt-panel" role="dialog" aria-label="Ask a doubt">
        <header className="doubt-head">
          {view?.mode !== 'list' && doubts.length > 0 && (
            <button type="button" className="ui-icon-btn" onClick={() => setView({ mode: 'list' })} aria-label="All my questions">
              <ChevronLeft size={18} />
            </button>
          )}
          <div className="ui-grow doubt-head-title">
            <strong>Ask a doubt</strong>
            <span className="ui-truncate">{section.title || (section.type === 'video' ? 'This video' : 'This reading')}</span>
          </div>
          <button type="button" className="ui-btn is-outline is-sm doubt-close" onClick={onClose} aria-label="Close Ask a doubt">
            <X size={16} /> Close
          </button>
        </header>

        <div className="doubt-body" ref={scrollRef}>
          {isLoading && <p className="ui-faint">Loading your questions…</p>}

          {view?.mode === 'list' && (
            <>
              <button type="button" className="ui-btn is-primary is-block" onClick={() => setView({ mode: 'new' })}>
                <Plus size={16} /> Ask a new question
              </button>
              <ul className="doubt-list">
                {doubts.map((doubt) => (
                  <li key={doubt._id}>
                    <button type="button" className="doubt-list-item" onClick={() => setView({ mode: 'thread', id: doubt._id })}>
                      <span className="ui-clamp-2 doubt-list-preview">{previewOf(doubt)}</span>
                      <span className="doubt-list-meta">
                        <span className={`ui-chip is-sm ${STATUS_LABEL[doubt.status].tone}`}>{STATUS_LABEL[doubt.status].text}</span>
                        {doubt.studentUnread && <span className="ui-dot" aria-label="New reply" />}
                        <span className="ui-faint">{new Date(doubt.lastMessageAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {view?.mode === 'new' && !sendMutation.isPending && (
            <div className="doubt-intro">
              <Sparkles size={22} />
              <p>
                Ask anything about this {section.type === 'video' ? 'video' : 'reading'}. Only you and your teachers can see your questions.
              </p>
              <p className="ui-faint">
                The AI tutor answers first. If that isn’t enough, you can send the question to a teacher.
              </p>
            </div>
          )}

          {active && (
            <>
              <DoubtMessages doubtId={active._id} messages={active.messages} viewer="student" />

              {active.status === 'ai' && lastMessage?.aiFailed && !busy && (
                <div className="ui-callout is-danger doubt-notice" role="status">
                  <div className="ui-grow">
                    The AI tutor couldn’t answer just now. Your question is saved.
                    <div className="doubt-notice-actions">
                      <button type="button" className="ui-btn is-outline is-sm" onClick={() => actionMutation.mutate('retry')}>
                        <RefreshCw size={14} /> Try again
                      </button>
                      <button type="button" className="ui-btn is-primary is-sm" onClick={() => actionMutation.mutate('escalate')}>
                        <GraduationCap size={14} /> Ask a teacher
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {active.status === 'ai' && hasAiReply && !lastMessage?.aiFailed && !busy && (
                <div className="doubt-escalate">
                  <span className="ui-faint">Still not clear?</span>
                  <button type="button" className="ui-btn is-outline is-sm" onClick={() => actionMutation.mutate('escalate')}>
                    <GraduationCap size={14} /> Ask a teacher
                  </button>
                </div>
              )}

              {active.status === 'awaiting-teacher' && (
                <div className="ui-callout is-gold doubt-notice" role="status">
                  {untranscribedVoice
                    ? 'We couldn’t turn your voice note into text for the AI tutor, so it has gone straight to your teacher. The reply will appear here.'
                    : 'Your question is with your teacher. The reply will appear here.'}
                </div>
              )}
            </>
          )}

          {sendMutation.isPending && (
            <ol className="doubt-messages">
              <li className="doubt-msg is-student is-mine is-pending">
                <div className="doubt-bubble">
                  {sendMutation.variables?.audio && <p className="doubt-transcript">Voice note · {formatDuration(sendMutation.variables.seconds)}</p>}
                  {sendMutation.variables?.text && <p className="doubt-text">{sendMutation.variables.text}</p>}
                </div>
              </li>
            </ol>
          )}
          {busy && (sendMutation.isPending ? aiWillAnswer : actionMutation.variables === 'retry') && (
            <p className="doubt-thinking" role="status">
              <Sparkles size={14} /> AI tutor is answering…
            </p>
          )}
        </div>

        {view && view.mode !== 'list' && (
          <footer className="doubt-composer">
            {sendError && <p className="doubt-error" role="alert">{sendError}</p>}
            {recorder.error && <p className="doubt-error" role="alert">{recorder.error}</p>}

            {recorder.status === 'recording' && (
              <div className="doubt-recording" role="status">
                <span className="doubt-rec-dot" aria-hidden="true" />
                Recording {formatDuration(recorder.seconds)} / {formatDuration(VOICE_NOTE_MAX_SECONDS)}
                <button type="button" className="ui-btn is-danger is-sm" onClick={recorder.stop}>
                  <Square size={13} /> Stop
                </button>
              </div>
            )}

            {recorder.status === 'ready' && recorder.blob && (
              <div className="doubt-recording">
                <Mic size={14} /> Voice note ready · {formatDuration(recorder.seconds)}
                <button type="button" className="ui-icon-btn" onClick={recorder.discard} disabled={busy} aria-label="Delete voice note">
                  <Trash2 size={15} />
                </button>
              </div>
            )}

            <div className="doubt-composer-row">
              <textarea
                className="ui-textarea doubt-input"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                maxLength={MAX_TEXT_LENGTH}
                rows={2}
                disabled={busy}
                placeholder={
                  active?.status === 'ai' ? 'Ask a follow-up…' : active ? 'Message your teacher…' : 'Type your question…'
                }
                aria-label="Your question"
              />
              {canRecord && recorder.status === 'idle' && (
                <button type="button" className="ui-icon-btn is-tile" onClick={recorder.start} disabled={busy} aria-label="Record a voice note" title="Record a voice note">
                  <Mic size={18} />
                </button>
              )}
              <button type="button" className="ui-btn is-primary doubt-send" onClick={submit} disabled={!canSend} aria-label="Send">
                <Send size={16} />
              </button>
            </div>
            <p className="doubt-disclosure">
              Questions and voice notes are processed by AI services to prepare an answer.
            </p>
          </footer>
        )}
      </aside>
    </>,
    document.body
  );
};
