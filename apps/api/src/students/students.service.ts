import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StudentStatus } from '@prisma/client';
import { STUDENT_STATUS_TRANSITIONS } from '@cip/shared-types';
import { createStudentSchema, guardianSchema, z, type CreateStudentInput } from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AccountsService } from '../users/accounts.service';
import { AuthService, studentCode } from '../auth/auth.service';
import { BatchesService } from '../academics/batches';
import { orderBy, pageArgs, paginated } from '../common/util/pagination';
import { parseCsv } from './csv';

export const studentListInclude = {
  user: {
    select: {
      id: true,
      email: true,
      phone: true,
      status: true,
      profile: { select: { firstName: true, lastName: true, dateOfBirth: true } },
    },
  },
  batches: {
    where: { leftAt: null },
    select: { batch: { select: { id: true, code: true, name: true } } },
  },
} satisfies Prisma.StudentInclude;

const studentDetailInclude = {
  user: {
    select: {
      id: true,
      email: true,
      phone: true,
      status: true,
      emailVerifiedAt: true,
      lastLoginAt: true,
      profile: true,
    },
  },
  guardians: true,
  admissions: {
    orderBy: { appliedAt: 'desc' },
    include: {
      course: { select: { id: true, code: true, title: true } },
      batch: { select: { id: true, code: true, name: true } },
    },
  },
  enrollments: { include: { course: { select: { id: true, code: true, title: true } } } },
  batches: {
    where: { leftAt: null },
    include: { batch: { select: { id: true, code: true, name: true, courseId: true } } },
  },
} satisfies Prisma.StudentInclude;

export function applicationNo(seq: number): string {
  return `ADM${new Date().getFullYear()}${String(seq).padStart(6, '0')}`;
}

