import path from 'path';
import fs from 'fs';
import { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { Doubt } from '../models/Doubt';
import { getAccessibleSection, AccessibleSection } from '../utils/lessonAccess';
import { generateTutorReply, TutorTurn } from '../services/aiTutor.service';
import { transcribeAudio } from '../services/transcription.service';
import { VOICE_UPLOAD_DIR } from '../middleware/upload.middleware';

const MAX_TEXT_LENGTH = 2000;

const discardUpload = (file?: Express.Multer.File) => {
  if (file?.path) fs.promises.unlink(file.path).catch(() => undefined);
};

const fail = (req: AuthenticatedRequest, res: Response, status: number, error: string) => {
  discardUpload(req.file);
  return res.status(status).json({ success: false, error });
};

const sameId = (a: any, b: any) => String(a?._id || a) === String(b?._id || b);

/** What the student actually asked: typed text, the voice transcript, or both. */
const questionText = (message: any) => [message.text, message.transcript].filter(Boolean).join('\n').trim();

/** Never expose stored filenames; attach the teacher's name when the author was populated. */
const serializeMessage = (message: any) => {
  const m = message.toObject ? message.toObject() : { ...message };
  const author = m.authorId && typeof m.authorId === 'object' && m.authorId.name ? m.authorId : null;
  return {
    _id: m._id,
    author: m.author,
    authorId: author ? author._id : m.authorId,
    authorName: author?.name,
    text: m.text,
    videoTime: m.videoTime,
    audio: m.audio?.filename
      ? { mimeType: m.audio.mimeType, fileSize: m.audio.fileSize, durationSec: m.audio.durationSec }
      : undefined,
    transcript: m.transcript,
    aiFailed: m.aiFailed || undefined,
    createdAt: m.createdAt,
  };
};

const serializeDoubt = (doubt: any) => {
  const d = doubt.toObject ? doubt.toObject() : { ...doubt };
  return { ...d, messages: (doubt.messages || []).map(serializeMessage) };
};

/** Reads and validates the text / voice note of a student message. Returns an error string when invalid. */
const readStudentInput = (req: AuthenticatedRequest) => {
  const text = String(req.body?.text || '').trim();
  const videoTime = Number(req.body?.videoTime);
  const durationSec = Number(req.body?.durationSec);
  if (!text && !req.file) return { error: 'Type a question or record a voice note.' };
  if (text.length > MAX_TEXT_LENGTH) return { error: `Questions are limited to ${MAX_TEXT_LENGTH} characters.` };
  return {
    text,
    videoTime: Number.isFinite(videoTime) && videoTime >= 0 ? Math.floor(videoTime) : undefined,
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec) : undefined,
  };
};

const buildStudentMessage = async (
  req: AuthenticatedRequest,
  input: { text: string; videoTime?: number; durationSec?: number }
) => {
  const message: any = {
    author: 'student',
    authorId: req.user!._id,
    text: input.text || undefined,
    videoTime: input.videoTime,
    createdAt: new Date(),
  };
  if (req.file) {
    message.audio = {
      filename: req.file.filename,
      mimeType: req.file.mimetype.split(';')[0],
      fileSize: req.file.size,
      durationSec: input.durationSec,
    };
    message.transcript = (await transcribeAudio(req.file.path)) || undefined;
  }
  return message;
};

const escalate = (doubt: any) => {
  doubt.status = 'awaiting-teacher';
  doubt.escalatedAt = doubt.escalatedAt || new Date();
  doubt.teacherUnread = true;
};

/**
 * Answers the latest student message with the AI tutor. A voice note that could not be
 * transcribed has nothing for the AI to read, so the thread goes to the teacher instead.
 */
const answerWithAi = async (doubt: any, access: AccessibleSection) => {
  const last = doubt.messages[doubt.messages.length - 1];
  if (!last || last.author !== 'student') return;

  if (!questionText(last)) {
    escalate(doubt);
    return;
  }

  const turns: TutorTurn[] = [];
  for (const message of doubt.messages) {
    if (message.author === 'ai' && message.text) turns.push({ role: 'assistant', text: message.text });
    if (message.author !== 'student') continue;
    const asked = questionText(message);
    if (!asked) continue;
    const at =
      access.section.type === 'video' && typeof message.videoTime === 'number'
        ? `[Asked ${Math.floor(message.videoTime / 60)}m ${message.videoTime % 60}s into the video]\n`
        : '';
    turns.push({ role: 'user', text: at + asked });
  }

  const result = await generateTutorReply(
    {
      courseTitle: access.courseTitle,
      topicTitle: access.topic.title,
      lessonTitle: access.lesson.title,
      sectionTitle: access.section.title,
      sectionType: access.section.type,
      lessonText: access.lessonText,
    },
    turns
  );

  if (result.ok) {
    last.aiFailed = undefined;
    doubt.messages.push({ author: 'ai', text: result.text, createdAt: new Date() });
  } else {
    last.aiFailed = true;
  }
  doubt.lastMessageAt = new Date();
};

