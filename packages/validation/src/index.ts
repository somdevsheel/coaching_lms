import { z } from 'zod';
import {
  BATCH_STATUSES,
  CLASS_MODES,
  COURSE_STATUSES,
  EMPLOYMENT_STATUSES,
  STUDENT_STATUSES,
} from '@cip/shared-types';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** E.164 phone. Indian 10-digit mobile numbers are normalised to +91. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .transform((v) => (/^[6-9]\d{9}$/.test(v) ? `+91${v}` : v))
  .pipe(
    z
      .string()
      .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in international format, e.g. +919876543210'),
  );

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

export const nameSchema = z.string().trim().min(1).max(80);
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/, 'Use 2-32 letters, digits, "-" or "_"');
export const uuidSchema = z.uuid();
export const isoDateSchema = z.iso.date();
export const isoDateTimeSchema = z.iso.datetime({ offset: true });
/** HH:mm, 24h. */
export const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm (24h)');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  sortBy: z.string().trim().max(40).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const clientInfoSchema = z.object({
  deviceName: z.string().trim().max(100).optional(),
  platform: z.enum(['web', 'ios', 'android']).optional(),
});

export const registerStudentSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
    dateOfBirth: isoDateSchema.optional(),
    acceptPrivacyPolicy: z.literal(true, { error: 'You must accept the privacy notice' }),
  })
  .refine((v) => v.email || v.phone, { message: 'Email or phone is required', path: ['email'] });
export type RegisterStudentInput = z.infer<typeof registerStudentSchema>;

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(128),
  })
  .extend(clientInfoSchema.shape);
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(512).optional() });

export const forgotPasswordSchema = z.object({ identifier: z.string().trim().min(3).max(254) });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(256),
  password: passwordSchema,
});

export const verifyEmailSchema = z.object({ token: z.string().min(20).max(256) });

export const requestOtpSchema = z.object({ phone: phoneSchema });
export const verifyOtpSchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/) });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

// Two-factor authentication (TOTP)
export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app');
export const recoveryCodeSchema = z.string().trim().min(10).max(20);
const mfaFactorShape = {
  code: totpCodeSchema.optional(),
  recoveryCode: recoveryCodeSchema.optional(),
};
const oneFactor = (v: { code?: string; recoveryCode?: string }) =>
  Boolean(v.code) !== Boolean(v.recoveryCode);
const oneFactorMsg = { message: 'Provide either a code or a recovery code', path: ['code'] };

export const mfaSetupSchema = z.object({ password: z.string().min(1).max(128) });
export const mfaEnableSchema = z.object({ code: totpCodeSchema });
export const mfaDisableSchema = z
  .object({ password: z.string().min(1).max(128), ...mfaFactorShape })
  .refine(oneFactor, oneFactorMsg);
export const mfaLoginSchema = z
  .object({ mfaToken: z.string().min(20).max(128), ...mfaFactorShape })
  .extend(clientInfoSchema.shape)
  .refine(oneFactor, oneFactorMsg);
export type MfaLoginInput = z.infer<typeof mfaLoginSchema>;

// ---------------------------------------------------------------------------
// Users / staff / roles
// ---------------------------------------------------------------------------

const personBase = {
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema.optional(),
  phone: phoneSchema.optional(),
};

export const createStaffSchema = z
  .object({
    ...personBase,
    roleIds: z.array(uuidSchema).min(1),
    departmentId: uuidSchema.optional(),
    jobTitle: z.string().trim().max(80).optional(),
  })
  .refine((v) => v.email || v.phone, { message: 'Email or phone is required', path: ['email'] });
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
  reason: z.string().trim().max(500).optional(),
});

export const assignRolesSchema = z.object({ roleIds: z.array(uuidSchema).min(1) });

export const createRoleSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{2,39}$/),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(z.string()).default([]),
});
export const updateRoleSchema = createRoleSchema.omit({ key: true }).partial();

// ---------------------------------------------------------------------------
// Students / admissions
// ---------------------------------------------------------------------------

export const guardianSchema = z.object({
  name: nameSchema,
  relation: z.string().trim().min(2).max(40),
  phone: phoneSchema,
  email: emailSchema.optional(),
  occupation: z.string().trim().max(80).optional(),
  isEmergencyContact: z.boolean().default(false),
});

export const addressSchema = z.object({
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).max(80),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Use a 6-digit PIN code'),
  country: z.string().trim().length(2).default('IN'),
});

