import multer from 'multer';
import path from 'path';
import fs from 'fs';

const uploadDir = path.resolve(__dirname, '../../uploads/notes');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.pdf';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `notes-${uniqueSuffix}${ext}`);
  },
});

export const uploadNotesPdf = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
  },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  },
});

export const NOTES_UPLOAD_DIR = uploadDir;

// ─── Voice notes (student doubts) ──────────────────────────────────────────
const voiceDir = path.resolve(__dirname, '../../uploads/voice');
if (!fs.existsSync(voiceDir)) {
  fs.mkdirSync(voiceDir, { recursive: true });
}

// The extension comes from the MIME type: the transcription service relies on it.
const VOICE_EXTENSIONS: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/mp4': '.mp4',
  'audio/x-m4a': '.m4a',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
};

const baseMime = (mime: string) => (mime || '').split(';')[0].trim().toLowerCase();

export const uploadVoiceNote = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, voiceDir),
    filename: (_req, file, cb) => {
      const ext = VOICE_EXTENSIONS[baseMime(file.mimetype)] || '.webm';
      cb(null, `voice-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (VOICE_EXTENSIONS[baseMime(file.mimetype)]) cb(null, true);
    else cb(new Error('Unsupported audio format'));
  },
});

export const VOICE_UPLOAD_DIR = voiceDir;
