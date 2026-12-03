import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, User, VerificationPurpose } from '@prisma/client';
import * as argon2 from 'argon2';
import type { LoginResponse, MfaChallengeResponse, SessionInfo } from '@cip/shared-types';
import {
  phoneSchema,
  type LoginInput,
  type MfaLoginInput,
  type RegisterStudentInput,
} from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { AccountsService, ARGON2_OPTIONS } from '../users/accounts.service';
import { AuditService } from '../audit/audit.service';
import { AccessResolver } from '../common/auth/access-resolver.service';
import { Messenger } from '../notifications/notifications.module';
import { randomOtp, randomToken, sha256 } from '../common/util/crypto';
import { TokenService } from './token.service';
import { MfaService } from './mfa.service';

export type LoginSuccess = LoginResponse & { refreshToken: string };

export interface ClientMeta {
  ipAddress?: string;
  userAgent?: string;
  deviceName?: string;
  platform?: 'web' | 'ios' | 'android';
}

const EMAIL_VERIFY_TTL_MS = 24 * 3600_000;
const PASSWORD_RESET_TTL_MS = 30 * 60_000;
const INVITE_TTL_MS = 7 * 24 * 3600_000;
const OTP_TTL_MS = 10 * 60_000;
const OTP_MAX_ATTEMPTS = 5;
/** Concurrent refreshes (e.g. two browser tabs) within this window are not treated as token theft. */
const REFRESH_REUSE_GRACE_MS = 10_000;

