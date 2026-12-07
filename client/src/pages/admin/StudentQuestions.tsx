import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox, ExternalLink, Send, Mic } from 'lucide-react';
import { IDoubtMessage } from '@mars/shared';
import api from '../../services/api';
import { DoubtMessages } from '../../components/lesson/DoubtMessages';
import { EmptyState } from '../../components/ui';
import '../../styles/pages/admin-questions.css';

type StatusFilter = 'awaiting-teacher' | 'answered' | 'all';

interface InboxItem {
  _id: string;
  status: 'awaiting-teacher' | 'answered';
  student?: { name?: string };
  course?: { _id: string; title?: string };
  lesson?: { title?: string };
  teacherUnread: boolean;
  lastMessageAt: string;
  messageCount: number;
  preview: string;
}

interface ThreadDetail {
  _id: string;
  status: 'awaiting-teacher' | 'answered';
  student?: { name?: string; email?: string; phone?: string };
  course?: { title?: string };
  topic?: { title?: string };
  lesson?: { _id: string; title?: string };
  section?: { _id: string; title?: string; type?: string };
  messages: IDoubtMessage[];
}

const TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'awaiting-teacher', label: 'Awaiting reply' },
  { id: 'answered', label: 'Answered' },
  { id: 'all', label: 'All' },
];

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const StudentQuestions: React.FC = () => {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>('awaiting-teacher');
  const [courseId, setCourseId] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState('');

  const { data: coursesRes } = useQuery({ queryKey: ['admin-courses'], queryFn: () => api.get('/courses/admin') });
  const courses: Array<{ _id: string; title: string }> = coursesRes?.data?.data || [];

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['admin-doubts', status, courseId],
    queryFn: async () => {
      const res = await api.get('/doubts/admin', { params: { status, courseId: courseId || undefined } });
      return (res.data.data || []) as InboxItem[];
    },
    refetchInterval: 30000,
  });

  const { data: thread, isLoading: threadLoading, isError: threadError } = useQuery({
    queryKey: ['admin-doubt', selectedId],
    queryFn: async () => (await api.get(`/doubts/admin/${selectedId}`)).data.data as ThreadDetail,
    enabled: !!selectedId,
    refetchInterval: 30000,
  });

  useEffect(() => setReply(''), [selectedId]);

  const replyMutation = useMutation({
    mutationFn: async (text: string) => (await api.post(`/doubts/admin/${selectedId}/reply`, { text })).data.data as ThreadDetail,
    onSuccess: (updated) => {
      queryClient.setQueryData(['admin-doubt', selectedId], updated);
      queryClient.invalidateQueries({ queryKey: ['admin-doubts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-doubts-count'] });
      setReply('');
    },
  });

  const replyError = (replyMutation.error as any)?.response?.data?.error;

  return (
    <div className="aq-page">
      <header className="aq-head">
        <div>
          <h1 className="ui-title-lg">Student questions</h1>
          <p className="ui-muted">Questions students have sent to a teacher after the AI tutor’s first answer.</p>
        </div>
        <div className="aq-filters">
          <div className="ui-segmented" role="tablist">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={status === tab.id}
                className={status === tab.id ? 'is-active' : ''}
                onClick={() => setStatus(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <select className="ui-select aq-course" value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="Filter by course">
            <option value="">All courses</option>
            {courses.map((course) => (
              <option key={course._id} value={course._id}>{course.title}</option>
            ))}
          </select>
        </div>
      </header>

      <div className="aq-layout">
        <section className="ui-tile is-flush aq-list" aria-label="Questions">
          {isLoading && <p className="ui-faint aq-pad">Loading questions…</p>}
          {!isLoading && items.length === 0 && (
            <EmptyState
              icon={<Inbox size={22} />}
              title={status === 'awaiting-teacher' ? 'Nothing waiting' : 'No questions here'}
              text={status === 'awaiting-teacher' ? 'New questions appear here when a student asks for a teacher.' : undefined}
            />
          )}
          {items.map((item) => (
            <button
              key={item._id}
              type="button"
              className={`aq-item${selectedId === item._id ? ' is-selected' : ''}`}
              onClick={() => setSelectedId(item._id)}
            >
              <span className="aq-item-top">
                <strong className="ui-truncate">{item.student?.name || 'Student'}</strong>
                {item.teacherUnread && <span className="ui-dot" aria-label="New" />}
                <span className="ui-faint aq-item-when">{when(item.lastMessageAt)}</span>
              </span>
              <span className="ui-clamp-2 aq-item-preview">
                {item.preview === 'Voice note' && <Mic size={12} />} {item.preview}
              </span>
              <span className="aq-item-meta">
                <span className={`ui-chip is-sm ${item.status === 'answered' ? 'is-success' : 'is-warning'}`}>
                  {item.status === 'answered' ? 'Answered' : 'Awaiting reply'}
                </span>
                <span className="ui-faint ui-truncate">
                  {[item.course?.title, item.lesson?.title].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </section>

        <section className="ui-tile aq-thread" aria-label="Conversation">
          {!selectedId && <EmptyState icon={<Inbox size={22} />} title="Select a question" text="Choose a question on the left to read the conversation and reply." />}
          {selectedId && threadLoading && <p className="ui-faint">Loading conversation…</p>}
          {selectedId && threadError && <p className="aq-error">This question could not be loaded.</p>}

          {thread && (
            <>
              <div className="aq-thread-head">
                <div className="ui-grow" style={{ minWidth: 0 }}>
                  <strong>{thread.student?.name || 'Student'}</strong>
                  <span className="ui-faint"> {[thread.student?.email, thread.student?.phone].filter(Boolean).join(' · ')}</span>
                  <div className="ui-muted aq-context">
                    {[thread.course?.title, thread.topic?.title, thread.lesson?.title, thread.section?.title || (thread.section?.type === 'video' ? 'Video' : 'Reading')]
                      .filter(Boolean)
                      .join(' › ')}
                  </div>
                </div>
                {thread.lesson?._id && (
                  <Link
                    className="ui-btn is-outline is-sm"
                    to={`/lesson/${thread.lesson._id}${thread.section?._id ? `?sectionId=${thread.section._id}` : ''}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} /> Open lesson
                  </Link>
                )}
              </div>

              <div className="aq-messages">
                <DoubtMessages doubtId={thread._id} messages={thread.messages} viewer="teacher" studentName={thread.student?.name} />
              </div>

              <form
                className="aq-reply"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reply.trim() && !replyMutation.isPending) replyMutation.mutate(reply.trim());
                }}
              >
                {replyError && <p className="aq-error" role="alert">{replyError}</p>}
                <textarea
                  className="ui-textarea"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  maxLength={5000}
                  placeholder="Write your answer to the student…"
                  aria-label="Your reply"
                />
                <button type="submit" className="ui-btn is-primary" disabled={!reply.trim() || replyMutation.isPending}>
                  <Send size={15} /> {replyMutation.isPending ? 'Sending…' : 'Send reply'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