export const createStudentSchema = z
  .object({
    ...personBase,
    dateOfBirth: isoDateSchema.optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED']).optional(),
    address: addressSchema.optional(),
    previousSchool: z.string().trim().max(150).optional(),
    highestQualification: z.string().trim().max(100).optional(),
    guardians: z.array(guardianSchema).max(4).default([]),
    courseId: uuidSchema.optional(),
    batchId: uuidSchema.optional(),
    status: z.enum(STUDENT_STATUSES).default('APPLICATION_SUBMITTED'),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.email || v.phone, { message: 'Email or phone is required', path: ['email'] });
export type CreateStudentInput = z.infer<typeof createStudentSchema>;

export const updateStudentSchema = z.object({
  firstName: nameSchema.optional(),
  lastName: nameSchema.optional(),
  dateOfBirth: isoDateSchema.optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED']).optional(),
  address: addressSchema.optional(),
  previousSchool: z.string().trim().max(150).optional(),
  highestQualification: z.string().trim().max(100).optional(),
});

export const changeStudentStatusSchema = z.object({
  status: z.enum(STUDENT_STATUSES),
  reason: z.string().trim().max(500).optional(),
});

export const studentListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(STUDENT_STATUSES).optional(),
  batchId: uuidSchema.optional(),
  courseId: uuidSchema.optional(),
});

// ---------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------

export const createTeacherSchema = z
  .object({
    ...personBase,
    qualifications: z
      .array(
        z.object({
          degree: z.string().trim().min(1).max(100),
          institution: z.string().trim().max(150).optional(),
          year: z.number().int().min(1950).max(2100).optional(),
        }),
      )
      .max(10)
      .default([]),
    experienceYears: z.number().int().min(0).max(60).optional(),
    bio: z.string().trim().max(2000).optional(),
    subjectIds: z.array(uuidSchema).default([]),
    assistant: z.boolean().default(false),
    employmentStatus: z.enum(EMPLOYMENT_STATUSES).default('ACTIVE'),
  })
  .refine((v) => v.email || v.phone, { message: 'Email or phone is required', path: ['email'] });
export type CreateTeacherInput = z.infer<typeof createTeacherSchema>;

export const updateTeacherSchema = z.object({
  firstName: nameSchema.optional(),
  lastName: nameSchema.optional(),
  experienceYears: z.number().int().min(0).max(60).optional(),
  bio: z.string().trim().max(2000).optional(),
  subjectIds: z.array(uuidSchema).optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional(),
});

// ---------------------------------------------------------------------------
// Academics
// ---------------------------------------------------------------------------

export const academicSessionSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    isCurrent: z.boolean().default(false),
  })
  .refine((v) => v.endDate > v.startDate, {
    message: 'End date must be after start date',
    path: ['endDate'],
  });

export const createCourseSchema = z.object({
  code: codeSchema,
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(5000).optional(),
  category: z.string().trim().max(60).optional(),
  durationWeeks: z.number().int().min(1).max(520).optional(),
  priceInPaise: z.number().int().min(0).max(100_000_000).default(0),
  prerequisites: z.string().trim().max(2000).optional(),
  syllabus: z.string().trim().max(20000).optional(),
  subjectIds: z.array(uuidSchema).default([]),
});
export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export const updateCourseSchema = createCourseSchema.omit({ code: true }).partial();
export const courseStatusSchema = z.object({ status: z.enum(COURSE_STATUSES) });

export const createSubjectSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000).optional(),
});
export const updateSubjectSchema = createSubjectSchema.omit({ code: true }).partial();

export const createClassroomSchema = z.object({
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(2000).optional(),
  location: z.string().trim().max(150).optional(),
});

export const createBatchSchema = z
  .object({
    code: codeSchema,
    name: z.string().trim().min(2).max(100),
    courseId: uuidSchema,
    academicSessionId: uuidSchema.optional(),
    classroomId: uuidSchema.optional(),
    startDate: isoDateSchema,
    endDate: isoDateSchema.optional(),
    capacity: z.number().int().min(1).max(5000).optional(),
    status: z.enum(BATCH_STATUSES).default('PLANNED'),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: 'End date must not be before start date',
    path: ['endDate'],
  });