/** Pre-computed hash so that unknown identifiers cost the same time as wrong passwords. */
let dummyHash: Promise<string> | undefined;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly accounts: AccountsService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly access: AccessResolver,
    private readonly messenger: Messenger,
    private readonly mfa: MfaService,
  ) {
    dummyHash ??= argon2.hash('not-a-real-password-0', ARGON2_OPTIONS);
  }

  // -------------------------------------------------------------------------
  // Registration & verification
  // -------------------------------------------------------------------------

  /**
   * Student self-registration. The response is identical whether or not the identifier is
   * already registered (prevents account enumeration); existing owners get a notice instead.
   */
  async registerStudent(input: RegisterStudentInput): Promise<{ verification: 'email' | 'phone' }> {
    const verification = input.email ? 'email' : 'phone';
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(input.email ? [{ email: input.email }] : []),
          ...(input.phone ? [{ phone: input.phone }] : []),
        ],
      },
    });
    if (existing) {
      if (input.email && existing.email) {
        await this.messenger.sendMail({
          to: input.email,
          subject: 'Registration attempt',
          text: 'Someone tried to register with this email address, which already has an account. If this was you, sign in or reset your password.',
        });
      }
      return { verification };
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await this.accounts.createAccount(tx, {
        type: 'STUDENT',
        email: input.email,
        phone: input.phone,
        password: input.password,
        firstName: input.firstName,
        lastName: input.lastName,
        dateOfBirth: input.dateOfBirth,
        roleKeys: ['student'],
        status: 'PENDING_VERIFICATION',
        privacyConsent: true,
      });
      const seq = await this.prisma.nextSequence(tx, 'student_code_seq');
      const student = await tx.student.create({
        data: { userId: created.id, studentCode: studentCode(seq), status: 'INQUIRY' },
      });
      await tx.studentStatusHistory.create({
        data: { studentId: student.id, toStatus: 'INQUIRY', reason: 'Self registration' },
      });
      await this.audit.log(
        {
          action: 'auth.register',
          entityType: 'user',
          entityId: created.id,
          actorUserId: created.id,
        },
        tx,
      );
      return created;
    });

    if (input.email) await this.sendEmailVerification(user);
    else await this.sendPhoneOtp(user.id, user.phone!);
    return { verification };
  }

  async sendEmailVerification(user: Pick<User, 'id' | 'email'>): Promise<void> {
    if (!user.email) return;
    const raw = await this.createToken(user.id, 'EMAIL_VERIFY', EMAIL_VERIFY_TTL_MS, user.email);
    const link = `${this.config.get('APP_PUBLIC_URL')}/verify-email?token=${encodeURIComponent(raw)}`;
    await this.messenger.sendMail({
      to: user.email,
      subject: 'Verify your email address',
      text: `Welcome! Confirm your email address by opening this link (valid for 24 hours):\n\n${link}\n\nIf you did not create an account, ignore this email.`,
    });
  }

  async resendVerification(identifier: string): Promise<void> {
    const user = await this.findByIdentifier(identifier);
    if (!user || user.status !== 'PENDING_VERIFICATION') return;
    if (user.email && !user.emailVerifiedAt) await this.sendEmailVerification(user);
    else if (user.phone && !user.phoneVerifiedAt) await this.sendPhoneOtp(user.id, user.phone);
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const token = await this.consumeToken('EMAIL_VERIFY', rawToken);
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: token.userId } });
      if (token.target && user.email?.toLowerCase() !== token.target.toLowerCase()) {
        throw new BadRequestException('This verification link is no longer valid');
      }
      await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: new Date(),
          status: user.status === 'PENDING_VERIFICATION' ? 'ACTIVE' : user.status,
        },
      });
      await this.audit.log(
        {
          action: 'auth.email_verified',
          entityType: 'user',
          entityId: user.id,
          actorUserId: user.id,
        },
        tx,
      );
    });
  }

  async sendPhoneOtp(userId: string, phone: string): Promise<void> {
    const code = randomOtp();
    await this.prisma.verificationToken.updateMany({
      where: { userId, purpose: 'PHONE_OTP', consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await this.prisma.verificationToken.create({
      data: {
        userId,
        purpose: 'PHONE_OTP',
        tokenHash: sha256(`${userId}:${code}`),
        target: phone,
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    await this.messenger.sendSms({
      to: phone,
      body: `Your verification code is ${code}. It expires in 10 minutes.`,
    });
  }

  async requestPhoneOtp(phone: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user || user.phoneVerifiedAt || user.deletedAt) return; // no enumeration
    await this.sendPhoneOtp(user.id, phone);
  }

  async verifyPhoneOtp(phone: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    const invalid = new BadRequestException('Invalid or expired code');
    if (!user) throw invalid;
    const token = await this.prisma.verificationToken.findFirst({
      where: {
        userId: user.id,
        purpose: 'PHONE_OTP',
        consumedAt: null,
        expiresAt: { gt: new Date() },
        target: phone,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!token || token.attempts >= OTP_MAX_ATTEMPTS) throw invalid;
    if (token.tokenHash !== sha256(`${user.id}:${code}`)) {
      await this.prisma.verificationToken.update({
        where: { id: token.id },
        data: { attempts: { increment: 1 } },
      });
      throw invalid;
    }
    await this.prisma.$transaction([
      this.prisma.verificationToken.update({
        where: { id: token.id },
        data: { consumedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          phoneVerifiedAt: new Date(),
          status: user.status === 'PENDING_VERIFICATION' ? 'ACTIVE' : user.status,
        },
      }),
    ]);
    await this.audit.log({
      action: 'auth.phone_verified',
      entityType: 'user',
      entityId: user.id,
      actorUserId: user.id,
    });
  }

  // -------------------------------------------------------------------------
  // Login / sessions
  // -------------------------------------------------------------------------

  async login(input: LoginInput, meta: ClientMeta): Promise<LoginSuccess | MfaChallengeResponse> {
    const user = await this.findByIdentifier(input.identifier);
    const fail = async (reason: string, userId?: string) => {
      await this.recordLogin(input.identifier, false, reason, meta, userId);
      return new UnauthorizedException('Invalid credentials');
    };

    if (!user || !user.passwordHash || user.deletedAt) {
      await argon2.verify(await dummyHash!, input.password).catch(() => false);
      throw await fail('unknown_identifier', user?.id);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.recordLogin(input.identifier, false, 'locked', meta, user.id);
      throw new ForbiddenException({
        message:
          'Account temporarily locked after repeated failed sign-in attempts. Try again later or reset your password.',
        code: 'ACCOUNT_LOCKED',
      });
    }
    const ok = await argon2.verify(user.passwordHash, input.password).catch(() => false);
    if (!ok) {
      const failures = user.failedLoginCount + 1;
      const max = this.config.get('LOGIN_MAX_FAILURES');
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failures,
          lockedUntil:
            failures >= max
              ? new Date(Date.now() + this.config.get('LOGIN_LOCK_MINUTES') * 60_000)
              : null,
        },
      });
      if (failures >= max) {
        await this.audit.log({
          action: 'auth.account_locked',
          entityType: 'user',
          entityId: user.id,
          actorUserId: user.id,
        });
      }
      throw await fail('bad_password', user.id);
    }
    if (user.status === 'PENDING_VERIFICATION') {
      await this.recordLogin(input.identifier, false, 'unverified', meta, user.id);
      throw new ForbiddenException({
        message: 'Please verify your email or phone number first',
        code: 'NOT_VERIFIED',
      });
    }
    if (user.status !== 'ACTIVE') {
      await this.recordLogin(
        input.identifier,
        false,
        `status_${user.status.toLowerCase()}`,
        meta,
        user.id,
      );
      throw new ForbiddenException({
        message: 'This account is not active. Contact the institute office.',
        code: 'ACCOUNT_DISABLED',
      });
    }
    if (argon2.needsRehash(user.passwordHash, ARGON2_OPTIONS)) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await argon2.hash(input.password, ARGON2_OPTIONS) },
      });
    }

    if (user.mfaEnabled) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
      return {
        mfaRequired: true,
        mfaToken: await this.mfa.createChallenge(user.id, input.identifier),
      };
    }
    return this.finishLogin(user.id, input.identifier, meta, input);
  }

  /** Second step of sign-in for accounts with two-factor authentication. */
  async completeMfaLogin(input: MfaLoginInput, meta: ClientMeta): Promise<LoginSuccess> {
    let challenge;
    try {
      challenge = await this.mfa.completeChallenge(input.mfaToken, input);
    } catch (err) {
      await this.recordLogin('mfa', false, 'mfa_invalid', meta);
      throw err;
    }
    const user = await this.prisma.user.findUnique({ where: { id: challenge.userId } });
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) {
      throw new ForbiddenException({
        message: 'This account is not active. Contact the institute office.',
        code: 'ACCOUNT_DISABLED',
      });
    }
    return this.finishLogin(user.id, challenge.identifier, meta, input);
  }

  private async finishLogin(
    userId: string,
    identifier: string,
    meta: ClientMeta,
    client: { deviceName?: string; platform?: ClientMeta['platform'] },
  ): Promise<LoginSuccess> {
    const { accessToken, refreshToken } = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
      });
      return this.createSession(tx, userId, {
        ...meta,
        deviceName: client.deviceName,
        platform: client.platform,
      });
    });
    await this.recordLogin(identifier, true, null, meta, userId);

    return {
      user: await this.accounts.getAuthUser(userId),
      tokens: { accessToken, accessTokenExpiresIn: this.tokens.accessTtl },
      refreshToken,
    };
  }

  private async createSession(tx: Prisma.TransactionClient, userId: string, meta: ClientMeta) {
    const expiresAt = new Date(Date.now() + this.tokens.refreshTtlMs);
    const session = await tx.userSession.create({
      data: {
        userId,
        expiresAt,
        deviceName: meta.deviceName?.slice(0, 100),
        platform: meta.platform,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent?.slice(0, 400),
      },
    });
    const refreshToken = await this.tokens.issueRefresh(tx, session.id, expiresAt);
    const accessToken = await this.tokens.signAccess(userId, session.id);
    return { accessToken, refreshToken, sessionId: session.id };
  }

  /** Rotates a refresh token. Re-use of a rotated token revokes the session (theft detection). */
  async refresh(
    rawToken: string,
    meta: ClientMeta,
  ): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
    const invalid = new UnauthorizedException('Invalid refresh token');
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      include: { session: { include: { user: { select: { status: true, deletedAt: true } } } } },
    });
    if (!record) throw invalid;
    const { session } = record;

    if (record.rotatedAt) {
      if (Date.now() - record.rotatedAt.getTime() > REFRESH_REUSE_GRACE_MS) {
        await this.revokeSession(session.userId, session.id, 'refresh_token_reuse');
        this.logger.warn(
          { userId: session.userId, sessionId: session.id },
          'Refresh token reuse detected; session revoked',
        );
      }
      throw invalid;
    }
    if (
      session.revokedAt ||
      record.expiresAt < new Date() ||
      session.user.status !== 'ACTIVE' ||
      session.user.deletedAt
    ) {
      throw invalid;
    }

    return this.prisma.$transaction(async (tx) => {
      // Conditional update makes rotation atomic under concurrent requests.
      const rotated = await tx.refreshToken.updateMany({
        where: { id: record.id, rotatedAt: null },
        data: { rotatedAt: new Date() },
      });
      if (rotated.count !== 1) throw invalid;
      const expiresAt = new Date(Date.now() + this.tokens.refreshTtlMs);
      await tx.userSession.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date(), expiresAt, ipAddress: meta.ipAddress ?? session.ipAddress },
      });
      const refreshToken = await this.tokens.issueRefresh(tx, session.id, expiresAt);
      const accessToken = await this.tokens.signAccess(session.userId, session.id);
      return { accessToken, refreshToken, expiresIn: this.tokens.accessTtl };
    });
  }

  async revokeSession(userId: string, sessionId: string, reason: string): Promise<boolean> {
    const res = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    await this.access.invalidateUser(userId);
    if (res.count) {
      await this.audit.log({
        action: 'auth.session_revoked',
        entityType: 'session',
        entityId: sessionId,
        after: { reason },
      });
    }
    return res.count > 0;
  }

  async revokeAllSessions(
    userId: string,
    reason: string,
    exceptSessionId?: string,
  ): Promise<number> {
    const res = await this.prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    await this.access.invalidateUser(userId);
    return res.count;
  }

  async listSessions(userId: string, currentSessionId: string): Promise<SessionInfo[]> {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
    });
    return sessions.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      platform: s.platform,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      current: s.id === currentSessionId,
    }));
  }

  async loginHistory(userId: string) {
    return this.prisma.loginHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        success: true,
        reason: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Passwords
  // -------------------------------------------------------------------------

  /** Always succeeds from the caller's perspective (no enumeration). */
  async forgotPassword(identifier: string): Promise<void> {
    const user = await this.findByIdentifier(identifier);
    if (!user || user.deletedAt || user.status === 'DEACTIVATED') return;
    await this.sendPasswordLink(user, 'reset');
  }

  /** Sends a set-password link. `invite` is used for staff/teacher/student accounts created by admins. */
  async sendPasswordLink(
    user: Pick<User, 'id' | 'email' | 'phone'>,
    kind: 'reset' | 'invite',
  ): Promise<void> {
    const ttl = kind === 'invite' ? INVITE_TTL_MS : PASSWORD_RESET_TTL_MS;
    const raw = await this.createToken(
      user.id,
      'PASSWORD_RESET',
      ttl,
      user.email ?? user.phone ?? undefined,
    );
    const link = `${this.config.get('APP_PUBLIC_URL')}/reset-password?token=${encodeURIComponent(raw)}`;
    if (user.email) {
      await this.messenger.sendMail(
        kind === 'invite'
          ? {
              to: user.email,
              subject: 'Your institute account is ready',
              text: `An account has been created for you. Set your password using this link (valid for 7 days):\n\n${link}`,
            }
          : {
              to: user.email,
              subject: 'Reset your password',
              text: `Use this link to reset your password (valid for 30 minutes):\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
            },
      );
    } else if (user.phone) {
      await this.messenger.sendSms({ to: user.phone, body: `Set your password: ${link}` });
    }
  }

  async resetPassword(rawToken: string, password: string): Promise<void> {
    const token = await this.consumeToken('PASSWORD_RESET', rawToken);
    const userId = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: token.userId } });
      const viaEmail = Boolean(
        token.target && user.email && token.target.toLowerCase() === user.email.toLowerCase(),
      );
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await this.accounts.hashPassword(password),
          failedLoginCount: 0,
          lockedUntil: null,
          mustChangePassword: false,
          // Receiving the link proves control of the address it was sent to.
          ...(viaEmail && !user.emailVerifiedAt ? { emailVerifiedAt: new Date() } : {}),
          ...(user.status === 'PENDING_VERIFICATION' ? { status: 'ACTIVE' as const } : {}),
        },
      });
      await tx.verificationToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: user.id,
          actorUserId: user.id,
        },
        tx,
      );
      return user.id;
    });
    await this.revokeAllSessions(userId, 'password_reset');
  }

  async changePassword(
    userId: string,
    sessionId: string,
    current: string,
    next: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (
      !user.passwordHash ||
      !(await argon2.verify(user.passwordHash, current).catch(() => false))
    ) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await this.accounts.hashPassword(next), mustChangePassword: false },
    });
    await this.revokeAllSessions(userId, 'password_changed', sessionId);
    await this.audit.log({ action: 'auth.password_changed', entityType: 'user', entityId: userId });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async findByIdentifier(identifier: string): Promise<User | null> {
    const value = identifier.trim();
    if (value.includes('@'))
      return this.prisma.user.findUnique({ where: { email: value.toLowerCase() } });
    const phone = phoneSchema.safeParse(value);
    if (!phone.success) return null;
    return this.prisma.user.findUnique({ where: { phone: phone.data } });
  }

  private async createToken(
    userId: string,
    purpose: VerificationPurpose,
    ttlMs: number,
    target?: string,
  ): Promise<string> {
    const raw = randomToken(32);
    await this.prisma.verificationToken.create({
      data: {
        userId,
        purpose,
        tokenHash: sha256(raw),
        target,
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });
    return raw;
  }

  private async consumeToken(purpose: VerificationPurpose, raw: string) {
    const tokenHash = sha256(raw);
    const token = await this.prisma.verificationToken.findUnique({
      where: { purpose_tokenHash: { purpose, tokenHash } },
    });
    if (!token || token.consumedAt || token.expiresAt < new Date()) {
      throw new BadRequestException('This link is invalid or has expired');
    }
    const res = await this.prisma.verificationToken.updateMany({
      where: { id: token.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (res.count !== 1) throw new BadRequestException('This link is invalid or has expired');
    return token;
  }

  private async recordLogin(
    identifier: string,
    success: boolean,
    reason: string | null,
    meta: ClientMeta,
    userId?: string,
  ) {
    await this.prisma.loginHistory.create({
      data: {
        userId: userId ?? null,
        identifier: identifier.slice(0, 254),
        success,
        reason,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent?.slice(0, 400),
      },
    });
  }
}

export function studentCode(seq: number): string {
  return `STU${new Date().getFullYear()}${String(seq).padStart(5, '0')}`;
}
