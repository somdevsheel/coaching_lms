import {
  BadRequestException,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type Exam, type ExamQuestion } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import {
  createExamSchema,
  examQuestionSchema,
  gradeAnswerSchema,
  offlineMarksSchema,
  saveAnswersSchema,
  updateExamSchema,
  z,
  type CreateExamInput,
  type ExamQuestionInput,
  type SaveAnswersInput,
} from '@cip/validation';
import { Inbox } from '../notifications/inbox';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import { AllowUserTypes, AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { ApiZodBody, ZBody, ZQuery } from '../common/zod/zod';
import { gradeAnswer, rankOf, seededOrder, type AnswerResponse } from './grading';

const STAFF = PERMISSIONS.EXAMS_CREATE;
/** Network latency allowance for answers saved right at the deadline. */
const SAVE_GRACE_MS = 5_000;

const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? null : Number(d));

const examInclude = {
  batch: { select: { id: true, code: true, name: true } },
  subject: { select: { id: true, code: true, name: true } },
  _count: { select: { questions: true, attempts: true } },
} satisfies Prisma.ExamInclude;

function questionData(q: ExamQuestionInput) {
  const choice = q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE';
  return {
    type: q.type,
    text: q.text,
    options: choice ? q.options : Prisma.JsonNull,
    answerKey: choice
      ? q.correctOptionIds
      : q.type === 'NUMERIC'
        ? { value: q.numericAnswer, tolerance: q.numericTolerance }
        : Prisma.JsonNull,
    explanation: q.explanation ?? null,
    marks: q.marks,
    negativeMarks: q.negativeMarks,
  };
}

/** Question as shown to a student while the exam is running: no answer key, no explanation. */
const publicQuestion = (q: ExamQuestion) => ({
  id: q.id,
  type: q.type,
  text: q.text,
  options: q.options,
  marks: num(q.marks),
  negativeMarks: num(q.negativeMarks),
});