export type CreateBatchInput = z.infer<typeof createBatchSchema>;
export const updateBatchSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  classroomId: uuidSchema.nullable().optional(),
  endDate: isoDateSchema.optional(),
  capacity: z.number().int().min(1).max(5000).optional(),
  status: z.enum(BATCH_STATUSES).optional(),
});

export const batchStudentsSchema = z.object({ studentIds: z.array(uuidSchema).min(1).max(500) });
export const batchTeacherSchema = z.object({
  teacherId: uuidSchema,
  subjectId: uuidSchema.optional(),
  isPrimary: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Timetable
// ---------------------------------------------------------------------------

export const createClassSessionSchema = z
  .object({
    batchId: uuidSchema,
    subjectId: uuidSchema.optional(),
    teacherId: uuidSchema,
    classroomId: uuidSchema.optional(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    mode: z.enum(CLASS_MODES).default('OFFLINE'),
    title: z.string().trim().max(150).optional(),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'Class must end after it starts',
    path: ['endsAt'],
  })
  .refine((v) => v.mode === 'ONLINE' || v.classroomId, {
    message: 'A classroom is required for offline/hybrid classes',
    path: ['classroomId'],
  });
export type CreateClassSessionInput = z.infer<typeof createClassSessionSchema>;

/** Weekly recurring schedule expanded into concrete class sessions. */
export const createRecurringScheduleSchema = z
  .object({
    batchId: uuidSchema,
    subjectId: uuidSchema.optional(),
    teacherId: uuidSchema,
    classroomId: uuidSchema.optional(),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    startTime: timeOfDaySchema,
    endTime: timeOfDaySchema,
    fromDate: isoDateSchema,
    toDate: isoDateSchema,
    timezone: z.string().default('Asia/Kolkata'),
    mode: z.enum(CLASS_MODES).default('OFFLINE'),
    title: z.string().trim().max(150).optional(),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  })
  .refine((v) => v.toDate >= v.fromDate, {
    message: 'toDate must not be before fromDate',
    path: ['toDate'],
  })
  .refine((v) => v.mode === 'ONLINE' || v.classroomId, {
    message: 'A classroom is required for offline/hybrid classes',
    path: ['classroomId'],
  });
export type CreateRecurringScheduleInput = z.infer<typeof createRecurringScheduleSchema>;

export const rescheduleClassSchema = z
  .object({
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    classroomId: uuidSchema.nullable().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'Class must end after it starts',
    path: ['endsAt'],
  });

export const substituteTeacherSchema = z.object({
  teacherId: uuidSchema,
  reason: z.string().trim().max(500).optional(),
});

export const cancelClassSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const timetableQuerySchema = z
  .object({
    from: isoDateTimeSchema,
    to: isoDateTimeSchema,
    batchId: uuidSchema.optional(),
    teacherId: uuidSchema.optional(),
    classroomId: uuidSchema.optional(),
    subjectId: uuidSchema.optional(),
  })
  .refine((v) => new Date(v.to) > new Date(v.from), {
    message: '"to" must be after "from"',
    path: ['to'],
  })
  .refine((v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= 92 * 86400_000, {
    message: 'Range must be at most 92 days',
    path: ['to'],
  });

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export const attendanceStatusSchema = z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']);

export const markAttendanceSchema = z.object({
  records: z
    .array(
      z.object({
        studentId: uuidSchema,
        status: attendanceStatusSchema,
        note: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(500)
    .refine((r) => new Set(r.map((x) => x.studentId)).size === r.length, {
      message: 'Each student may appear only once',
    }),
  /** Required when correcting attendance after the marking window. */
  correctionReason: z.string().trim().min(5).max(300).optional(),
});
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;

export const dateRangeQuerySchema = z
  .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine((v) => !v.from || !v.to || v.to >= v.from, {
    message: '"to" must not be before "from"',
    path: ['to'],
  });

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

export const createAssignmentSchema = z.object({
  batchId: uuidSchema,
  subjectId: uuidSchema.optional(),
  title: z.string().trim().min(3).max(150),
  instructions: z.string().trim().min(1).max(20_000),
  dueAt: isoDateTimeSchema,
  maxMarks: z.number().int().min(1).max(1000),
  allowLate: z.boolean().default(false),
});
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export const updateAssignmentSchema = createAssignmentSchema.omit({ batchId: true }).partial();

export const submitAssignmentSchema = z
  .object({
    text: z.string().trim().max(50_000).optional(),
    /** Files uploaded first via POST /assignments/:id/attachments. */
    attachmentIds: z.array(z.uuid()).max(5).optional(),
  })
  .refine((v) => Boolean(v.text) || Boolean(v.attachmentIds?.length), {
    message: 'Write an answer or attach a file',
    path: ['text'],
  });

export const gradeSubmissionSchema = z.object({
  marks: z.number().min(0).max(1000),
  feedback: z.string().trim().max(5000).optional(),
});

export const assignmentListQuerySchema = z.object({
  batchId: uuidSchema.optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'CLOSED']).optional(),
});

// ---------------------------------------------------------------------------
// Exams
// ---------------------------------------------------------------------------

const optionSchema = z.object({
  id: z.string().trim().min(1).max(8),
  text: z.string().trim().min(1).max(2000),
});

export const examQuestionSchema = z
  .object({
    type: z.enum(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NUMERIC', 'SHORT_TEXT']),
    text: z.string().trim().min(1).max(10_000),
    options: z.array(optionSchema).min(2).max(10).optional(),
    correctOptionIds: z.array(z.string().min(1).max(8)).min(1).max(10).optional(),
    numericAnswer: z.number().optional(),
    numericTolerance: z.number().min(0).default(0),
    explanation: z.string().trim().max(5000).optional(),
    marks: z.number().positive().max(100),
    negativeMarks: z.number().min(0).max(100).default(0),
  })
  .superRefine((q, ctx) => {
    const choice = q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE';
    if (choice) {
      if (!q.options) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Options are required' });
        return;
      }
      const ids = q.options.map((o) => o.id);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Option ids must be unique' });
      if (!q.correctOptionIds?.length || q.correctOptionIds.some((c) => !ids.includes(c)))
        ctx.addIssue({
          code: 'custom',
          path: ['correctOptionIds'],
          message: 'Choose the correct option(s) from the list',
        });
      if (q.type === 'SINGLE_CHOICE' && (q.correctOptionIds?.length ?? 0) !== 1)
        ctx.addIssue({
          code: 'custom',
          path: ['correctOptionIds'],
          message: 'A single-choice question has exactly one correct option',
        });
    }
    if (q.type === 'NUMERIC' && q.numericAnswer === undefined)
      ctx.addIssue({ code: 'custom', path: ['numericAnswer'], message: 'Answer is required' });
    if (q.negativeMarks > q.marks)
      ctx.addIssue({
        code: 'custom',
        path: ['negativeMarks'],
        message: 'Negative marks cannot exceed marks',
      });
  });
export type ExamQuestionInput = z.infer<typeof examQuestionSchema>;

const examBase = z.object({
  batchId: uuidSchema,
  subjectId: uuidSchema.optional(),
  title: z.string().trim().min(3).max(150),
  instructions: z.string().trim().max(10_000).optional(),
  mode: z.enum(['ONLINE', 'OFFLINE']),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  durationMinutes: z.number().int().min(1).max(600).optional(),
  /** Offline exams only; online exams derive it from their questions. */
  maxMarks: z.number().positive().max(10_000).optional(),
  passMarks: z.number().min(0).max(10_000).optional(),
  shuffleQuestions: z.boolean().default(false),
});

export const createExamSchema = examBase
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'Exam must end after it starts',
    path: ['endsAt'],
  })
  .refine((v) => v.mode === 'ONLINE' || v.maxMarks !== undefined, {
    message: 'Maximum marks are required for offline exams',
    path: ['maxMarks'],
  })
  .refine((v) => v.mode === 'OFFLINE' || v.durationMinutes !== undefined, {
    message: 'Duration is required for online exams',
    path: ['durationMinutes'],
  });
export type CreateExamInput = z.infer<typeof createExamSchema>;
export const updateExamSchema = examBase.omit({ batchId: true, mode: true }).partial();

export const saveAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: uuidSchema,
        optionIds: z.array(z.string().min(1).max(8)).max(10).optional(),
        value: z.number().optional(),
        text: z.string().max(5000).optional(),
      }),
    )
    .max(500),
});
export type SaveAnswersInput = z.infer<typeof saveAnswersSchema>;

