import { Lesson } from '../models/Lesson';
import { Topic } from '../models/Topic';
import { Course } from '../models/Course';
import { canAccessTier, getStudentCourseTier } from './tierAccess';

export interface AccessibleSection {
  lesson: any;
  topic: any;
  section: any;
  courseTitle: string;
  /** Plain text of the lesson's text sections this student may read. */
  lessonText: string;
}

const plainText = (html?: string) =>
  (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Applies the same rules as getLesson: published topic and lesson, lesson tier, section tier.
 * Only video and text sections qualify. Returns null when the student may not see the section.
 */
export const getAccessibleSection = async (
  user: { _id: any; role: string },
  lessonId: string,
  sectionId: string
): Promise<AccessibleSection | null> => {
  const lesson: any = await Lesson.findById(lessonId).populate({ path: 'sections', options: { sort: { order: 1 } } });
  if (!lesson) return null;
  const topic: any = await Topic.findById(lesson.topicId);
  if (!topic) return null;

  const isAdmin = user.role === 'admin';
  let studentTier: any = 'premium';
  if (!isAdmin) {
    if (!topic.isPublished || !lesson.isPublished) return null;
    studentTier = await getStudentCourseTier(user._id, lesson.courseId);
    const requiredTier = lesson.accessTier || (topic.isFree ? 'free' : 'basic');
    if (!canAccessTier(studentTier, requiredTier)) return null;
  }

  const visible = (lesson.sections || []).filter(
    (s: any) => isAdmin || (s.isPublished !== false && canAccessTier(studentTier, s.accessTier || 'free'))
  );
  const section = visible.find((s: any) => String(s._id) === String(sectionId));
  if (!section || (section.type !== 'video' && section.type !== 'text')) return null;

  const course: any = await Course.findById(lesson.courseId).select('title');
  const lessonText = visible
    .filter((s: any) => s.type === 'text')
    .map((s: any) => [s.title, plainText(s.text)].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');

  return { lesson, topic, section, courseTitle: course?.title || '', lessonText };
};