@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly inbox: Inbox,
  ) {}

  // ------------------------------------------------------------------ authoring

  private async load(id: string) {
    const exam = await this.prisma.exam.findUnique({ where: { id }, include: examInclude });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }

  private async loadForTeacher(user: AuthenticatedUser, id: string) {
    const exam = await this.load(id);
    await this.scope.assertTeachesBatch(user, exam.batchId, STAFF);
    return exam;
  }

  private assertDraft(exam: Exam) {
    if (exam.status !== 'DRAFT') throw new ConflictException('Only draft exams can be changed');
  }

  async create(user: AuthenticatedUser, input: CreateExamInput) {
    await this.scope.assertTeachesBatch(user, input.batchId, STAFF);
    if (
      input.mode === 'OFFLINE' &&
      input.passMarks !== undefined &&
      input.passMarks > input.maxMarks!
    )
      throw new BadRequestException('Pass marks cannot exceed maximum marks');
    if (input.subjectId) {
      const ok = await this.prisma.courseSubject.findFirst({
        where: { subjectId: input.subjectId, course: { batches: { some: { id: input.batchId } } } },
      });
      if (!ok) throw new BadRequestException("Subject is not part of this batch's course");
    }
    return this.prisma.$transaction(async (tx) => {
      const exam = await tx.exam.create({
        data: {
          ...input,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          maxMarks: input.mode === 'OFFLINE' ? input.maxMarks! : 0,
          durationMinutes: input.mode === 'ONLINE' ? input.durationMinutes : null,
          createdById: user.id,
        },
        include: examInclude,
      });
      await this.audit.log(
        {
          action: 'exam.created',
          entityType: 'exam',
          entityId: exam.id,
          after: { title: exam.title, mode: exam.mode },
        },
        tx,
      );
      return exam;
    });
  }

  async update(user: AuthenticatedUser, id: string, input: z.infer<typeof updateExamSchema>) {
    const exam = await this.loadForTeacher(user, id);
    this.assertDraft(exam);
    const startsAt = input.startsAt ? new Date(input.startsAt) : exam.startsAt;
    const endsAt = input.endsAt ? new Date(input.endsAt) : exam.endsAt;
    if (endsAt <= startsAt) throw new BadRequestException('Exam must end after it starts');
    if (input.maxMarks !== undefined && exam.mode === 'ONLINE')
      throw new BadRequestException('Online exam marks come from their questions');
    const max = input.maxMarks ?? Number(exam.maxMarks);
    const pass = input.passMarks ?? num(exam.passMarks);
    if (exam.mode === 'OFFLINE' && pass !== null && pass > max)
      throw new BadRequestException('Pass marks cannot exceed maximum marks');
    return this.prisma.exam.update({
      where: { id },
      data: { ...input, startsAt, endsAt },
      include: examInclude,
    });
  }

  async detail(user: AuthenticatedUser, id: string) {
    const exam = await this.loadForTeacher(user, id);
    const questions = await this.prisma.examQuestion.findMany({
      where: { examId: id },
      orderBy: { position: 'asc' },
    });
    return { ...exam, questions };
  }

  private async recomputeMax(tx: Prisma.TransactionClient, examId: string) {
    const agg = await tx.examQuestion.aggregate({ where: { examId }, _sum: { marks: true } });
    await tx.exam.update({ where: { id: examId }, data: { maxMarks: agg._sum.marks ?? 0 } });
  }

  async addQuestion(user: AuthenticatedUser, id: string, input: ExamQuestionInput) {
    const exam = await this.loadForTeacher(user, id);
    this.assertDraft(exam);
    if (exam.mode !== 'ONLINE')
      throw new BadRequestException('Offline exams do not have questions');
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.examQuestion.aggregate({
        where: { examId: id },
        _max: { position: true },
      });
      const q = await tx.examQuestion.create({
        data: { examId: id, position: (last._max.position ?? 0) + 1, ...questionData(input) },
      });
      await this.recomputeMax(tx, id);
      return q;
    });
  }

  async updateQuestion(
    user: AuthenticatedUser,
    id: string,
    questionId: string,
    input: ExamQuestionInput,
  ) {
    const exam = await this.loadForTeacher(user, id);
    this.assertDraft(exam);
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.examQuestion.updateMany({
        where: { id: questionId, examId: id },
        data: questionData(input),
      });
      if (!res.count) throw new NotFoundException('Question not found');
      await this.recomputeMax(tx, id);
      return tx.examQuestion.findUniqueOrThrow({ where: { id: questionId } });
    });
  }

  async deleteQuestion(user: AuthenticatedUser, id: string, questionId: string) {
    const exam = await this.loadForTeacher(user, id);
    this.assertDraft(exam);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.examQuestion.deleteMany({ where: { id: questionId, examId: id } });
      if (!res.count) throw new NotFoundException('Question not found');
      await this.recomputeMax(tx, id);
    });
  }

  async publish(user: AuthenticatedUser, id: string) {
    const exam = await this.loadForTeacher(user, id);
    this.assertDraft(exam);
    if (exam.mode === 'ONLINE' && exam._count.questions === 0)
      throw new BadRequestException('Add at least one question before publishing');
    if (exam.endsAt <= new Date())
      throw new BadRequestException('The exam window has already ended');
    if (exam.passMarks !== null && Number(exam.passMarks) > Number(exam.maxMarks))
      throw new BadRequestException('Pass marks exceed the total marks of the questions');
    const updated = await this.prisma.$transaction(async (tx) => {
      const out = await tx.exam.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
        include: examInclude,
      });
      await this.audit.log({ action: 'exam.published', entityType: 'exam', entityId: id }, tx);
      return out;
    });
    await this.inbox.notify(await this.inbox.batchStudentUserIds(exam.batchId), {
      title: `New exam: ${exam.title}`,
      body:
        exam.mode === 'ONLINE'
          ? `Opens ${istFormat(exam.startsAt)}, closes ${istFormat(exam.endsAt)}.`
          : `Scheduled for ${istFormat(exam.startsAt)}.`,
      link: '/my/exams',
    });
    return updated;
  }

  async list(user: AuthenticatedUser, batchId?: string) {
    const where: Prisma.ExamWhereInput = {};
    if (batchId) {
      await this.scope.assertTeachesBatch(user, batchId, STAFF);
      where.batchId = batchId;
    } else if (!user.permissions.has(STAFF)) {
      const teacherId = await this.scope.requireTeacherId(user);
      where.batch = { teachers: { some: { teacherId } } };
    }
    return this.prisma.exam.findMany({
      where,
      include: examInclude,
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
  }

  // ------------------------------------------------------------------ taking an online exam

  private async loadForStudent(user: AuthenticatedUser, id: string) {
    const exam = await this.load(id);
    const studentId = await this.scope.studentInBatch(user, exam.batchId);
    if (!studentId || exam.status === 'DRAFT') throw new NotFoundException('Exam not found');
    return { exam, studentId };
  }

  async mine(user: AuthenticatedUser) {
    const studentId = await this.scope.requireStudentId(user);
    const exams = await this.prisma.exam.findMany({
      where: {
        status: { not: 'DRAFT' },
        batch: { students: { some: { studentId, leftAt: null } } },
      },
      include: {
        batch: { select: { id: true, code: true, name: true } },
        subject: { select: { id: true, code: true, name: true } },
        attempts: { where: { studentId } },
      },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    return exams.map(({ attempts, ...e }) => {
      const a = attempts[0];
      return {
        ...e,
        maxMarks: num(e.maxMarks),
        passMarks: num(e.passMarks),
        myAttempt: a
          ? {
              status: a.status,
              submittedAt: a.submittedAt,
              deadlineAt: a.deadlineAt,
              score: e.status === 'RESULTS_PUBLISHED' ? num(a.score) : null,
            }
          : null,
      };
    });
  }

  async start(user: AuthenticatedUser, id: string) {
    const { exam, studentId } = await this.loadForStudent(user, id);
    if (exam.mode !== 'ONLINE') throw new BadRequestException('This exam is held offline');
    if (exam.status !== 'PUBLISHED') throw new ConflictException('This exam is closed');
    const now = new Date();
    if (now < exam.startsAt) throw new ConflictException('The exam has not started yet');
    if (now >= exam.endsAt) throw new ConflictException('The exam window has ended');

    const existing = await this.prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: id, studentId } },
    });
    if (existing && existing.status !== 'IN_PROGRESS')
      throw new ConflictException('You have already submitted this exam');
    if (!existing) {
      const deadline = new Date(
        Math.min(exam.endsAt.getTime(), now.getTime() + exam.durationMinutes! * 60_000),
      );
      try {
        await this.prisma.examAttempt.create({
          data: { examId: id, studentId, startedAt: now, deadlineAt: deadline },
        });
      } catch (err) {
        // Double-click: a concurrent request created it first.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'))
          throw err;
      }
    }
    return this.paper(user, id);
  }

  async paper(user: AuthenticatedUser, id: string) {
    const { exam, studentId } = await this.loadForStudent(user, id);
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: id, studentId } },
      include: { answers: true },
    });
    if (!attempt) throw new NotFoundException('Start the exam first');
    if (attempt.status !== 'IN_PROGRESS')
      throw new ConflictException('You have already submitted this exam');
    if (attempt.deadlineAt!.getTime() + SAVE_GRACE_MS < Date.now()) {
      await this.finalize(attempt.id);
      throw new ConflictException('Time is up. Your answers were submitted automatically.');
    }
    const questions = await this.prisma.examQuestion.findMany({
      where: { examId: id },
      orderBy: { position: 'asc' },
    });
    const ordered = exam.shuffleQuestions ? seededOrder(questions, attempt.id) : questions;
    return {
      exam: {
        id: exam.id,
        title: exam.title,
        instructions: exam.instructions,
        maxMarks: num(exam.maxMarks),
      },
      attemptId: attempt.id,
      deadlineAt: attempt.deadlineAt,
      serverTime: new Date(),
      questions: ordered.map(publicQuestion),
      answers: Object.fromEntries(attempt.answers.map((a) => [a.questionId, a.response])),
    };
  }

  async saveAnswers(user: AuthenticatedUser, id: string, input: SaveAnswersInput) {
    const { studentId } = await this.loadForStudent(user, id);
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: id, studentId } },
    });
    if (!attempt || attempt.status !== 'IN_PROGRESS')
      throw new ConflictException('This attempt is not open');
    if (attempt.deadlineAt!.getTime() + SAVE_GRACE_MS < Date.now()) {
      await this.finalize(attempt.id);
      throw new ConflictException('Time is up. Your answers were submitted automatically.');
    }
    const questions = await this.prisma.examQuestion.findMany({ where: { examId: id } });
    const byId = new Map(questions.map((q) => [q.id, q]));
    for (const a of input.answers) {
      const q = byId.get(a.questionId);
      if (!q) throw new BadRequestException('Unknown question');
      if (a.optionIds) {
        const valid = new Set(((q.options as { id: string }[]) ?? []).map((o) => o.id));
        if (a.optionIds.some((o) => !valid.has(o))) throw new BadRequestException('Unknown option');
        if (q.type === 'SINGLE_CHOICE' && a.optionIds.length > 1)
          throw new BadRequestException('Choose one option');
      }
    }
    await this.prisma.$transaction(
      input.answers.map((a) => {
        const response: AnswerResponse = { optionIds: a.optionIds, value: a.value, text: a.text };
        return this.prisma.examAnswer.upsert({
          where: { attemptId_questionId: { attemptId: attempt.id, questionId: a.questionId } },
          create: {
            attemptId: attempt.id,
            questionId: a.questionId,
            response: response as Prisma.InputJsonValue,
          },
          update: { response: response as Prisma.InputJsonValue },
        });
      }),
    );
    return { saved: input.answers.length, deadlineAt: attempt.deadlineAt };
  }

  async submit(user: AuthenticatedUser, id: string) {
    const { studentId } = await this.loadForStudent(user, id);
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: id, studentId } },
    });
    if (!attempt) throw new NotFoundException('Start the exam first');
    if (attempt.status !== 'IN_PROGRESS')
      throw new ConflictException('You have already submitted this exam');
    await this.finalize(attempt.id);
    const done = await this.prisma.examAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    return { status: done.status, submittedAt: done.submittedAt };
  }

  /** Auto-grades an attempt. Idempotent: only an IN_PROGRESS attempt is finalised, once. */
  async finalize(attemptId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.examAttempt.updateMany({
        where: { id: attemptId, status: 'IN_PROGRESS' },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      });
      if (!claimed.count) return;
      const attempt = await tx.examAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        include: { answers: true },
      });
      const questions = await tx.examQuestion.findMany({ where: { examId: attempt.examId } });
      const answers = new Map(
        attempt.answers.map((a) => [a.questionId, a.response as AnswerResponse]),
      );
      let total = 0;
      let pendingManual = false;
      for (const q of questions) {
        const r = answers.get(q.id);
        const awarded = gradeAnswer(
          {
            type: q.type,
            marks: Number(q.marks),
            negativeMarks: Number(q.negativeMarks),
            answerKey: q.answerKey,
          },
          r,
        );
        if (awarded === null) pendingManual = true;
        else total += awarded;
        if (r) {
          await tx.examAnswer.update({
            where: { attemptId_questionId: { attemptId, questionId: q.id } },
            data: { awardedMarks: awarded },
          });
        }
      }
      await tx.examAttempt.update({
        where: { id: attemptId },
        data: pendingManual ? {} : { status: 'GRADED', score: total, gradedAt: new Date() },
      });
    });
  }

  /** Submits attempts whose time ran out (also run periodically by the worker). */
  async finalizeExpired(examId?: string): Promise<number> {
    const expired = await this.prisma.examAttempt.findMany({
      where: {
        status: 'IN_PROGRESS',
        deadlineAt: { lt: new Date(Date.now() - SAVE_GRACE_MS) },
        ...(examId ? { examId } : {}),
      },
      select: { id: true },
      take: 1000,
    });
    for (const a of expired) await this.finalize(a.id);
    return expired.length;
  }

  // ------------------------------------------------------------------ results

  async results(user: AuthenticatedUser, id: string) {
    const exam = await this.loadForTeacher(user, id);
    await this.finalizeExpired(id);
    const [members, attempts] = await Promise.all([
      this.prisma.batchStudent.findMany({
        where: { batchId: exam.batchId, leftAt: null },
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
      this.prisma.examAttempt.findMany({ where: { examId: id } }),
    ]);
    const byStudent = new Map(attempts.map((a) => [a.studentId, a]));
    const scores = attempts.filter((a) => a.score !== null).map((a) => Number(a.score));
    return {
      exam: { ...exam, maxMarks: num(exam.maxMarks), passMarks: num(exam.passMarks) },
      stats: {
        attempted: attempts.filter((a) => a.status !== 'IN_PROGRESS').length,
        pendingManualGrading: attempts.filter((a) => a.status === 'SUBMITTED').length,
        average: scores.length
          ? Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 100) / 100
          : null,
        highest: scores.length ? Math.max(...scores) : null,
      },
      rows: members
        .map(({ student }) => {
          const a = byStudent.get(student.id);
          return {
            studentId: student.id,
            studentCode: student.studentCode,
            firstName: student.user.profile?.firstName ?? '',
            lastName: student.user.profile?.lastName ?? '',
            attemptId: a?.id ?? null,
            status: a?.status ?? null,
            score: num(a?.score),
            remarks: a?.remarks ?? null,
            rank: a?.score != null ? rankOf(Number(a.score), scores) : null,
          };
        })
        .sort((x, y) => x.studentCode.localeCompare(y.studentCode)),
    };
  }

  /** Answers of one attempt with marks, for manual grading. */
  async attemptDetail(user: AuthenticatedUser, id: string, attemptId: string) {
    await this.loadForTeacher(user, id);
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, examId: id },
      include: { answers: true },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    const questions = await this.prisma.examQuestion.findMany({
      where: { examId: id },
      orderBy: { position: 'asc' },
    });
    const answers = new Map(attempt.answers.map((a) => [a.questionId, a]));
    return {
      attemptId: attempt.id,
      status: attempt.status,
      score: num(attempt.score),
      questions: questions.map((q) => ({
        ...q,
        marks: num(q.marks),
        negativeMarks: num(q.negativeMarks),
        response: answers.get(q.id)?.response ?? null,
        awardedMarks: num(answers.get(q.id)?.awardedMarks),
      })),
    };
  }

  async gradeAttempt(
    user: AuthenticatedUser,
    id: string,
    attemptId: string,
    input: z.infer<typeof gradeAnswerSchema>,
  ) {
    const exam = await this.loadForTeacher(user, id);
    if (exam.status === 'RESULTS_PUBLISHED')
      throw new ConflictException('Results are already published');
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, examId: id },
      include: { answers: true },
    });
    if (!attempt || attempt.status === 'IN_PROGRESS')
      throw new NotFoundException('Submitted attempt not found');
    const questions = await this.prisma.examQuestion.findMany({ where: { examId: id } });
    const byId = new Map(questions.map((q) => [q.id, q]));
    for (const award of input.awards) {
      const q = byId.get(award.questionId);
      if (!q || q.type !== 'SHORT_TEXT')
        throw new BadRequestException('Only short-answer questions are marked by hand');
      if (award.marks > Number(q.marks))
        throw new BadRequestException(`Marks cannot exceed ${Number(q.marks)}`);
      if (!attempt.answers.some((a) => a.questionId === q.id))
        throw new BadRequestException('That question was not answered');
    }
    await this.prisma.$transaction(async (tx) => {
      for (const award of input.awards) {
        await tx.examAnswer.update({
          where: { attemptId_questionId: { attemptId, questionId: award.questionId } },
          data: { awardedMarks: award.marks },
        });
      }
      const answers = await tx.examAnswer.findMany({ where: { attemptId } });
      const pending = answers.some((a) => a.awardedMarks === null);
      const total = answers.reduce((s, a) => s + Number(a.awardedMarks ?? 0), 0);
      await tx.examAttempt.update({
        where: { id: attemptId },
        data: pending
          ? {}
          : { status: 'GRADED', score: total, gradedById: user.id, gradedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'exam.attempt_graded',
          entityType: 'exam_attempt',
          entityId: attemptId,
          after: input,
        },
        tx,
      );
    });
    return this.attemptDetail(user, id, attemptId);
  }

  async recordOfflineMarks(
    user: AuthenticatedUser,
    id: string,
    input: z.infer<typeof offlineMarksSchema>,
  ) {
    const exam = await this.loadForTeacher(user, id);
    if (exam.mode !== 'OFFLINE')
      throw new BadRequestException('Marks are entered only for offline exams');
    if (exam.status !== 'PUBLISHED')
      throw new ConflictException('Publish the exam first; results cannot change after release');
    const max = Number(exam.maxMarks);
    const over = input.marks.find((m) => m.score !== null && m.score > max);
    if (over) throw new BadRequestException(`Marks cannot exceed ${max}`);
    const members = new Set(
      (
        await this.prisma.batchStudent.findMany({
          where: { batchId: exam.batchId },
          select: { studentId: true },
        })
      ).map((m) => m.studentId),
    );
    if (input.marks.some((m) => !members.has(m.studentId)))
      throw new BadRequestException('Some students are not in this batch');
    await this.prisma.$transaction(async (tx) => {
      for (const m of input.marks) {
        if (m.score === null) {
          await tx.examAttempt.deleteMany({ where: { examId: id, studentId: m.studentId } });
          continue;
        }
        const data = {
          status: 'GRADED' as const,
          score: m.score,
          remarks: m.remarks ?? null,
          gradedById: user.id,
          gradedAt: new Date(),
          submittedAt: exam.endsAt,
        };
        await tx.examAttempt.upsert({
          where: { examId_studentId: { examId: id, studentId: m.studentId } },
          create: { examId: id, studentId: m.studentId, ...data },
          update: data,
        });
      }
      await this.audit.log(
        {
          action: 'exam.marks_recorded',
          entityType: 'exam',
          entityId: id,
          after: { count: input.marks.length },
        },
        tx,
      );
    });
    return this.results(user, id);
  }

  async publishResults(user: AuthenticatedUser, id: string) {
    const exam = await this.loadForTeacher(user, id);
    if (exam.status !== 'PUBLISHED')
      throw new ConflictException('Only running or finished exams can release results');
    if (exam.mode === 'ONLINE' && exam.endsAt > new Date())
      throw new ConflictException('Results can be released after the exam window closes');
    await this.finalizeExpired(id);
    const pending = await this.prisma.examAttempt.count({
      where: { examId: id, status: { not: 'GRADED' } },
    });
    if (pending) throw new ConflictException(`${pending} attempt(s) still need grading`);
    const updated = await this.prisma.$transaction(async (tx) => {
      const out = await tx.exam.update({
        where: { id },
        data: { status: 'RESULTS_PUBLISHED', resultsPublishedAt: new Date() },
        include: examInclude,
      });
      await this.audit.log(
        { action: 'exam.results_published', entityType: 'exam', entityId: id },
        tx,
      );
      return out;
    });
    await this.inbox.notify(await this.inbox.batchStudentUserIds(exam.batchId), {
      title: `Results out: ${exam.title}`,
      body: 'Your result is now available.',
      link: `/my/exams/${id}/result`,
    });
    return updated;
  }

  async myResult(user: AuthenticatedUser, id: string) {
    const { exam, studentId } = await this.loadForStudent(user, id);
    if (exam.status !== 'RESULTS_PUBLISHED')
      throw new ConflictException('Results have not been released yet');
    const attempts = await this.prisma.examAttempt.findMany({
      where: { examId: id, status: 'GRADED' },
    });
    const mine = attempts.find((a) => a.studentId === studentId);
    const scores = attempts.map((a) => Number(a.score));
    const base = {
      exam: {
        id: exam.id,
        title: exam.title,
        mode: exam.mode,
        maxMarks: num(exam.maxMarks),
        passMarks: num(exam.passMarks),
      },
      score: num(mine?.score),
      remarks: mine?.remarks ?? null,
      rank: mine ? rankOf(Number(mine.score), scores) : null,
      outOf: scores.length,
      passed: mine && exam.passMarks !== null ? Number(mine.score) >= Number(exam.passMarks) : null,
    };
    if (!mine || exam.mode === 'OFFLINE') return { ...base, questions: [] };
    const [questions, answers] = await Promise.all([
      this.prisma.examQuestion.findMany({ where: { examId: id }, orderBy: { position: 'asc' } }),
      this.prisma.examAnswer.findMany({ where: { attemptId: mine.id } }),
    ]);
    const byQ = new Map(answers.map((a) => [a.questionId, a]));
    return {
      ...base,
      questions: questions.map((q) => ({
        ...publicQuestion(q),
        answerKey: q.answerKey,
        explanation: q.explanation,
        response: byQ.get(q.id)?.response ?? null,
        awardedMarks: num(byQ.get(q.id)?.awardedMarks) ?? 0,
      })),
    };
  }
}

