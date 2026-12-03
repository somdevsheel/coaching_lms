/** Shapes of API list rows used by several pages. */
export interface BatchRow {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate: string;
  endDate: string | null;
  capacity: number | null;
  course: { id: string; code: string; title: string };
  classroom: { name: string } | null;
  academicSession: { name: string } | null;
  _count: { students: number };
}

export interface AssignmentRow {
  id: string;
  title: string;
  instructions: string;
  dueAt: string;
  maxMarks: number;
  allowLate: boolean;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
  batch: { id: string; code: string; name: string };
  subject: { id: string; code: string; name: string } | null;
  _count?: { submissions: number };
  mySubmission?: SubmissionRow | null;
}

export interface SubmissionRow {
  id: string;
  text: string | null;
  submittedAt: string;
  late: boolean;
  marks: string | null;
  feedback: string | null;
  gradedAt: string | null;
  attachments?: { media: { id: string; originalName: string; mimeType: string } }[];
}

export interface ExamRow {
  id: string;
  title: string;
  instructions: string | null;
  mode: 'ONLINE' | 'OFFLINE';
  startsAt: string;
  endsAt: string;
  durationMinutes: number | null;
  maxMarks: string | number;
  passMarks: string | number | null;
  status: 'DRAFT' | 'PUBLISHED' | 'RESULTS_PUBLISHED';
  batch: { id: string; code: string; name: string };
  subject: { id: string; code: string; name: string } | null;
  _count?: { questions: number; attempts: number };
}

/** Converts a datetime-local input value (institute time) to an ISO instant. */
export const localToIso = (v: string) => (v ? `${v}:00+05:30` : '');

export interface InvoiceRow {
  id: string;
  invoiceNo: string;
  title: string;
  issueDate: string;
  dueDate: string;
  subtotalPaise: number;
  discountPaise: number;
  taxRatePercent: string;
  taxPaise: number;
  totalPaise: number;
  paidPaise: number;
  balancePaise: number;
  overdue: boolean;
  status: 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  notes?: string | null;
  cancelReason?: string | null;
  student?: {
    id: string;
    studentCode: string;
    user: {
      email: string | null;
      phone: string | null;
      profile: { firstName: string; lastName: string } | null;
    };
  };
  lines?: { id: string; description: string; amountPaise: number }[];
  payments?: PaymentRow[];
}

export interface PaymentRow {
  id: string;
  receiptNo: string;
  amountPaise: number;
  refundedPaise: number;
  method: string;
  status: string;
  reference: string | null;
  paidAt: string;
  refunds?: {
    id: string;
    amountPaise: number;
    reason: string;
    status: string;
    createdAt: string;
  }[];
}

export interface MediaRow {
  id: string;
  kind: 'VIDEO' | 'DOCUMENT' | 'IMAGE';
  status: 'UPLOADED' | 'PROCESSING' | 'READY' | 'FAILED';
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  error: string | null;
  createdAt: string;
}

export interface LessonRow {
  id: string;
  moduleId: string;
  title: string;
  type: 'VIDEO' | 'DOCUMENT' | 'TEXT';
  position: number;
  published: boolean;
  mediaId: string | null;
  media: Pick<
    MediaRow,
    'id' | 'kind' | 'status' | 'originalName' | 'mimeType' | 'durationSec'
  > | null;
  progress?: { positionSec: number; completedAt: string | null } | null;
}

export interface CourseContent {
  course: { id: string; code: string; title: string; status: string };
  canManage: boolean;
  modules: { id: string; title: string; position: number; lessons: LessonRow[] }[];
}

export interface SignedUrl {
  url: string;
  expiresAt: string;
}

export const formatBytes = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;

export const formatDuration = (sec: number | null | undefined) => {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
};
