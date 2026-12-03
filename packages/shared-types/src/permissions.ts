/**
 * Central permission catalogue. The backend is the only authority that enforces these;
 * clients use them purely to hide UI that the user cannot use.
 *
 * Format: `<resource>.<action>`.
 */
export const PERMISSIONS = {
  // Users / staff / roles
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  USERS_SUSPEND: 'users.suspend',
  ROLES_READ: 'roles.read',
  ROLES_MANAGE: 'roles.manage',
  STAFF_READ: 'staff.read',
  STAFF_MANAGE: 'staff.manage',

  // Students & admissions
  STUDENTS_READ: 'students.read',
  STUDENTS_CREATE: 'students.create',
  STUDENTS_UPDATE: 'students.update',
  STUDENTS_DEACTIVATE: 'students.deactivate',
  STUDENTS_IMPORT: 'students.import',
  ADMISSIONS_READ: 'admissions.read',
  ADMISSIONS_MANAGE: 'admissions.manage',

  // Teachers
  TEACHERS_READ: 'teachers.read',
  TEACHERS_CREATE: 'teachers.create',
  TEACHERS_UPDATE: 'teachers.update',
  TEACHERS_ASSIGN: 'teachers.assign',

  // Academics
  ACADEMIC_SESSIONS_MANAGE: 'academic_sessions.manage',
  COURSES_READ: 'courses.read',
  COURSES_CREATE: 'courses.create',
  COURSES_UPDATE: 'courses.update',
  COURSES_PUBLISH: 'courses.publish',
  SUBJECTS_READ: 'subjects.read',
  SUBJECTS_MANAGE: 'subjects.manage',
  BATCHES_READ: 'batches.read',
  BATCHES_CREATE: 'batches.create',
  BATCHES_UPDATE: 'batches.update',
  BATCHES_ASSIGN_STUDENTS: 'batches.assign_students',
  CLASSROOMS_MANAGE: 'classrooms.manage',
  TIMETABLE_READ: 'timetable.read',
  TIMETABLE_MANAGE: 'timetable.manage',

  // Teaching (later phases, already reserved so roles are stable)
  LIVE_CLASSES_START: 'live_classes.start',
  MEDIA_UPLOAD: 'media.upload',
  EXAMS_CREATE: 'exams.create',
  ASSIGNMENTS_GRADE: 'assignments.grade',
  ATTENDANCE_MARK: 'attendance.mark',
  ATTENDANCE_CORRECT: 'attendance.correct',

  // Finance
  FEES_READ: 'fees.read',
  FEES_MANAGE: 'fees.manage',
  PAYMENTS_RECORD: 'payments.record',
  PAYMENTS_REFUND: 'payments.refund',

  // Other
  CERTIFICATES_ISSUE: 'certificates.issue',
  REPORTS_READ: 'reports.read',
  NOTIFICATIONS_SEND: 'notifications.send',
  AUDIT_READ: 'audit.read',
  SETTINGS_MANAGE: 'settings.manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS);

/** Built-in system roles. Custom roles may be created in addition to these. */
export const SYSTEM_ROLES = {
  INSTITUTE_OWNER: 'institute_owner',
  SUPER_ADMIN: 'super_admin',
  INSTITUTE_ADMIN: 'institute_admin',
  ACADEMIC_MANAGER: 'academic_manager',
  ADMISSION_STAFF: 'admission_staff',
  ACCOUNTS_STAFF: 'accounts_staff',
  EXAM_CONTROLLER: 'exam_controller',
  TEACHER: 'teacher',
  ASSISTANT_TEACHER: 'assistant_teacher',
  STUDENT: 'student',
  PARENT: 'parent',
  SUPPORT_STAFF: 'support_staff',
} as const;

export type SystemRole = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];

const P = PERMISSIONS;

/**
 * Default permission sets for system roles. Teachers and students get *no* administrative
 * permissions: their access to their own batches/courses/records is enforced by
 * ownership/assignment checks in the services, not by broad permissions.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<SystemRole, Permission[]> = {
  institute_owner: ALL_PERMISSIONS,
  super_admin: ALL_PERMISSIONS,
  institute_admin: ALL_PERMISSIONS.filter((p) => p !== P.ROLES_MANAGE && p !== P.SETTINGS_MANAGE),
  academic_manager: [
    P.STUDENTS_READ,
    P.TEACHERS_READ,
    P.TEACHERS_ASSIGN,
    P.ACADEMIC_SESSIONS_MANAGE,
    P.COURSES_READ,
    P.COURSES_CREATE,
    P.COURSES_UPDATE,
    P.COURSES_PUBLISH,
    P.SUBJECTS_READ,
    P.SUBJECTS_MANAGE,
    P.BATCHES_READ,
    P.BATCHES_CREATE,
    P.BATCHES_UPDATE,
    P.BATCHES_ASSIGN_STUDENTS,
    P.CLASSROOMS_MANAGE,
    P.TIMETABLE_READ,
    P.TIMETABLE_MANAGE,
    P.EXAMS_CREATE,
    P.ATTENDANCE_CORRECT,
    P.REPORTS_READ,
    P.NOTIFICATIONS_SEND,
  ],
  admission_staff: [
    P.STUDENTS_READ,
    P.STUDENTS_CREATE,
    P.STUDENTS_UPDATE,
    P.STUDENTS_IMPORT,
    P.ADMISSIONS_READ,
    P.ADMISSIONS_MANAGE,
    P.COURSES_READ,
    P.BATCHES_READ,
    P.BATCHES_ASSIGN_STUDENTS,
  ],
  accounts_staff: [P.STUDENTS_READ, P.FEES_READ, P.FEES_MANAGE, P.PAYMENTS_RECORD, P.REPORTS_READ],
  exam_controller: [
    P.STUDENTS_READ,
    P.COURSES_READ,
    P.SUBJECTS_READ,
    P.BATCHES_READ,
    P.EXAMS_CREATE,
    P.REPORTS_READ,
  ],
  teacher: [P.COURSES_READ, P.SUBJECTS_READ, P.TIMETABLE_READ],
  assistant_teacher: [P.COURSES_READ, P.SUBJECTS_READ, P.TIMETABLE_READ],
  student: [],
  parent: [],
  support_staff: [P.STUDENTS_READ, P.TEACHERS_READ, P.COURSES_READ, P.BATCHES_READ],
};

export const ROLE_LABELS: Record<SystemRole, string> = {
  institute_owner: 'Institute Owner',
  super_admin: 'Super Administrator',
  institute_admin: 'Institute Administrator',
  academic_manager: 'Academic Manager',
  admission_staff: 'Admission Staff',
  accounts_staff: 'Accounts Staff',
  exam_controller: 'Examination Controller',
  teacher: 'Teacher',
  assistant_teacher: 'Assistant Teacher',
  student: 'Student',
  parent: 'Parent / Guardian',
  support_staff: 'Support Staff',
};

/** Roles whose accounts are "staff" (use the admin dashboard). */
export const STAFF_ROLES: SystemRole[] = [
  'institute_owner',
  'super_admin',
  'institute_admin',
  'academic_manager',
  'admission_staff',
  'accounts_staff',
  'exam_controller',
  'support_staff',
];

/** Roles that require MFA once enrolment is available. */
export const MFA_REQUIRED_ROLES: SystemRole[] = [
  'institute_owner',
  'super_admin',
  'institute_admin',
];
