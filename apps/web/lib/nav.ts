import { PERMISSIONS, type AuthUser, type Permission } from '@cip/shared-types';
import type { IconName } from '@/components/icons';

export type NavGroup =
  'Overview' | 'My space' | 'Teaching' | 'Academics' | 'Insights' | 'Administration' | 'Account';

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Sidebar section. */
  group: NavGroup;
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
  { href: '/dashboard', label: 'Dashboard', icon: 'home', group: 'Overview' },
  {
    href: '/my/courses',
    label: 'My courses',
    icon: 'book',
    group: 'My space',
    types: ['STUDENT', 'TEACHER'],
  },
  {
    href: '/ai',
    label: 'AI assistant',
    icon: 'sparkles',
    group: 'My space',
    types: ['STUDENT', 'TEACHER'],
  },
  {
    href: '/my/timetable',
    label: 'My timetable',
    icon: 'calendar',
    group: 'My space',
    types: ['STUDENT', 'TEACHER'],
  },
  {
    href: '/recordings',
    label: 'Class recordings',
    icon: 'play',
    group: 'My space',
    anyOf: [PERMISSIONS.LIVE_CLASSES_START],
    alsoTypes: ['STUDENT', 'TEACHER'],
  },
  {
    href: '/my/batches',
    label: 'My batches',
    icon: 'layers',
    group: 'My space',
    types: ['STUDENT', 'TEACHER'],
  },
  {
    href: '/my/assignments',
    label: 'Assignments',
    icon: 'pencil',
    group: 'My space',
    types: ['STUDENT'],
  },
  { href: '/my/exams', label: 'Exams', icon: 'clipboard', group: 'My space', types: ['STUDENT'] },
  {
    href: '/my/attendance',
    label: 'My attendance',
    icon: 'checkCircle',
    group: 'My space',
    types: ['STUDENT'],
  },
  { href: '/my/fees', label: 'Fees', icon: 'wallet', group: 'My space', types: ['STUDENT'] },
  {
    href: '/attendance',
    label: 'Attendance',
    icon: 'checkCircle',
    group: 'Teaching',
    anyOf: [PERMISSIONS.ATTENDANCE_MARK, PERMISSIONS.ATTENDANCE_CORRECT],
    alsoTypes: ['TEACHER'],
  },
  {
    href: '/assignments',
    label: 'Assignments',
    icon: 'pencil',
    group: 'Teaching',
    anyOf: [PERMISSIONS.ASSIGNMENTS_GRADE],
    alsoTypes: ['TEACHER'],
  },
  {
    href: '/exams',
    label: 'Exams',
    icon: 'clipboard',
    group: 'Teaching',
    anyOf: [PERMISSIONS.EXAMS_CREATE],
    alsoTypes: ['TEACHER'],
  },
  {
    href: '/media',
    label: 'Media library',
    icon: 'video',
    group: 'Teaching',
    anyOf: [PERMISSIONS.MEDIA_UPLOAD],
    alsoTypes: ['TEACHER'],
  },
  {
    href: '/students',
    label: 'Students',
    icon: 'graduation',
    group: 'Academics',
    anyOf: [PERMISSIONS.STUDENTS_READ],
    types: ['STAFF'],
  },
  {
    href: '/teachers',
    label: 'Teachers',
    icon: 'presentation',
    group: 'Academics',
    anyOf: [PERMISSIONS.TEACHERS_READ],
    types: ['STAFF'],
  },
  {
    href: '/courses',
    label: 'Courses',
    icon: 'book',
    group: 'Academics',
    anyOf: [PERMISSIONS.COURSES_CREATE, PERMISSIONS.COURSES_UPDATE],
    types: ['STAFF'],
  },
  {
    href: '/subjects',
    label: 'Subjects',
    icon: 'tag',
    group: 'Academics',
    anyOf: [PERMISSIONS.SUBJECTS_MANAGE],
    types: ['STAFF'],
  },
  {
    href: '/batches',
    label: 'Batches',
    icon: 'layers',
    group: 'Academics',
    anyOf: [PERMISSIONS.BATCHES_READ],
    types: ['STAFF'],
  },
  {
    href: '/timetable',
    label: 'Timetable',
    icon: 'calendar',
    group: 'Academics',
    anyOf: [PERMISSIONS.TIMETABLE_MANAGE],
    types: ['STAFF'],
  },
  {
    href: '/fees',
    label: 'Fees & payments',
    icon: 'wallet',
    group: 'Insights',
    anyOf: [PERMISSIONS.FEES_READ],
    types: ['STAFF'],
  },
  {
    href: '/analytics',
    label: 'Analytics',
    icon: 'chart',
    group: 'Insights',
    anyOf: [PERMISSIONS.REPORTS_READ],
    alsoTypes: ['TEACHER', 'STUDENT'],
  },
  {
    href: '/staff',
    label: 'Staff',
    icon: 'idCard',
    group: 'Administration',
    anyOf: [PERMISSIONS.STAFF_READ],
  },
  {
    href: '/roles',
    label: 'Roles & permissions',
    icon: 'shield',
    group: 'Administration',
    anyOf: [PERMISSIONS.ROLES_READ],
  },
  {
    href: '/audit',
    label: 'Audit log',
    icon: 'scroll',
    group: 'Administration',
    anyOf: [PERMISSIONS.AUDIT_READ],
  },
  {
    href: '/settings',
    label: 'Institute settings',
    icon: 'settings',
    group: 'Administration',
    anyOf: [
      PERMISSIONS.SETTINGS_MANAGE,
      PERMISSIONS.CLASSROOMS_MANAGE,
      PERMISSIONS.ACADEMIC_SESSIONS_MANAGE,
    ],
  },
  { href: '/account', label: 'My account', icon: 'user', group: 'Account' },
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
