import type {
  BatchStatus,
  ClassMode,
  ClassSessionStatus,
  CourseStatus,
  StudentStatus,
  UserStatus,
  UserType,
} from './enums';
import type { Permission } from './permissions';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  type: UserType;
  status: UserStatus;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: Permission[];
  emailVerified: boolean;
  mfaEnabled: boolean;
  /** The user's role requires two-factor authentication. */
  mfaRequired: boolean;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  /** Only returned to native (mobile) clients. Web receives it as an HttpOnly cookie. */
  refreshToken?: string;
}

export interface LoginResponse {
  user: AuthUser;
  tokens: AuthTokens;
}

/** Returned by /auth/login instead of tokens when the account has two-factor authentication. */
export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaToken: string;
}

export interface MfaStatus {
  enabled: boolean;
  required: boolean;
  enforced: boolean;
  recoveryCodesRemaining: number;
}

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  platform: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface CourseDto {
  id: string;
  code: string;
  title: string;
  slug: string;
  description: string | null;
  category: string | null;
  durationWeeks: number | null;
  priceInPaise: number;
  status: CourseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface BatchDto {
  id: string;
  code: string;
  name: string;
  courseId: string;
  academicSessionId: string | null;
  classroomId: string | null;
  startDate: string;
  endDate: string | null;
  capacity: number | null;
  status: BatchStatus;
  studentCount?: number;
}

export interface StudentDto {
  id: string;
  studentCode: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: StudentStatus;
  admissionDate: string | null;
  dateOfBirth: string | null;
}

export interface TeacherDto {
  id: string;
  employeeCode: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  experienceYears: number | null;
  bio: string | null;
}

export interface ClassSessionDto {
  id: string;
  batchId: string;
  subjectId: string | null;
  teacherId: string;
  classroomId: string | null;
  startsAt: string;
  endsAt: string;
  mode: ClassMode;
  status: ClassSessionStatus;
  title: string | null;
  substituteForTeacherId: string | null;
}
