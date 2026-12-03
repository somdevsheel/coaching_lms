import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { AppConfig } from '../config/app-config.service';
import { randomToken, sha256 } from '../common/util/crypto';
import type { AccessTokenClaims } from '../common/auth/guards';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  get accessTtl(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS');
  }

  get refreshTtlMs(): number {
    return this.config.get('REFRESH_TTL_DAYS') * 86400_000;
  }

  signAccess(userId: string, sessionId: string): Promise<string> {
    const claims: AccessTokenClaims = { sub: userId, sid: sessionId, typ: 'access' };
    return this.jwt.signAsync(claims, { expiresIn: this.accessTtl, algorithm: 'HS256' });
  }

  /** Issues a new opaque refresh token for a session; only its hash is stored. */
  async issueRefresh(
    tx: Prisma.TransactionClient,
    sessionId: string,
    expiresAt: Date,
  ): Promise<string> {
    const raw = randomToken(48);
    await tx.refreshToken.create({ data: { sessionId, tokenHash: sha256(raw), expiresAt } });
    return raw;
  }
}