/** CSV columns accepted by the bulk import. */
export const CSV_COLUMNS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'dateOfBirth',
  'gender',
  'guardianName',
  'guardianRelation',
  'guardianPhone',
  'courseCode',
  'batchCode',
  'status',
] as const;

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly auth: AuthService,
    private readonly batches: BatchesService,
  ) {}

  async list(q: {
    page: number;
    pageSize: number;
    search?: string;
    sortBy?: string;
    sortOrder: 'asc' | 'desc';
    status?: StudentStatus;
    batchId?: string;
    courseId?: string;
  }) {
    const where: Prisma.StudentWhereInput = {
      deletedAt: null,
      status: q.status,
      ...(q.batchId ? { batches: { some: { batchId: q.batchId, leftAt: null } } } : {}),
      ...(q.courseId ? { enrollments: { some: { courseId: q.courseId, status: 'ACTIVE' } } } : {}),
      ...(q.search
        ? {
            OR: [
              { studentCode: { contains: q.search, mode: 'insensitive' } },
              { user: { email: { contains: q.search, mode: 'insensitive' } } },
              { user: { phone: { contains: q.search } } },
              { user: { profile: { firstName: { contains: q.search, mode: 'insensitive' } } } },
              { user: { profile: { lastName: { contains: q.search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.student.findMany({
        where,
        ...pageArgs(q),
        orderBy: orderBy(
          ['createdAt', 'studentCode', 'admissionDate'] as const,
          q.sortBy,
          q.sortOrder,
          'createdAt',
        ),
        include: studentListInclude,
      }),
      this.prisma.student.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const s = await this.prisma.student.findFirst({
      where: { id, deletedAt: null },
      include: studentDetailInclude,
    });
    if (!s) throw new NotFoundException('Student not found');
    return s;
  }

  async create(input: CreateStudentInput, actorId: string, opts: { sendInvite?: boolean } = {}) {
    const student = await this.prisma.$transaction(async (tx) => {
      const created = await this.createInTx(tx, input, actorId);
      if (input.batchId && (input.status === 'ADMITTED' || input.status === 'ACTIVE')) {
        await this.batches.addStudents(input.batchId, [created.id], tx);
      }
      return created;
    });
    if (opts.sendInvite !== false) await this.auth.sendPasswordLink(student.user, 'invite');
    return this.get(student.id);
  }

  private async createInTx(
    tx: Prisma.TransactionClient,
    input: CreateStudentInput,
    actorId: string,
  ) {
    if (input.courseId) {
      const course = await tx.course.findFirst({ where: { id: input.courseId, deletedAt: null } });
      if (!course) throw new NotFoundException('Course not found');
    }
    if (input.batchId) {
      const batch = await tx.batch.findUnique({ where: { id: input.batchId } });
      if (!batch) throw new NotFoundException('Batch not found');
      if (input.courseId && batch.courseId !== input.courseId)
        throw new BadRequestException('Batch does not belong to the selected course');
    }
    const user = await this.accounts.createAccount(tx, {
      type: 'STUDENT',
      email: input.email,
      phone: input.phone,
      firstName: input.firstName,
      lastName: input.lastName,
      dateOfBirth: input.dateOfBirth,
      gender: input.gender,
      roleKeys: ['student'],
      assignedById: actorId,
    });
    if (input.address) {
      await tx.userProfile.update({
        where: { userId: user.id },
        data: {
          addressLine1: input.address.line1,
          addressLine2: input.address.line2,
          city: input.address.city,
          state: input.address.state,
          postalCode: input.address.postalCode,
          country: input.address.country,
        },
      });
    }
    const admitted = input.status === 'ADMITTED' || input.status === 'ACTIVE';
    const student = await tx.student.create({
      data: {
        userId: user.id,
        studentCode: studentCode(await this.prisma.nextSequence(tx, 'student_code_seq')),
        status: input.status,
        admissionDate: admitted ? new Date() : null,
        previousSchool: input.previousSchool,
        highestQualification: input.highestQualification,
        guardians: { create: input.guardians },
        admissions: {
          create: {
            applicationNo: applicationNo(await this.prisma.nextSequence(tx, 'admission_no_seq')),
            courseId: input.courseId,
            batchId: input.batchId,
            createdById: actorId,
            ...(admitted ? { decidedAt: new Date(), decidedById: actorId } : {}),
          },
        },
        statusHistory: {
          create: { toStatus: input.status, changedById: actorId, reason: 'Admission created' },
        },
        ...(input.notes ? { notes: { create: { body: input.notes, authorId: actorId } } } : {}),
      },
      include: { user: true },
    });
    await this.audit.log(
      {
        action: 'student.created',
        entityType: 'student',
        entityId: student.id,
        after: { ...input, studentCode: student.studentCode },
      },
      tx,
    );
    return student;
  }

  async update(
    id: string,
    input: Record<string, unknown> & {
      address?: {
        line1: string;
        line2?: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
      };
    },
  ) {
    const before = await this.get(id);
    const {
      firstName,
      lastName,
      dateOfBirth,
      gender,
      address,
      previousSchool,
      highestQualification,
    } = input as {
      firstName?: string;
      lastName?: string;
      dateOfBirth?: string;
      gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED';
      address?: {
        line1: string;
        line2?: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
      };
      previousSchool?: string;
      highestQualification?: string;
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.userProfile.update({
        where: { userId: before.userId },
        data: {
          firstName,
          lastName,
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
          gender,
          ...(address
            ? {
                addressLine1: address.line1,
                addressLine2: address.line2 ?? null,
                city: address.city,
                state: address.state,
                postalCode: address.postalCode,
                country: address.country,
              }
            : {}),
        },
      });
      await tx.student.update({ where: { id }, data: { previousSchool, highestQualification } });
      await this.audit.log(
        {
          action: 'student.updated',
          entityType: 'student',
          entityId: id,
          before: { profile: before.user.profile },
          after: input,
        },
        tx,
      );
    });
    return this.get(id);
  }

  async changeStatus(id: string, to: StudentStatus, actorId: string, reason?: string) {
    const student = await this.get(id);
    const allowed = STUDENT_STATUS_TRANSITIONS[student.status];
    if (!allowed.includes(to)) {
      throw new BadRequestException(
        `Cannot change status from ${student.status} to ${to}. Allowed: ${allowed.join(', ') || 'none'}`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.student.update({
        where: { id },
        data: {
          status: to,
          ...(to === 'ADMITTED' && !student.admissionDate ? { admissionDate: new Date() } : {}),
        },
      });
      await tx.studentStatusHistory.create({
        data: {
          studentId: id,
          fromStatus: student.status,
          toStatus: to,
          reason,
          changedById: actorId,
        },
      });
      if (to === 'ADMITTED') {
        await tx.studentAdmission.updateMany({
          where: { studentId: id, decidedAt: null },
          data: { decidedAt: new Date(), decidedById: actorId },
        });
      }
      if (to === 'WITHDRAWN' || to === 'COMPLETED') {
        await tx.batchStudent.updateMany({
          where: { studentId: id, leftAt: null },
          data: { leftAt: new Date() },
        });
        await tx.studentEnrollment.updateMany({
          where: { studentId: id, status: 'ACTIVE' },
          data: { status: to === 'COMPLETED' ? 'COMPLETED' : 'CANCELLED', endedAt: new Date() },
        });
      }
      await this.audit.log(
        {
          action: 'student.status_changed',
          entityType: 'student',
          entityId: id,
          before: { status: student.status },
          after: { status: to, reason },
        },
        tx,
      );
    });
    return this.get(id);
  }

  statusHistory(id: string) {
    return this.prisma.studentStatusHistory.findMany({
      where: { studentId: id },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addGuardian(studentId: string, input: z.infer<typeof guardianSchema>) {
    await this.get(studentId);
    const g = await this.prisma.studentGuardian.create({ data: { studentId, ...input } });
    await this.audit.log({
      action: 'student.guardian_added',
      entityType: 'student',
      entityId: studentId,
      after: input,
    });
    return g;
  }

  async removeGuardian(studentId: string, guardianId: string) {
    const res = await this.prisma.studentGuardian.deleteMany({
      where: { id: guardianId, studentId },
    });
    if (!res.count) throw new NotFoundException('Guardian not found');
    await this.audit.log({
      action: 'student.guardian_removed',
      entityType: 'student',
      entityId: studentId,
      after: { guardianId },
    });
  }

  async addNote(studentId: string, body: string, authorId: string) {
    await this.get(studentId);
    return this.prisma.studentNote.create({ data: { studentId, body, authorId } });
  }

  notes(studentId: string) {
    return this.prisma.studentNote.findMany({
      where: { studentId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /** Data for printing a student ID card (rendering is done client-side). */
  async idCard(id: string) {
    const s = await this.get(id);
    const institute = await this.prisma.instituteProfile.findUnique({ where: { id: 1 } });
    return {
      institute: institute
        ? { name: institute.name, phone: institute.phone, address: institute.address }
        : null,
      studentCode: s.studentCode,
      name: `${s.user.profile?.firstName ?? ''} ${s.user.profile?.lastName ?? ''}`.trim(),
      dateOfBirth: s.user.profile?.dateOfBirth,
      batches: s.batches.map((b) => b.batch.name),
      emergencyContact: s.guardians.find((g) => g.isEmergencyContact) ?? s.guardians[0] ?? null,
      status: s.status,
    };
  }

  /**
   * CSV import. Validates every row first; if any row is invalid nothing is written. On success
   * all rows are created in one transaction, then invitations are sent.
   */
  async importCsv(csv: string, actorId: string, dryRun: boolean) {
    const parsed = parseCsv(csv);
    const errors: { row: number; message: string }[] = parsed.errors.map((m) => ({
      row: 0,
      message: m,
    }));
    const missing = ['firstName', 'lastName'].filter((c) => !parsed.headers.includes(c));
    if (missing.length)
      errors.push({ row: 1, message: `Missing required columns: ${missing.join(', ')}` });
    const unknown = parsed.headers.filter((h) => !(CSV_COLUMNS as readonly string[]).includes(h));
    if (unknown.length) errors.push({ row: 1, message: `Unknown columns: ${unknown.join(', ')}` });
    if (parsed.rows.length > 1000) errors.push({ row: 0, message: 'At most 1000 rows per import' });
    if (errors.length) return { created: 0, valid: false, errors };

    const courseCodes = [...new Set(parsed.rows.map((r) => r.courseCode).filter(Boolean))];
    const batchCodes = [...new Set(parsed.rows.map((r) => r.batchCode).filter(Boolean))];
    const courses = new Map(
      (
        await this.prisma.course.findMany({
          where: { code: { in: courseCodes.map((c) => c.toUpperCase()) }, deletedAt: null },
        })
      ).map((c) => [c.code, c]),
    );
    const batchesByCode = new Map(
      (
        await this.prisma.batch.findMany({
          where: { code: { in: batchCodes.map((c) => c.toUpperCase()) } },
        })
      ).map((b) => [b.code, b]),
    );

    const inputs: CreateStudentInput[] = [];
    const seenEmails = new Set<string>();
    const seenPhones = new Set<string>();
    parsed.rows.forEach((r, i) => {
      const rowNo = i + 2;
      const course = r.courseCode ? courses.get(r.courseCode.toUpperCase()) : undefined;
      const batch = r.batchCode ? batchesByCode.get(r.batchCode.toUpperCase()) : undefined;
      if (r.courseCode && !course)
        errors.push({ row: rowNo, message: `Unknown course code ${r.courseCode}` });
      if (r.batchCode && !batch)
        errors.push({ row: rowNo, message: `Unknown batch code ${r.batchCode}` });
      const candidate = {
        firstName: r.firstName,
        lastName: r.lastName,
        email: r.email || undefined,
        phone: r.phone || undefined,
        dateOfBirth: r.dateOfBirth || undefined,
        gender: r.gender ? r.gender.toUpperCase() : undefined,
        guardians: r.guardianName
          ? [
              {
                name: r.guardianName,
                relation: r.guardianRelation || 'Guardian',
                phone: r.guardianPhone,
                isEmergencyContact: true,
              },
            ]
          : [],
        courseId: course?.id ?? batch?.courseId,
        batchId: batch?.id,
        status: r.status ? r.status.toUpperCase() : 'ADMITTED',
      };
      const res = createStudentSchema.safeParse(candidate);
      if (!res.success) {
        res.error.issues.forEach((iss) =>
          errors.push({ row: rowNo, message: `${iss.path.join('.')}: ${iss.message}` }),
        );
        return;
      }
      if (res.data.email) {
        if (seenEmails.has(res.data.email))
          errors.push({ row: rowNo, message: `Duplicate email ${res.data.email} in file` });
        seenEmails.add(res.data.email);
      }
      if (res.data.phone) {
        if (seenPhones.has(res.data.phone))
          errors.push({ row: rowNo, message: `Duplicate phone ${res.data.phone} in file` });
        seenPhones.add(res.data.phone);
      }
      inputs.push(res.data);
    });

    const existing = await this.prisma.user.findMany({
      where: { OR: [{ email: { in: [...seenEmails] } }, { phone: { in: [...seenPhones] } }] },
      select: { email: true, phone: true },
    });
    for (const e of existing)
      errors.push({ row: 0, message: `Already registered: ${e.email ?? e.phone}` });

    if (errors.length) return { created: 0, valid: false, errors };
    if (dryRun) return { created: 0, valid: true, rows: inputs.length, errors: [] };

    // All rows, including batch placement with capacity checks, succeed or fail together.
    const created = await this.prisma.$transaction(
      async (tx) => {
        const out: Awaited<ReturnType<StudentsService['createInTx']>>[] = [];
        for (const input of inputs) out.push(await this.createInTx(tx, input, actorId));
        const byBatch = new Map<string, string[]>();
        inputs.forEach((input, i) => {
          if (input.batchId && (input.status === 'ADMITTED' || input.status === 'ACTIVE')) {
            byBatch.set(input.batchId, [...(byBatch.get(input.batchId) ?? []), out[i].id]);
          }
        });
        for (const [batchId, ids] of byBatch) await this.batches.addStudents(batchId, ids, tx);
        return out;
      },
      { timeout: 120_000 },
    );
    for (const s of created) await this.auth.sendPasswordLink(s.user, 'invite');
    await this.audit.log({
      action: 'student.imported',
      entityType: 'student',
      after: { count: created.length },
    });
    return { created: created.length, valid: true, errors: [] };
  }
}