const findOwnDoubt = async (req: AuthenticatedRequest) => {
  if (!req.user || !isValidObjectId(req.params.id)) return null;
  const doubt = await Doubt.findById(req.params.id);
  return doubt && sameId(doubt.studentId, req.user._id) ? doubt : null;
};

// ─── Student ───────────────────────────────────────────────────────────────

export const listMyDoubts = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { lessonId, sectionId } = req.query as Record<string, string>;
    if (!isValidObjectId(lessonId)) return res.status(400).json({ success: false, error: 'lessonId is required' });
    const filter: any = { studentId: req.user!._id, lessonId };
    if (isValidObjectId(sectionId)) filter.sectionId = sectionId;
    const doubts = await Doubt.find(filter).sort({ lastMessageAt: -1 }).populate('messages.authorId', 'name');
    return res.json({ success: true, data: doubts.map(serializeDoubt) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const listUnreadDoubts = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubts = await Doubt.find({ studentId: req.user!._id, studentUnread: true })
      .sort({ lastMessageAt: -1 })
      .limit(10)
      .select('lessonId sectionId lastMessageAt')
      .populate('lessonId', 'title');
    return res.json({ success: true, data: doubts });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const createDoubt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { lessonId, sectionId } = req.body || {};
    if (!isValidObjectId(lessonId) || !isValidObjectId(sectionId)) {
      return fail(req, res, 400, 'lessonId and sectionId are required');
    }
    const input = readStudentInput(req);
    if ('error' in input) return fail(req, res, 400, input.error!);

    const access = await getAccessibleSection(req.user!, lessonId, sectionId);
    if (!access) return fail(req, res, 404, 'This section is not available for questions.');

    const doubt: any = new Doubt({
      studentId: req.user!._id,
      courseId: access.lesson.courseId,
      topicId: access.lesson.topicId,
      lessonId,
      sectionId,
      status: 'ai',
      lastMessageAt: new Date(),
      messages: [await buildStudentMessage(req, input)],
    });
    // Save before calling the AI so the question survives a slow or failed reply.
    await doubt.save();
    await answerWithAi(doubt, access);
    await doubt.save();

    return res.status(201).json({ success: true, data: serializeDoubt(doubt) });
  } catch (err: any) {
    return fail(req, res, 500, err.message);
  }
};

export const addDoubtMessage = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubt: any = await findOwnDoubt(req);
    if (!doubt) return fail(req, res, 404, 'Question not found');
    const input = readStudentInput(req);
    if ('error' in input) return fail(req, res, 400, input.error!);

    let access: AccessibleSection | null = null;
    if (doubt.status === 'ai') {
      access = await getAccessibleSection(req.user!, String(doubt.lessonId), String(doubt.sectionId));
      if (!access) return fail(req, res, 403, 'This section is no longer available on your plan.');
    }

    doubt.messages.push(await buildStudentMessage(req, input));
    doubt.lastMessageAt = new Date();
    if (doubt.status === 'ai') {
      await doubt.save();
      await answerWithAi(doubt, access!);
    } else {
      // Already with the teacher: a follow-up reopens an answered thread.
      escalate(doubt);
    }
    await doubt.save();
    await doubt.populate('messages.authorId', 'name');

    return res.json({ success: true, data: serializeDoubt(doubt) });
  } catch (err: any) {
    return fail(req, res, 500, err.message);
  }
};

