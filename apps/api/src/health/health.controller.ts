import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type Redis from 'ioredis';
import { PrismaService } from '../common/prisma/prisma.service';
import { REDIS } from '../common/redis/redis.module';
import { Public } from '../common/auth/decorators';

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Liveness: the process is up. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: dependencies reachable. Used by load balancers / orchestrators. */
  @Get('ready')
  async ready() {
    const checks: Record<string, 'up' | 'down'> = {};
    await Promise.all([
      this.prisma.$queryRaw`SELECT 1`
        .then(() => (checks.database = 'up'))
        .catch(() => (checks.database = 'down')),
      this.redis
        .ping()
        .then(() => (checks.redis = 'up'))
        .catch(() => (checks.redis = 'down')),
    ]);
    const ok = Object.values(checks).every((v) => v === 'up');
    if (!ok) throw new ServiceUnavailableException({ message: 'Not ready', details: checks });
    return { status: 'ok', checks };
  }
}