export const offlineMarksSchema = z.object({
  marks: z
    .array(
      z.object({
        studentId: uuidSchema,
        score: z.number().min(0).max(10_000).nullable(),
        remarks: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(1000),
});

export const gradeAnswerSchema = z.object({
  awards: z
    .array(z.object({ questionId: uuidSchema, marks: z.number().min(0).max(100) }))
    .min(1)
    .max(500),
});

// ---------------------------------------------------------------------------
// Fees & payments (amounts in paise)
// ---------------------------------------------------------------------------

const paise = z.number().int().positive().max(100_000_000_00);

export const feePlanSchema = z.object({
  name: z.string().trim().min(3).max(120),
  courseId: uuidSchema.optional(),
  taxRatePercent: z.number().min(0).max(28).default(0),
  installments: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(100),
        amountPaise: paise,
        dueAfterDays: z.number().int().min(0).max(1100).default(0),
      }),
    )
    .min(1)
    .max(24),
});
export type FeePlanInput = z.infer<typeof feePlanSchema>;

export const createInvoiceSchema = z
  .object({
    studentId: uuidSchema,
    courseId: uuidSchema.optional(),
    title: z.string().trim().min(3).max(150),
    dueDate: z.iso.date(),
    lines: z
      .array(z.object({ description: z.string().trim().min(1).max(200), amountPaise: paise }))
      .min(1)
      .max(50),
    discountPaise: z.number().int().min(0).default(0),
    taxRatePercent: z.number().min(0).max(28).default(0),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.discountPaise <= v.lines.reduce((s, l) => s + l.amountPaise, 0), {
    message: 'Discount cannot exceed the subtotal',
    path: ['discountPaise'],
  });
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

export const invoicesFromPlanSchema = z.object({
  studentId: uuidSchema,
  feePlanId: uuidSchema,
  /** First instalment due-date base (defaults to today). */
  startDate: z.iso.date().optional(),
  discountPaise: z.number().int().min(0).default(0),
});

export const invoiceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  studentId: uuidSchema.optional(),
  status: z.enum(['ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED']).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const cancelInvoiceSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const recordPaymentSchema = z.object({
  amountPaise: paise,
  method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE']),
  reference: z.string().trim().max(120).optional(),
  paidAt: isoDateTimeSchema.optional(),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const verifyRazorpaySchema = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

export const refundSchema = z.object({
  amountPaise: paise,
  reason: z.string().trim().min(3).max(300),
});

export { z };

// ───────────────────────────── Course content (Phase 6) ─────────────────────────────

export const lessonTypeSchema = z.enum(['VIDEO', 'DOCUMENT', 'TEXT']);

export const courseModuleSchema = z.object({
  title: z.string().trim().min(1).max(150),
});

export const reorderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
});

export const createLessonSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    type: lessonTypeSchema,
    body: z.string().trim().max(100_000).nullish(),
    mediaId: z.uuid().nullish(),
    published: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'TEXT' && !v.body)
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'Text lessons need content' });
    if (v.type !== 'TEXT' && !v.mediaId)
      ctx.addIssue({ code: 'custom', path: ['mediaId'], message: 'Choose a file for this lesson' });
  });