export const retryDoubtAnswer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubt: any = await findOwnDoubt(req);
    if (!doubt) return res.status(404).json({ success: false, error: 'Question not found' });
    const last = doubt.messages[doubt.messages.length - 1];
    if (doubt.status !== 'ai' || !last || last.author !== 'student' || !last.aiFailed) {
      return res.status(400).json({ success: false, error: 'There is nothing to retry.' });
    }
    const access = await getAccessibleSection(req.user!, String(doubt.lessonId), String(doubt.sectionId));
    if (!access) return res.status(403).json({ success: false, error: 'This section is no longer available on your plan.' });

    await answerWithAi(doubt, access);
    await doubt.save();
    return res.json({ success: true, data: serializeDoubt(doubt) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const escalateDoubt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubt: any = await findOwnDoubt(req);
    if (!doubt) return res.status(404).json({ success: false, error: 'Question not found' });
    if (doubt.status === 'ai') {
      escalate(doubt);
      await doubt.save();
    }
    await doubt.populate('messages.authorId', 'name');
    return res.json({ success: true, data: serializeDoubt(doubt) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const markDoubtRead = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubt: any = await findOwnDoubt(req);
    if (!doubt) return res.status(404).json({ success: false, error: 'Question not found' });
    if (doubt.studentUnread) {
      doubt.studentUnread = false;
      await doubt.save();
    }
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

/** Voice note playback for the thread's student or any admin. */
export const streamDoubtAudio = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, messageId } = req.params;
    if (!req.user || !isValidObjectId(id)) return res.status(404).json({ success: false, error: 'Voice note not found' });
    const doubt: any = await Doubt.findById(id);
    if (!doubt || (req.user.role !== 'admin' && !sameId(doubt.studentId, req.user._id))) {
      return res.status(404).json({ success: false, error: 'Voice note not found' });
    }
    const message = doubt.messages.find((m: any) => sameId(m._id, messageId));
    const filename = message?.audio?.filename;
    // basename guards against a stored name ever pointing outside the upload folder
    const filePath = filename ? path.join(VOICE_UPLOAD_DIR, path.basename(filename)) : '';
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'Voice note not found' });
    }

    res.writeHead(200, {
      'Content-Type': message.audio.mimeType || 'application/octet-stream',
      'Content-Length': fs.statSync(filePath).size,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store, max-age=0',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// ─── Teacher (admin) ───────────────────────────────────────────────────────

const ESCALATED = ['awaiting-teacher', 'answered'];

export const listAdminDoubts = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, courseId } = req.query as Record<string, string>;
    // Teachers only ever see threads a student has sent to them.
    const filter: any = { status: ESCALATED.includes(status) ? status : { $in: ESCALATED } };
    if (isValidObjectId(courseId)) filter.courseId = courseId;

    const doubts = await Doubt.find(filter)
      .sort({ lastMessageAt: -1 })
      .limit(200)
      .populate('studentId', 'name email phone')
      .populate('courseId', 'title')
      .populate('lessonId', 'title');

    const data = doubts.map((doubt: any) => {
      const first = doubt.messages.find((m: any) => m.author === 'student');
      return {
        _id: doubt._id,
        status: doubt.status,
        student: doubt.studentId,
        course: doubt.courseId,
        lesson: doubt.lessonId,
        teacherUnread: doubt.teacherUnread,
        escalatedAt: doubt.escalatedAt,
        lastMessageAt: doubt.lastMessageAt,
        messageCount: doubt.messages.length,
        preview: first ? questionText(first) || 'Voice note' : '',
      };
    });
    return res.json({ success: true, data });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const countAdminDoubts = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const awaiting = await Doubt.countDocuments({ status: 'awaiting-teacher' });
    return res.json({ success: true, data: { awaiting } });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

const loadAdminDoubt = (id: string) =>
  Doubt.findOne({ _id: id, status: { $in: ESCALATED } })
    .populate('studentId', 'name email phone')
    .populate('courseId', 'title')
    .populate('topicId', 'title')
    .populate('lessonId', 'title')
    .populate('sectionId', 'title type')
    .populate('messages.authorId', 'name');

const serializeAdminDoubt = (doubt: any) => ({
  _id: doubt._id,
  status: doubt.status,
  student: doubt.studentId,
  course: doubt.courseId,
  topic: doubt.topicId,
  lesson: doubt.lessonId,
  section: doubt.sectionId,
  escalatedAt: doubt.escalatedAt,
  lastMessageAt: doubt.lastMessageAt,
  messages: doubt.messages.map(serializeMessage),
});

export const getAdminDoubt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const doubt: any = isValidObjectId(req.params.id) ? await loadAdminDoubt(req.params.id) : null;
    if (!doubt) return res.status(404).json({ success: false, error: 'Question not found' });
    if (doubt.teacherUnread) {
      await Doubt.updateOne({ _id: doubt._id }, { $set: { teacherUnread: false } });
    }
    return res.json({ success: true, data: serializeAdminDoubt(doubt) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const replyToDoubt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Write a reply before sending.' });
    if (text.length > 5000) return res.status(400).json({ success: false, error: 'Replies are limited to 5000 characters.' });

    const doubt: any = isValidObjectId(req.params.id)
      ? await Doubt.findOne({ _id: req.params.id, status: { $in: ESCALATED } })
      : null;
    if (!doubt) return res.status(404).json({ success: false, error: 'Question not found' });

    doubt.messages.push({ author: 'teacher', authorId: req.user!._id, text, createdAt: new Date() });
    doubt.status = 'answered';
    doubt.answeredBy = req.user!._id;
    doubt.lastMessageAt = new Date();
    doubt.studentUnread = true;
    doubt.teacherUnread = false;
    await doubt.save();

    const fresh = await loadAdminDoubt(String(doubt._id));
    return res.json({ success: true, data: serializeAdminDoubt(fresh) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
};
