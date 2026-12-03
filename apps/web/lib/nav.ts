import { PERMISSIONS, type AuthUser, type Permission } from '@cip/shared-types';

export interface NavItem {
  href: string;
  label: string;
  /** Shown if the user has ANY of these permissions. */
  anyOf?: Permission[];
  /** Shown only for these account types. */
  types?: AuthUser['type'][];
  /** Also shown to these account types even without the permissions (e.g. teachers by assignment). */
  alsoTypes?: AuthUser['type'][];
}

/**
 * Navigation is a UX convenience only: every endpoint behind these links is independently
 * authorised by the API.
 */
export const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/my/courses', label: 'My courses', types: ['STUDENT', 'TEACHER'] },
  { href: '/my/timetable', label: 'My timetable', types: ['STUDENT', 'TEACHER'] },
  { href: '/my/batches', label: 'My batches', types: ['STUDENT', 'TEACHER'] },
  { href: '/my/assignments', label: 'Assignments', types: ['STUDENT'] },
  { href: '/my/exams', label: 'Exams', types: ['STUDENT'] },
  { href: '/my/attendance', label: 'My attendance', types: ['STUDENT'] },
  { href: '/my/fees', label: 'Fees', types: ['STUDENT'] },
  {
    href: '/attendance',
    label: 'Attendance',
    anyOf: [PERMISSIONS.ATTENDANCE_MARK, PERMISSIONS.ATTENDANCE_CORRECT],
    alsoTypes: ['TEACHER'],
  },
  {
    href: '/assignments',
    label: 'Assignments',
    anyOf: [PERMISSIONS.ASSIGNMENTS_GRADE],
    alsoTypes: ['TEACHER'],
  },
  { href: '/exams', label: 'Exams', anyOf: [PERMISSIONS.EXAMS_CREATE], alsoTypes: ['TEACHER'] },
  {
    href: '/media',
    label: 'Media library',
    anyOf: [PERMISSIONS.MEDIA_UPLOAD],
    alsoTypes: ['TEACHER'],
  },
  { href: '/students', label: 'Students', anyOf: [PERMISSIONS.STUDENTS_READ], types: ['STAFF'] },
  { href: '/teachers', label: 'Teachers', anyOf: [PERMISSIONS.TEACHERS_READ], types: ['STAFF'] },
  {
    href: '/courses',
    label: 'Courses',
    anyOf: [PERMISSIONS.COURSES_CREATE, PERMISSIONS.COURSES_UPDATE],
    types: ['STAFF'],
  },
  { href: '/subjects', label: 'Subjects', anyOf: [PERMISSIONS.SUBJECTS_MANAGE], types: ['STAFF'] },
  { href: '/batches', label: 'Batches', anyOf: [PERMISSIONS.BATCHES_READ], types: ['STAFF'] },
  {
    href: '/timetable',
    label: 'Timetable',
    anyOf: [PERMISSIONS.TIMETABLE_MANAGE],
    types: ['STAFF'],
  },
  { href: '/fees', label: 'Fees & payments', anyOf: [PERMISSIONS.FEES_READ], types: ['STAFF'] },
  { href: '/staff', label: 'Staff', anyOf: [PERMISSIONS.STAFF_READ] },
  { href: '/roles', label: 'Roles & permissions', anyOf: [PERMISSIONS.ROLES_READ] },
  { href: '/audit', label: 'Audit log', anyOf: [PERMISSIONS.AUDIT_READ] },
  {
    href: '/settings',
    label: 'Institute settings',
    anyOf: [
      PERMISSIONS.SETTINGS_MANAGE,
      PERMISSIONS.CLASSROOMS_MANAGE,
      PERMISSIONS.ACADEMIC_SESSIONS_MANAGE,
    ],
  },
  { href: '/account', label: 'My account' },
];

export function navFor(user: Pick<AuthUser, 'type' | 'permissions'>): NavItem[] {
  return NAV.filter(
    (item) =>
      item.alsoTypes?.includes(user.type) ||
      ((!item.types || item.types.includes(user.type)) &&
        (!item.anyOf || item.anyOf.some((p) => user.permissions.includes(p)))),
  );
}

export const can = (user: Pick<AuthUser, 'permissions'> | null | undefined, p: Permission) =>
  Boolean(user?.permissions.includes(p));