export type CreateLessonInput = z.infer<typeof createLessonSchema>;

export const updateLessonSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  body: z.string().trim().max(100_000).nullish(),
  mediaId: z.uuid().nullish(),
  published: z.boolean().optional(),
});

export const lessonProgressSchema = z.object({
  positionSec: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600),
  completed: z.boolean().optional(),
});

export const studentDocumentTypeSchema = z.enum([
  'PHOTO',
  'ID_PROOF',
  'ADDRESS_PROOF',
  'MARKSHEET',
  'CERTIFICATE',
  'OTHER',
]);

// ------------------------------------------------------------------ AI assistant

export const aiAskSchema = z.object({
  courseId: z.uuid(),
  question: z.string().trim().min(3, 'Ask a question').max(2000),
  conversationId: z.uuid().optional(),
});
export type AiAskInput = z.infer<typeof aiAskSchema>;

export const aiAssistKindSchema = z.enum(['QUIZ', 'SUMMARY', 'LESSON_PLAN']);
export const aiAssistSchema = z.object({
  courseId: z.uuid(),
  kind: aiAssistKindSchema,
  topic: z.string().trim().min(3, 'Describe the topic').max(300),
  count: z.coerce.number().int().min(1).max(20).optional(),
  minutes: z.coerce.number().int().min(15).max(240).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type AiAssistInput = z.infer<typeof aiAssistSchema>;

// ------------------------------------------------------------------ analytics

export const analyticsRangeSchema = z.object({
  days: z.coerce.number().int().min(7).max(365).default(30),
});
