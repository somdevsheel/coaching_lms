import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import {
  assignmentListQuerySchema,
  createAssignmentSchema,
  gradeSubmissionSchema,
  submitAssignmentSchema,
  updateAssignmentSchema,
  z,
  type CreateAssignmentInput,
} from '@cip/validation';
import { Inbox } from '../notifications/inbox';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import { AllowUserTypes, AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { MediaService, mediaDto, type UploadedTmpFile } from '../media/media.service';
import { FileUpload } from '../media/upload';

const submissionInclude = {
  attachments: {
    select: { media: { select: { id: true, originalName: true, mimeType: true, kind: true } } },
  },
} satisfies Prisma.AssignmentSubmissionInclude;

const STAFF = PERMISSIONS.ASSIGNMENTS_GRADE;

const listInclude = {
  batch: { select: { id: true, code: true, name: true } },
  subject: { select: { id: true, code: true, name: true } },
  _count: { select: { submissions: true } },
} satisfies Prisma.AssignmentInclude;

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly media: MediaService,
    private readonly inbox: Inbox,
  ) {}

  private async load(id: string) {
    const a = await this.prisma.assignment.findUnique({ where: { id }, include: listInclude });
    if (!a) throw new NotFoundException('Assignment not found');
    return a;
  }

  /** Teacher/staff view of an assignment, or 404. */
  private async loadForTeacher(user: AuthenticatedUser, id: string) {
    const a = await this.load(id);
    await this.scope.assertTeachesBatch(user, a.batchId, STAFF);
    return a;
  }

  private async assertSubjectInCourse(batchId: string, subjectId?: string | null) {
    if (!subjectId) return;
    const ok = await this.prisma.courseSubject.findFirst({
      where: { subjectId, course: { batches: { some: { id: batchId } } } },
    });
    if (!ok) throw new BadRequestException("Subject is not part of this batch's course");
  }

  async create(user: AuthenticatedUser, input: CreateAssignmentInput) {
    await this.scope.assertTeachesBatch(user, input.batchId, STAFF);
    await this.assertSubjectInCourse(input.batchId, input.subjectId);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assignment.create({
        data: { ...input, dueAt: new Date(input.dueAt), createdById: user.id },
        include: listInclude,
      });
      await this.audit.log(
        {
          action: 'assignment.created',
          entityType: 'assignment',
          entityId: a.id,
          after: { title: a.title, batchId: a.batchId },
        },
        tx,
      );
      return a;
    });
  }

  async update(user: AuthenticatedUser, id: string, input: z.infer<typeof updateAssignmentSchema>) {
    const a = await this.loadForTeacher(user, id);
    if (a.status === 'CLOSED') throw new ConflictException('Closed assignments cannot be edited');
    if (input.maxMarks !== undefined && a._count.submissions > 0 && input.maxMarks !== a.maxMarks) {
      const graded = await this.prisma.assignmentSubmission.count({
        where: { assignmentId: id, marks: { gt: input.maxMarks } },
      });
      if (graded)
        throw new ConflictException(
          'Some submissions already have more marks than the new maximum',
        );
    }
    await this.assertSubjectInCourse(a.batchId, input.subjectId);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assignment.update({
        where: { id },
        data: { ...input, dueAt: input.dueAt ? new Date(input.dueAt) : undefined },
        include: listInclude,
      });
      await this.audit.log(
        { action: 'assignment.updated', entityType: 'assignment', entityId: id, after: input },
        tx,
      );
      return updated;
    });
  }

  async setStatus(user: AuthenticatedUser, id: string, status: 'PUBLISHED' | 'CLOSED') {
    const a = await this.loadForTeacher(user, id);
    const allowed = status === 'PUBLISHED' ? a.status === 'DRAFT' : a.status === 'PUBLISHED';
    if (!allowed) throw new ConflictException(`Cannot change status from ${a.status} to ${status}`);
    const updated = await this.prisma.$transaction(async (tx) => {
      const out = await tx.assignment.update({
        where: { id },
        data: { status, publishedAt: status === 'PUBLISHED' ? new Date() : undefined },
        include: listInclude,
      });
      await this.audit.log(
        { action: `assignment.${status.toLowerCase()}`, entityType: 'assignment', entityId: id },
        tx,
      );
      return out;
    });
    if (status === 'PUBLISHED')
      await this.inbox.notify(await this.inbox.batchStudentUserIds(a.batchId), {
        title: `New assignment: ${a.title}`,
        body: `Due ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(a.dueAt)}.`,
        link: '/my/assignments',
      });
    return updated;
  }

  /** Teachers see assignments of their batches; staff with the grading permission see all. */
  async list(user: AuthenticatedUser, q: z.infer<typeof assignmentListQuerySchema>) {
    const where: Prisma.AssignmentWhereInput = { status: q.status };
    if (q.batchId) {
      await this.scope.assertTeachesBatch(user, q.batchId, STAFF);
      where.batchId = q.batchId;
    } else if (!user.permissions.has(STAFF)) {
      const teacherId = await this.scope.requireTeacherId(user);
      where.batch = { teachers: { some: { teacherId } } };
    }
    return this.prisma.assignment.findMany({
      where,
      include: listInclude,
      orderBy: { dueAt: 'desc' },
      take: 200,
    });
  }

  async get(user: AuthenticatedUser, id: string) {
    const a = await this.load(id);
    const studentId = await this.scope.studentInBatch(user, a.batchId);
    if (studentId) {
      if (a.status === 'DRAFT') throw new NotFoundException('Assignment not found');
      const submission = await this.prisma.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId: id, studentId } },
        include: submissionInclude,
      });
      return { ...a, mySubmission: submission };
    }
    await this.scope.assertTeachesBatch(user, a.batchId, STAFF);
    return a;
  }

  async mine(user: AuthenticatedUser) {
    const studentId = await this.scope.requireStudentId(user);
    const items = await this.prisma.assignment.findMany({
      where: {
        status: { not: 'DRAFT' },
        batch: { students: { some: { studentId, leftAt: null } } },
      },
      include: {
        batch: { select: { id: true, code: true, name: true } },
        subject: { select: { id: true, code: true, name: true } },
        submissions: { where: { studentId }, include: submissionInclude },
      },
      orderBy: { dueAt: 'asc' },
      take: 300,
    });
    return items.map(({ submissions, ...a }) => ({ ...a, mySubmission: submissions[0] ?? null }));
  }

  /** Student-side checks shared by submitting and uploading attachments. */
  private async openForStudent(user: AuthenticatedUser, id: string) {
    const a = await this.load(id);
    const studentId = await this.scope.studentInBatch(user, a.batchId);
    if (!studentId || a.status === 'DRAFT') throw new NotFoundException('Assignment not found');
    if (a.status === 'CLOSED') throw new ConflictException('This assignment is closed');
    const late = Date.now() > a.dueAt.getTime();
    if (late && !a.allowLate) throw new ConflictException('The due date has passed');
    const existing = await this.prisma.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId: id, studentId } },
    });
    if (existing?.gradedAt) throw new ConflictException('Your submission has already been graded');
    return { a, studentId, late };
  }

  async uploadAttachment(user: AuthenticatedUser, id: string, file: UploadedTmpFile) {
    await this.openForStudent(user, id);
    return mediaDto(
      await this.media.ingest(user, file, ['DOCUMENT', 'IMAGE'], `submissions/${id}`),
    );
  }

  async submit(user: AuthenticatedUser, id: string, input: z.infer<typeof submitAssignmentSchema>) {
    const { studentId, late } = await this.openForStudent(user, id);
    const ids = [...new Set(input.attachmentIds ?? [])];
    if (ids.length) {
      const own = await this.prisma.mediaAsset.count({
        where: {
          id: { in: ids },
          uploadedById: user.id,
          deletedAt: null,
          storageKey: { startsWith: `submissions/${id}/` },
        },
      });
      if (own !== ids.length) throw new BadRequestException('An attached file was not found');
    }
    const text = input.text || null;
    return this.prisma.$transaction(async (tx) => {
      const sub = await tx.assignmentSubmission.upsert({
        where: { assignmentId_studentId: { assignmentId: id, studentId } },
        create: { assignmentId: id, studentId, text, late },
        update: { text, late, submittedAt: new Date() },
      });
      await tx.submissionAttachment.deleteMany({ where: { submissionId: sub.id } });
      if (ids.length)
        await tx.submissionAttachment.createMany({
          data: ids.map((mediaId) => ({ submissionId: sub.id, mediaId })),
        });
      return tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: sub.id },
        include: submissionInclude,
      });
    });
  }

  /** Signed link to a submission file: the submitting student or the batch's teacher/staff. */
  async attachmentUrl(user: AuthenticatedUser, id: string, submissionId: string, mediaId: string) {
    const a = await this.load(id);
    const sub = await this.prisma.assignmentSubmission.findFirst({
      where: { id: submissionId, assignmentId: id, attachments: { some: { mediaId } } },
    });
    if (!sub) throw new NotFoundException('File not found');
    const own = await this.scope.studentId(user);
    if (own !== sub.studentId) await this.scope.assertTeachesBatch(user, a.batchId, STAFF);
    return this.media.fileUrl(await this.media.find(mediaId), 'inline');
  }

  async submissions(user: AuthenticatedUser, id: string) {
    const a = await this.loadForTeacher(user, id);
    const [members, subs] = await Promise.all([
      this.prisma.batchStudent.findMany({
        where: { batchId: a.batchId, leftAt: null },
        select: {
          student: {
            select: {
              id: true,
              studentCode: true,
              user: { select: { profile: { select: { firstName: true, lastName: true } } } },
            },
          },
        },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { assignmentId: id },
        include: submissionInclude,
      }),
    ]);
    const byStudent = new Map(subs.map((s) => [s.studentId, s]));
    return {
      assignment: a,
      rows: members
        .map(({ student }) => ({
          studentId: student.id,
          studentCode: student.studentCode,
          firstName: student.user.profile?.firstName ?? '',
          lastName: student.user.profile?.lastName ?? '',
          submission: byStudent.get(student.id) ?? null,
        }))
        .sort((x, y) => x.studentCode.localeCompare(y.studentCode)),
    };
  }

  async grade(
    user: AuthenticatedUser,
    id: string,
    submissionId: string,
    input: z.infer<typeof gradeSubmissionSchema>,
  ) {
    const a = await this.loadForTeacher(user, id);
    if (input.marks > a.maxMarks)
      throw new BadRequestException(`Marks cannot exceed ${a.maxMarks}`);
    const sub = await this.prisma.assignmentSubmission.findFirst({
      where: { id: submissionId, assignmentId: id },
    });
    if (!sub) throw new NotFoundException('Submission not found');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assignmentSubmission.update({
        where: { id: submissionId },
        data: {
          marks: input.marks,
          feedback: input.feedback ?? null,
          gradedById: user.id,
          gradedAt: new Date(),
        },
      });
      await this.audit.log(
        {
          action: 'assignment.graded',
          entityType: 'assignment_submission',
          entityId: submissionId,
          before: { marks: sub.marks },
          after: { marks: input.marks },
        },
        tx,
      );
      return updated;
    });
  }
}

