import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import type { Permission, UserType } from '@cip/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import type { AuthenticatedUser } from './decorators';

interface CachedPrincipal {
  type: UserType;
  roles: string[];
  permissions: Permission[];
  sessionExpiresAt: number;
  mfaEnabled: boolean;
}

const CACHE_TTL_SECONDS = 60;

/**
 * Resolves (and caches) a principal from user id + session id.
 * Cache entries are invalidated explicitly whenever roles, permissions, user status or sessions
 * change, so the TTL is only a safety net.
 */
@Injectable()
export class AccessResolver {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private key(userId: string, sessionId: string): string {
    return `principal:${userId}:${sessionId}`;
  }

  async resolve(userId: string, sessionId: string): Promise<AuthenticatedUser | null> {
    const cacheKey = this.key(userId, sessionId);
    const cached = await this.redis.get(cacheKey);
    let principal: CachedPrincipal | null = null;
    if (cached === 'revoked') return null;
    if (cached) {
      principal = JSON.parse(cached) as CachedPrincipal;
    } else {
      principal = await this.load(userId, sessionId);
      await this.redis.set(
        cacheKey,
        principal ? JSON.stringify(principal) : 'revoked',
        'EX',
        CACHE_TTL_SECONDS,
      );
    }
    if (!principal || principal.sessionExpiresAt < Date.now()) return null;
    return {
      id: userId,
      sessionId,
      type: principal.type,
      roles: principal.roles,
      permissions: new Set(principal.permissions),
      mfaEnabled: principal.mfaEnabled ?? false,
    };
  }

  private async load(userId: string, sessionId: string): Promise<CachedPrincipal | null> {
    const session = await this.prisma.userSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        expiresAt: true,
        user: {
          select: {
            type: true,
            status: true,
            deletedAt: true,
            mfaEnabled: true,
            roles: {
              select: {
                role: {
                  select: {
                    key: true,
                    permissions: { select: { permission: { select: { key: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!session || session.user.status !== 'ACTIVE' || session.user.deletedAt) return null;
    const roles = session.user.roles.map((r) => r.role.key);
    const permissions = [
      ...new Set(
        session.user.roles.flatMap((r) =>
          r.role.permissions.map((p) => p.permission.key as Permission),
        ),
      ),
    ];
    return {
      type: session.user.type,
      roles,
      permissions,
      sessionExpiresAt: session.expiresAt.getTime(),
      mfaEnabled: session.user.mfaEnabled,
    };
  }

  /** Drop cached principals for a user (all sessions). Call after any role/status/session change. */
  async invalidateUser(userId: string): Promise<void> {
    const prefix = this.redis.options.keyPrefix ?? '';
    const stream = this.redis.scanStream({ match: `${prefix}principal:${userId}:*`, count: 200 });
    for await (const keys of stream as AsyncIterable<string[]>) {
      if (keys.length) await this.redis.del(...keys.map((k) => k.slice(prefix.length)));
    }
  }

  /** Invalidate every cached principal holding a role (after role permission edits). */
  async invalidateRole(roleId: string): Promise<void> {
    const users = await this.prisma.userRole.findMany({
      where: { roleId },
      select: { userId: true },
    });
    for (const u of users) await this.invalidateUser(u.userId);
  }
}
