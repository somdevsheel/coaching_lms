import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import type Redis from 'ioredis';
import { MFA_REQUIRED_ROLES, type SystemRole } from '@cip/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { REDIS } from '../common/redis/redis.module';
import { AppConfig } from '../config/app-config.service';
import { AuditService } from '../audit/audit.service';
import { AccessResolver } from '../common/auth/access-resolver.service';
import { SecretBox } from '../common/util/secret-box';
import { base32Encode, newTotpSecret, otpauthUrl, verifyTotp } from '../common/util/totp';
import { randomToken, sha256 } from '../common/util/crypto';

const CHALLENGE_TTL_SECONDS = 300;
const CHALLENGE_MAX_ATTEMPTS = 5;
const RECOVERY_CODE_COUNT = 10;

export interface MfaFactor {
  code?: string;
  recoveryCode?: string;
}

interface Challenge {
  userId: string;
  identifier: string;
  attempts: number;
}

const normaliseRecovery = (c: string) => c.replace(/[\s-]/g, '').toLowerCase();

@Injectable()
export class MfaService {
  private readonly box: SecretBox;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly access: AccessResolver,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.box = new SecretBox(config.get('DATA_ENCRYPTION_KEY'));
  }

  static isRequiredFor(roles: string[]): boolean {
    return roles.some((r) => MFA_REQUIRED_ROLES.includes(r as SystemRole));
  }

  async status(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        mfaEnabled: true,
        roles: { select: { role: { select: { key: true } } } },
        _count: { select: { mfaRecoveryCodes: { where: { usedAt: null } } } },
      },
    });
    return {
      enabled: user.mfaEnabled,
      required: MfaService.isRequiredFor(user.roles.map((r) => r.role.key)),
      enforced: this.config.mfaEnforced,
      recoveryCodesRemaining: user.mfaEnabled ? user._count.mfaRecoveryCodes : 0,
    };
  }

  /** Starts (or restarts) enrolment: a new pending secret, shown once to the user. */
  async beginSetup(userId: string, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, phone: true, passwordHash: true, mfaEnabled: true },
    });
    await this.assertPassword(user.passwordHash, password);
    if (user.mfaEnabled) throw new ConflictException('Two-factor authentication is already on');
    const secret = newTotpSecret();
    await this.prisma.userMfa.upsert({
      where: { userId },
      create: { userId, pendingSecretEnc: this.box.seal(secret) },
      update: { pendingSecretEnc: this.box.seal(secret) },
    });
    return {
      secret: base32Encode(secret),
      otpauthUrl: otpauthUrl(
        secret,
        user.email ?? user.phone ?? userId,
        this.config.get('MFA_ISSUER'),
      ),
    };
  }

  /** Confirms enrolment with a code from the authenticator app and issues recovery codes. */
  async enable(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (!mfa?.pendingSecretEnc) throw new BadRequestException('Start two-factor setup first');
    const secret = this.box.open(mfa.pendingSecretEnc);
    const step = verifyTotp(secret, code);
    if (step === null)
      throw new BadRequestException({
        message: 'That code is not valid. Check the time on your phone and try again.',
        code: 'MFA_INVALID',
      });

    const codes = this.generateRecoveryCodes();
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.update({
        where: { userId },
        data: {
          secretEnc: mfa.pendingSecretEnc,
          pendingSecretEnc: null,
          enabledAt: new Date(),
          lastUsedStep: BigInt(step),
        },
      });
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.mfaRecoveryCode.createMany({
        data: codes.map((c) => ({ userId, codeHash: sha256(normaliseRecovery(c)) })),
      });
      await this.audit.log(
        { action: 'auth.mfa_enabled', entityType: 'user', entityId: userId },
        tx,
      );
    });
    await this.access.invalidateUser(userId);
    return { recoveryCodes: codes };
  }

  async disable(userId: string, password: string, factor: MfaFactor, roles: string[]) {
    if (this.config.mfaEnforced && MfaService.isRequiredFor(roles)) {
      throw new ForbiddenException('Two-factor authentication is mandatory for your role');
    }
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });
    await this.assertPassword(user.passwordHash, password);
    if (!(await this.verifyFactor(userId, factor)))
      throw new BadRequestException({ message: 'Invalid code', code: 'MFA_INVALID' });
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.deleteMany({ where: { userId } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: false } });
      await this.audit.log(
        { action: 'auth.mfa_disabled', entityType: 'user', entityId: userId },
        tx,
      );
    });
    await this.access.invalidateUser(userId);
  }

  async regenerateRecoveryCodes(
    userId: string,
    code: string,
  ): Promise<{ recoveryCodes: string[] }> {
    if (!(await this.verifyFactor(userId, { code })))
      throw new BadRequestException({ message: 'Invalid code', code: 'MFA_INVALID' });
    const codes = this.generateRecoveryCodes();
    await this.prisma.$transaction(async (tx) => {
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.mfaRecoveryCode.createMany({
        data: codes.map((c) => ({ userId, codeHash: sha256(normaliseRecovery(c)) })),
      });
      await this.audit.log(
        { action: 'auth.mfa_recovery_regenerated', entityType: 'user', entityId: userId },
        tx,
      );
    });
    return { recoveryCodes: codes };
  }

  /**
   * Verifies a TOTP code (replay-protected via an atomic step update) or consumes a recovery code.
   */
  async verifyFactor(userId: string, factor: MfaFactor): Promise<boolean> {
    if (factor.recoveryCode) {
      const res = await this.prisma.mfaRecoveryCode.updateMany({
        where: { userId, codeHash: sha256(normaliseRecovery(factor.recoveryCode)), usedAt: null },
        data: { usedAt: new Date() },
      });
      if (res.count === 1) {
        await this.audit.log({
          action: 'auth.mfa_recovery_used',
          entityType: 'user',
          entityId: userId,
        });
        return true;
      }
      return false;
    }
    if (!factor.code) return false;
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (!mfa?.secretEnc) return false;
    const last = mfa.lastUsedStep === null ? null : Number(mfa.lastUsedStep);
    const step = verifyTotp(this.box.open(mfa.secretEnc), factor.code, { afterStep: last });
    if (step === null) return false;
    const res = await this.prisma.userMfa.updateMany({
      where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] },
      data: { lastUsedStep: BigInt(step) },
    });
    return res.count === 1;
  }

  // ------------------------------------------------------------------ login challenge

  async createChallenge(userId: string, identifier: string): Promise<string> {
    const token = randomToken(32);
    const value: Challenge = { userId, identifier, attempts: 0 };
    await this.redis.set(
      this.challengeKey(token),
      JSON.stringify(value),
      'EX',
      CHALLENGE_TTL_SECONDS,
    );
    return token;
  }

  /** Validates the second factor for a pending login; the challenge is single-use. */
  async completeChallenge(token: string, factor: MfaFactor): Promise<Challenge> {
    const key = this.challengeKey(token);
    const raw = await this.redis.get(key);
    const expired = new UnauthorizedException({
      message: 'Sign-in expired. Please sign in again.',
      code: 'MFA_CHALLENGE_EXPIRED',
    });
    if (!raw) throw expired;
    const challenge = JSON.parse(raw) as Challenge;
    if (await this.verifyFactor(challenge.userId, factor)) {
      // Single use: only the caller that deletes the key may continue.
      if ((await this.redis.del(key)) !== 1) throw expired;
      return challenge;
    }
    challenge.attempts += 1;
    if (challenge.attempts >= CHALLENGE_MAX_ATTEMPTS) await this.redis.del(key);
    else await this.redis.set(key, JSON.stringify(challenge), 'KEEPTTL');
    throw new UnauthorizedException({ message: 'Invalid verification code', code: 'MFA_INVALID' });
  }

  // ------------------------------------------------------------------ helpers

  private challengeKey(token: string) {
    return `mfa:challenge:${sha256(token)}`;
  }

  private generateRecoveryCodes(): string[] {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const raw = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('');
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
  }

  private async assertPassword(hash: string | null, password: string) {
    if (!hash || !(await argon2.verify(hash, password).catch(() => false))) {
      throw new ForbiddenException({
        message: 'Current password is incorrect',
        code: 'BAD_PASSWORD',
      });
    }
  }
}