const batchQuery = z.object({ batchId: z.uuid().optional() });

@ApiTags('exams')
@ApiBearerAuth()
@Controller({ path: 'exams', version: '1' })
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @ZQuery(batchQuery) q: z.infer<typeof batchQuery>) {
    return this.exams.list(user, q.batchId);
  }

  @Get('me')
  @AllowUserTypes('STUDENT')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.exams.mine(user);
  }

  @Post()
  @ApiZodBody(createExamSchema)
  create(@CurrentUser() user: AuthenticatedUser, @ZBody(createExamSchema) body: CreateExamInput) {
    return this.exams.create(user, body);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.detail(user, id);
  }

  @Patch(':id')
  @ApiZodBody(updateExamSchema)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateExamSchema) body: z.infer<typeof updateExamSchema>,
  ) {
    return this.exams.update(user, id, body);
  }

  @Post(':id/questions')
  @ApiZodBody(examQuestionSchema)
  addQuestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(examQuestionSchema) body: ExamQuestionInput,
  ) {
    return this.exams.addQuestion(user, id, body);
  }

  @Put(':id/questions/:questionId')
  @ApiZodBody(examQuestionSchema)
  updateQuestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @ZBody(examQuestionSchema) body: ExamQuestionInput,
  ) {
    return this.exams.updateQuestion(user, id, questionId, body);
  }

  @Delete(':id/questions/:questionId')
  @HttpCode(204)
  async deleteQuestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
  ) {
    await this.exams.deleteQuestion(user, id, questionId);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.publish(user, id);
  }

  @Get(':id/results')
  results(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.results(user, id);
  }

  @Put(':id/results')
  @ApiZodBody(offlineMarksSchema)
  recordMarks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(offlineMarksSchema) body: z.infer<typeof offlineMarksSchema>,
  ) {
    return this.exams.recordOfflineMarks(user, id, body);
  }

  @Post(':id/results/publish')
  @HttpCode(200)
  publishResults(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.publishResults(user, id);
  }

  @Get(':id/attempts/:attemptId')
  attempt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ) {
    return this.exams.attemptDetail(user, id, attemptId);
  }

  @Patch(':id/attempts/:attemptId/grade')
  @ApiZodBody(gradeAnswerSchema)
  grade(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @ZBody(gradeAnswerSchema) body: z.infer<typeof gradeAnswerSchema>,
  ) {
    return this.exams.gradeAttempt(user, id, attemptId, body);
  }

  // Student endpoints
  @Post(':id/start')
  @HttpCode(200)
  @AllowUserTypes('STUDENT')
  start(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.start(user, id);
  }

  @Get(':id/paper')
  @AllowUserTypes('STUDENT')
  paper(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.paper(user, id);
  }

  @Put(':id/answers')
  @AllowUserTypes('STUDENT')
  @ApiZodBody(saveAnswersSchema)
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(saveAnswersSchema) body: SaveAnswersInput,
  ) {
    return this.exams.saveAnswers(user, id, body);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @AllowUserTypes('STUDENT')
  submit(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.submit(user, id);
  }

  @Get(':id/my-result')
  @AllowUserTypes('STUDENT')
  myResult(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.exams.myResult(user, id);
  }
}

const istFormat = (d: Date) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
