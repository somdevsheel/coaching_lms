import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PERMISSIONS, type Permission } from '@cip/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from './decorators';

/**
 * Record-level access checks (IDOR protection). Broad permissions grant institute-wide access;
 * otherwise teachers are limited to batches they are assigned to and students to their own data.
 */
@Injectable()
export class ScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async teacherId(user: AuthenticatedUser): Promise<string | null> {
    if (user.type !== 'TEACHER') return null;
    const t = await this.prisma.teacher.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    return t?.id ?? null;
  }

  async studentId(user: AuthenticatedUser): Promise<string | null> {
    if (user.type !== 'STUDENT') return null;
    const s = await this.prisma.student.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    return s?.id ?? null;
  }

  async requireTeacherId(user: AuthenticatedUser): Promise<string> {
    const id = await this.teacherId(user);
    if (!id) throw new ForbiddenException('Teacher profile not found for this account');
    return id;
  }

  async requireStudentId(user: AuthenticatedUser): Promise<string> {
    const id = await this.studentId(user);
    if (!id) throw new ForbiddenException('Student profile not found for this account');
    return id;
  }

  /** Can the user see this batch (and its roster)? Returns the access kind. */
  async assertBatchAccess(
    user: AuthenticatedUser,
    batchId: string,
    opts: { roster?: boolean } = {},
  ): Promise<'staff' | 'teacher' | 'student'> {
    const batch = await this.prisma.batch.findUnique({
      where: { id: batchId },
      select: { id: true },
    });
    if (!batch) throw new NotFoundException('Batch not found');
    const needed = opts.roster ? PERMISSIONS.STUDENTS_READ : PERMISSIONS.BATCHES_READ;
    if (user.permissions.has(needed)) return 'staff';

    const teacherId = await this.teacherId(user);
    if (teacherId) {
      const assigned = await this.prisma.batchTeacher.findFirst({
        where: { batchId, teacherId },
        select: { id: true },
      });
      if (assigned) return 'teacher';
    }
    if (!opts.roster) {
      const studentId = await this.studentId(user);
      if (studentId) {
        const member = await this.prisma.batchStudent.findFirst({
          where: { batchId, studentId, leftAt: null },
        });
        if (member) return 'student';
      }
    }
    // 404 rather than 403 so that batch ids cannot be probed.
    throw new NotFoundException('Batch not found');
  }

  /**
   * For teaching actions (attendance, assignments, exams): staff holding `staffPermission` act
   * institute-wide; teachers only on batches they are assigned to. Others get 404.
   */
  async assertTeachesBatch(
    user: AuthenticatedUser,
    batchId: string,
    staffPermission: Permission,
  ): Promise<'staff' | 'teacher'> {
    const batch = await this.prisma.batch.findUnique({
      where: { id: batchId },
      select: { id: true },
    });
    if (!batch) throw new NotFoundException('Batch not found');
    if (user.permissions.has(staffPermission)) return 'staff';
    const teacherId = await this.teacherId(user);
    if (teacherId) {
      const assigned = await this.prisma.batchTeacher.findFirst({
        where: { batchId, teacherId },
        select: { id: true },
      });
      if (assigned) return 'teacher';
    }
    throw new NotFoundException('Batch not found');
  }

  /** Student id if the user is an active member of the batch, else null. */
  async studentInBatch(user: AuthenticatedUser, batchId: string): Promise<string | null> {
    const studentId = await this.studentId(user);
    if (!studentId) return null;
    const member = await this.prisma.batchStudent.findFirst({
      where: { batchId, studentId, leftAt: null },
      select: { studentId: true },
    });
    return member ? studentId : null;
  }

  /** Can the user see this student's record? */
  async assertStudentAccess(user: AuthenticatedUser, studentId: string): Promise<void> {
    if (user.permissions.has(PERMISSIONS.STUDENTS_READ)) return;
    const ownId = await this.studentId(user);
    if (ownId === studentId) return;
    const teacherId = await this.teacherId(user);
    if (teacherId) {
      const shared = await this.prisma.batchStudent.findFirst({
        where: { studentId, leftAt: null, batch: { teachers: { some: { teacherId } } } },
        select: { batchId: true },
      });
      if (shared) return;
    }
    throw new NotFoundException('Student not found');
  }
}
