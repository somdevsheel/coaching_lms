import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import { paginationQuerySchema, z } from '@cip/validation';
import { PrismaService } from '../common/prisma/prisma.service';
import { RequestContext } from '../common/context/request-context';
import { RequirePermissions } from '../common/auth/decorators';
import { ApiZodQuery, ZQuery } from '../common/zod/zod';
import { pageArgs, paginated } from '../common/util/pagination';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  actorUserId?: string | null;
}

/** Fields that must never be written to the audit log. */
const REDACT = new Set([
  'passwordHash',
  'password',
  'tokenHash',
  'token',
  'refreshToken',
  'mfaSecret',
]);

function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        REDACT.has(k) ? '[REDACTED]' : redact(v),
      ]),
    );
  }
  return value;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Record an audit entry. Pass `tx` to write inside the same transaction as the change so the
   * audit trail can never disagree with the data.
   */
  async log(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const ctx = RequestContext.get();
    const data: Prisma.AuditLogCreateInput = {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      actorUserId: entry.actorUserId ?? ctx?.userId ?? null,
      before: (redact(entry.before) as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      after: (redact(entry.after) as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      ipAddress: ctx?.ipAddress,
      requestId: ctx?.requestId,
    };
    try {
      await (tx ?? this.prisma).auditLog.create({ data });
    } catch (err) {
      if (tx) throw err; // let the surrounding transaction fail rather than lose the audit record
      this.logger.error({ err, action: entry.action }, 'Failed to write audit log');
    }
  }
}

const auditQuerySchema = paginationQuerySchema.extend({
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(64).optional(),
  actorUserId: z.uuid().optional(),
  action: z.string().max(80).optional(),
});

@ApiTags('audit')
@ApiBearerAuth()
@Controller({ path: 'audit-logs', version: '1' })
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiZodQuery(auditQuerySchema)
  async list(@ZQuery(auditQuerySchema) q: z.infer<typeof auditQuerySchema>) {
    const where: Prisma.AuditLogWhereInput = {
      entityType: q.entityType,
      entityId: q.entityId,
      actorUserId: q.actorUserId,
      action: q.action,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q) }),
      this.prisma.auditLog.count({ where }),
    ]);
    // Resolve actor names for display; the log keeps only the user id.
    const ids = [...new Set(items.map((i) => i.actorUserId).filter((x): x is string => !!x))];
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            email: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));
    const withActors = items.map((i) => {
      const u = i.actorUserId ? byId.get(i.actorUserId) : undefined;
      return {
        ...i,
        actor: u
          ? {
              name: u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : null,
              email: u.email,
            }
          : null,
      };
    });
    return paginated(withActors, total, q);
  }
}

@Global()
@Module({ providers: [AuditService], controllers: [AuditController], exports: [AuditService] })
export class AuditModule {}