@ApiTags('assignments')
@ApiBearerAuth()
@Controller({ path: 'assignments', version: '1' })
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  @Get()
  @ApiZodQuery(assignmentListQuerySchema)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @ZQuery(assignmentListQuerySchema) q: z.infer<typeof assignmentListQuerySchema>,
  ) {
    return this.assignments.list(user, q);
  }

  @Get('me')
  @AllowUserTypes('STUDENT')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.assignments.mine(user);
  }

  @Post()
  @ApiZodBody(createAssignmentSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createAssignmentSchema) body: CreateAssignmentInput,
  ) {
    return this.assignments.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.get(user, id);
  }

  @Patch(':id')
  @ApiZodBody(updateAssignmentSchema)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateAssignmentSchema) body: z.infer<typeof updateAssignmentSchema>,
  ) {
    return this.assignments.update(user, id, body);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.setStatus(user, id, 'PUBLISHED');
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.setStatus(user, id, 'CLOSED');
  }

  @Put(':id/submission')
  @AllowUserTypes('STUDENT')
  @ApiZodBody(submitAssignmentSchema)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(submitAssignmentSchema) body: z.infer<typeof submitAssignmentSchema>,
  ) {
    return this.assignments.submit(user, id, body);
  }

  @Post(':id/attachments')
  @AllowUserTypes('STUDENT')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileUpload('document'))
  uploadAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedTmpFile,
  ) {
    return this.assignments.uploadAttachment(user, id, file);
  }

  @Post(':id/submissions/:submissionId/attachments/:mediaId/url')
  @HttpCode(200)
  attachmentUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Param('mediaId', ParseUUIDPipe) mediaId: string,
  ) {
    return this.assignments.attachmentUrl(user, id, submissionId, mediaId);
  }

  @Get(':id/submissions')
  submissions(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.submissions(user, id);
  }

  @Patch(':id/submissions/:submissionId/grade')
  @ApiZodBody(gradeSubmissionSchema)
  grade(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @ZBody(gradeSubmissionSchema) body: z.infer<typeof gradeSubmissionSchema>,
  ) {
    return this.assignments.grade(user, id, submissionId, body);
  }
}
