export * from './questions';
export type UserRole = 'student' | 'admin';

export type AccessTier = 'free' | 'basic' | 'plus' | 'premium';

export type AppTheme = 'deep-ocean' | 'soft-cloud' | 'sunset-calm' | 'lunar-drift' | 'silk-paper';

export interface IUser {
  _id: string;
  firebaseUid: string;
  username?: string;
  name: string;
  email?: string;
  phone?: string;
  avatar?: string;
  role: UserRole;
  selectedCourseId?: string;
  isCourseLocked?: boolean;
  activeSessionId?: string;
  preferences: {
    theme: AppTheme;
    language: string;
  };
  referralCode: string;
  referredBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ICoursePricing {
  basic: { price: number };
  plus: { price: number };
  premium: { price: number };
}

export interface ICourse {
  _id: string;
  title: string;
  description: string;
  thumbnail: string;
  price: number; // in paisa (e.g. 99900 = ₹999) - backward compatibility
  currency: string;
  pricing?: ICoursePricing;
  topics: string[]; // Topic IDs
  testSeries: string[]; // Test IDs
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface IPracticeSet {
  _id: string;
  title: string;
  description?: string;
  accessTier?: AccessTier;
  isPublished?: boolean;
  order?: number;
  questions: string[]; // Section IDs (question type)
}

export interface ITopic {
  _id: string;
  courseId: string;
  title: string;
  description: string;
  order: number;
  isFree: boolean;
  lessons: string[]; // Lesson IDs
  practiceQuestions?: string[]; // Section IDs (legacy single bank)
  practiceSets?: IPracticeSet[];
  createdAt: string;
  updatedAt: string;
}

export interface ILessonNoteFile {
  filename: string;
  originalName: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
}

export interface ILesson {
  _id: string;
  topicId: string;
  courseId: string;
  title: string;
  order: number;
  accessTier?: AccessTier;
  notesFile?: ILessonNoteFile;
  sections: string[]; // Section IDs
  createdAt: string;
  updatedAt: string;
}

export type SectionType = 'video' | 'text' | 'question';
export type QuestionType = 'single-mcq' | 'multi-mcq' | 'true-false' | 'match' | 'image-based';

export interface IOption {
  id: string;
  text: string;
  image?: string;
  isCorrect: boolean;
}

export interface IMatchPair {
  left: string;
  right: string;
}

export interface ISection {
  _id: string;
  type: SectionType;
  accessTier?: AccessTier;
  // Video fields
  vimeoVideoId?: string;
  videoStartTime?: number; // seconds
  videoEndTime?: number; // seconds
  // Text fields
  text?: string; // Rich HTML content
  // Question fields
  questionType?: QuestionType;
  questionText?: string;
  questionImage?: string;
  options?: IOption[];
  matchPairs?: IMatchPair[];
  hints?: string[];
  explanation?: string;
  marks?: number;
  negativeMarks?: number;
  order: number;
  parentId: string;
  parentType: 'lesson' | 'practice' | 'test';
  createdAt: string;
  updatedAt: string;
}

export interface ITestSection {
  name: string;
  questions: string[]; // Section IDs
}

export interface ITest {
  _id: string;
  courseId: string;
  title: string;
  description?: string;
  duration: number; // minutes
  startTime: string;
  endTime: string;
  totalMarks: number;
  passingMarks?: number;
  negativeMarkingEnabled: boolean;
  accessTier?: AccessTier;
  sections: ITestSection[];
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ITestAnswer {
  questionId: string;
  selectedOptions: string[];
  matchAnswers?: IMatchPair[];
  timeTaken: number; // seconds
  isMarkedForReview: boolean;
}

export interface ITopicWiseScore {
  topicId: string;
  topicName: string;
  correct: number;
  total: number;
  percentage: number;
}

export interface ITestAttempt {
  _id: string;
  testId: string;
  studentId: string;
  startedAt: string;
  deadlineAt?: string;
  submittedAt?: string;
  isAutoSubmitted: boolean;
  answers: ITestAnswer[];
  score: number;
  totalMarks: number;
  percentage: number;
  rank?: number;
  topicWiseScores: ITopicWiseScore[];
  status: 'in-progress' | 'submitted' | 'auto-submitted';
}

export interface IVideoProgress {
  sectionId: string;
  watchedSeconds: number;
  totalSeconds: number;
  lastPosition: number;
}

export interface IPracticeAttempt {
  questionId: string;
  selectedOptions: string[];
  isCorrect: boolean;
  attemptedAt: string;
}

export interface ILastActivity {
  type: 'lesson' | 'practice' | 'test';
  lessonId?: string;
  sectionId?: string;
  courseId: string;
  timestamp: string;
}

export interface IProgress {
  _id: string;
  studentId: string;
  courseId: string;
  lessonsCompleted: string[];
  sectionsCompleted: string[];
  videoProgress: IVideoProgress[];
  practiceAttempts: IPracticeAttempt[];
  lastActivity?: ILastActivity;
  overallPercentage: number;
  updatedAt: string;
}

export interface IBadge {
  badgeId: string;
  name: string;
  description: string;
  icon: string;
  earnedAt: string;
}

export interface IWeeklyGoal {
  target: number;
  current: number;
  weekStart: string;
}

export interface IGamification {
  _id: string;
  studentId: string;
  xp: number;
  level: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string;
  badges: IBadge[];
  weeklyGoal: IWeeklyGoal;
  updatedAt: string;
}

export interface IPayment {
  _id: string;
  studentId: string;
  courseId: string;
  tier?: 'basic' | 'plus' | 'premium';
  amount: number;
  currency: string;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  couponId?: string;
  discountAmount?: number;
  status: 'created' | 'paid' | 'failed' | 'refunded';
  createdAt: string;
  updatedAt: string;
}

export interface IEnrollment {
  _id: string;
  studentId: string;
  courseId: string;
  tier?: 'basic' | 'plus' | 'premium';
  paymentId?: string;
  enrolledAt: string;
  accessType: 'free' | 'paid';
}

export interface ICoupon {
  _id: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  maxUses: number;
  currentUses: number;
  validFrom: string;
  validUntil: string;
  applicableCourses: string[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface INotification {
  _id: string;
  userId: string;
  title: string;
  message: string;
  type: 'test-reminder' | 'streak-warning' | 'badge-earned' | 'achievement' | 'system';
  isRead: boolean;
  data?: Record<string, unknown>;
  createdAt: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
}

export type DoubtStatus = 'ai' | 'awaiting-teacher' | 'answered';
export type DoubtAuthor = 'student' | 'ai' | 'teacher';

export interface IDoubtMessage {
  _id: string;
  author: DoubtAuthor;
  authorId?: string;
  authorName?: string;
  text?: string;
  videoTime?: number; // seconds into the video when the student asked
  audio?: { mimeType: string; fileSize: number; durationSec?: number };
  transcript?: string;
  aiFailed?: boolean;
  createdAt: string;
}

export interface IDoubt {
  _id: string;
  studentId: string;
  courseId: string;
  topicId: string;
  lessonId: string;
  sectionId: string;
  status: DoubtStatus;
  escalatedAt?: string;
  lastMessageAt: string;
  studentUnread: boolean;
  teacherUnread: boolean;
  messages: IDoubtMessage[];
  createdAt: string;
  updatedAt: string;
}
