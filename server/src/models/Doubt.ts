import { Schema, model, Document, Types } from 'mongoose';

export type DoubtStatus = 'ai' | 'awaiting-teacher' | 'answered';

export interface IDoubtMessageSubdocument {
  _id: Types.ObjectId;
  author: 'student' | 'ai' | 'teacher';
  authorId?: Types.ObjectId;
  text?: string;
  videoTime?: number;
  audio?: { filename: string; mimeType: string; fileSize: number; durationSec?: number };
  transcript?: string;
  aiFailed?: boolean;
  createdAt: Date;
}

export interface IDoubtDocument extends Document {
  studentId: Types.ObjectId;
  courseId: Types.ObjectId;
  topicId: Types.ObjectId;
  lessonId: Types.ObjectId;
  sectionId: Types.ObjectId;
  status: DoubtStatus;
  escalatedAt?: Date;
  lastMessageAt: Date;
  answeredBy?: Types.ObjectId;
  studentUnread: boolean;
  teacherUnread: boolean;
  messages: Types.DocumentArray<IDoubtMessageSubdocument>;
  createdAt: Date;
  updatedAt: Date;
}

const DoubtSchema = new Schema<IDoubtDocument>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    topicId: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    status: { type: String, enum: ['ai', 'awaiting-teacher', 'answered'], default: 'ai' },
    escalatedAt: { type: Date },
    lastMessageAt: { type: Date, default: Date.now },
    answeredBy: { type: Schema.Types.ObjectId, ref: 'User' },
    studentUnread: { type: Boolean, default: false },
    teacherUnread: { type: Boolean, default: false },
    messages: [
      {
        author: { type: String, enum: ['student', 'ai', 'teacher'], required: true },
        authorId: { type: Schema.Types.ObjectId, ref: 'User' },
        text: { type: String },
        videoTime: { type: Number },
        audio: {
          filename: { type: String },
          mimeType: { type: String },
          fileSize: { type: Number },
          durationSec: { type: Number },
        },
        transcript: { type: String },
        aiFailed: { type: Boolean },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

DoubtSchema.index({ studentId: 1, lessonId: 1 });
DoubtSchema.index({ status: 1, lastMessageAt: -1 });

export const Doubt = model<IDoubtDocument>('Doubt', DoubtSchema);
