import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS } from '@cip/shared-types';
import { navFor } from '@/lib/nav';

const hrefs = (
  type: 'STUDENT' | 'TEACHER' | 'STAFF',
  role: keyof typeof DEFAULT_ROLE_PERMISSIONS,
) => navFor({ type, permissions: DEFAULT_ROLE_PERMISSIONS[role] }).map((i) => i.href);

describe('role-based navigation', () => {
  it('students see only learning pages', () => {
    expect(hrefs('STUDENT', 'student')).toEqual([
      '/dashboard',
      '/my/courses',
      '/ai',
      '/my/timetable',
      '/recordings',
      '/my/batches',
      '/my/assignments',
      '/my/exams',
      '/my/attendance',
      '/my/fees',
      '/analytics',
      '/account',
    ]);
  });
  it('teachers see their teaching pages and no admin pages', () => {
    const nav = hrefs('TEACHER', 'teacher');
    expect(nav).toContain('/my/batches');
    for (const p of [
      '/my/courses',
      '/attendance',
      '/assignments',
      '/exams',
      '/media',
      '/ai',
      '/analytics',
      '/recordings',
    ])
      expect(nav).toContain(p);
    expect(nav).not.toContain('/my/exams');
    expect(nav).not.toContain('/students');
    expect(nav).not.toContain('/staff');
    expect(nav).not.toContain('/audit');
  });
  it('accounts staff do not see academic administration', () => {
    const nav = hrefs('STAFF', 'accounts_staff');
    expect(nav).toContain('/students');
    expect(nav).toContain('/fees');
    expect(nav).not.toContain('/courses');
    expect(nav).not.toContain('/timetable');
    expect(nav).not.toContain('/roles');
    expect(nav).not.toContain('/exams');
    expect(nav).not.toContain('/attendance');
  });
  it('the owner sees every administrative page', () => {
    const nav = hrefs('STAFF', 'institute_owner');
    for (const p of [
      '/students',
      '/teachers',
      '/courses',
      '/batches',
      '/timetable',
      '/staff',
      '/roles',
      '/audit',
      '/settings',
    ])
      expect(nav).toContain(p);
    expect(nav).not.toContain('/my/timetable');
  });
});
