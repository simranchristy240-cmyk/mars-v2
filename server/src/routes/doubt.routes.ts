import { Router, Response, NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  listMyDoubts,
  listUnreadDoubts,
  createDoubt,
  addDoubtMessage,
  retryDoubtAnswer,
  escalateDoubt,
  markDoubtRead,
  streamDoubtAudio,
  listAdminDoubts,
  countAdminDoubts,
  getAdminDoubt,
  replyToDoubt,
} from '../controllers/doubt.controller';
import { authenticate, AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import { uploadVoiceNote } from '../middleware/upload.middleware';

const router = Router();
const student = [authenticate, requireRole('student')];
const admin = [authenticate, requireRole('admin')];

// Each of these calls a paid AI service, so they are limited per student rather than per IP.
const askLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: process.env.NODE_ENV === 'development' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String((req as AuthenticatedRequest).user?._id || 'anonymous'),
  message: { success: false, error: 'You are asking questions very quickly. Please wait a few minutes and try again.' },
});

// Turn upload rejections (wrong format, too large) into a 400 instead of the generic 500 handler.
const voiceUpload = (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
  uploadVoiceNote.single('audio')(req, res, (err: any) => {
    if (!err) return next();
    const error = err.code === 'LIMIT_FILE_SIZE' ? 'That voice note is too large. Keep it under two minutes.' : err.message;
    return res.status(400).json({ success: false, error });
  });

// Teacher inbox. Declared before the /:id routes so "admin" is never read as a thread id.
router.get('/admin', admin, listAdminDoubts);
router.get('/admin/count', admin, countAdminDoubts);
router.get('/admin/:id', admin, getAdminDoubt);
router.post('/admin/:id/reply', admin, replyToDoubt);

router.get('/', student, listMyDoubts);
router.get('/unread', student, listUnreadDoubts);
router.post('/', student, askLimiter, voiceUpload, createDoubt);
router.post('/:id/messages', student, askLimiter, voiceUpload, addDoubtMessage);
router.post('/:id/retry', student, askLimiter, retryDoubtAnswer);
router.post('/:id/escalate', student, escalateDoubt);
router.post('/:id/read', student, markDoubtRead);
router.get('/:id/messages/:messageId/audio', authenticate, streamDoubtAudio);

export default router;
