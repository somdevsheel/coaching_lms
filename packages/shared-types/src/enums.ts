/** Mirrors Prisma enums so clients do not depend on the Prisma client. Keep in sync with schema.prisma. */

export const USER_STATUSES = [
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_TYPES = ['STUDENT', 'TEACHER', 'STAFF', 'PARENT'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const STUDENT_STATUSES = [
  'INQUIRY',
  'APPLICATION_SUBMITTED',
  'UNDER_REVIEW',
  'ADMITTED',
  'ACTIVE',
  'INACTIVE',
  'COMPLETED',
  'SUSPENDED',
  'WITHDRAWN',
] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

/**
 * Allowed admission status transitions. Enforced by the API; exported so UIs can offer only
 * valid next steps.
 */
export const STUDENT_STATUS_TRANSITIONS: Record<StudentStatus, StudentStatus[]> = {
  INQUIRY: ['APPLICATION_SUBMITTED', 'WITHDRAWN'],
  APPLICATION_SUBMITTED: ['UNDER_REVIEW', 'WITHDRAWN'],
  UNDER_REVIEW: ['ADMITTED', 'WITHDRAWN', 'APPLICATION_SUBMITTED'],
  ADMITTED: ['ACTIVE', 'WITHDRAWN'],
  ACTIVE: ['INACTIVE', 'SUSPENDED', 'COMPLETED', 'WITHDRAWN'],
  INACTIVE: ['ACTIVE', 'WITHDRAWN'],
  SUSPENDED: ['ACTIVE', 'WITHDRAWN'],
  COMPLETED: [],
  WITHDRAWN: [],
};

export const COURSE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];

export const BATCH_STATUSES = ['PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const CLASS_SESSION_STATUSES = ['SCHEDULED', 'CANCELLED', 'COMPLETED'] as const;
export type ClassSessionStatus = (typeof CLASS_SESSION_STATUSES)[number];

export const CLASS_MODES = ['OFFLINE', 'ONLINE', 'HYBRID'] as const;
export type ClassMode = (typeof CLASS_MODES)[number];

export const EMPLOYMENT_STATUSES = ['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const; // ISO weekday: 1 = Monday
