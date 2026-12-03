import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Post,
  Query,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  OnGatewayConnection,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import Redis from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { AllowWithoutMfa, AuthenticatedUser, CurrentUser } from '../common/auth/decorators';
import { AccessResolver } from '../common/auth/access-resolver.service';
import type { AccessTokenClaims } from '../common/auth/guards';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { Messenger, QUEUE_CONNECTION } from './notifications.module';

export interface NotificationInput {
  title: string;
  body: string;
  link?: string;
}

/**
 * In-app notifications: stored per user (the inbox), pushed live to open web/mobile sessions over
 * WebSocket (via Redis pub/sub so it works across API replicas), and sent as mobile push.
 */
@Injectable()
export class Inbox implements OnModuleDestroy {
  private readonly logger = new Logger('Inbox');
  private readonly pub: Redis;
  readonly channel: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messenger: Messenger,
    config: AppConfig,
    @Inject(QUEUE_CONNECTION) connection: Redis,
  ) {
    this.pub = connection.duplicate();
    this.channel = `${config.get('REDIS_KEY_PREFIX')}notifications`;
  }

  /** Never throws: a failed notification must not fail the action that caused it. */
  async notify(userIds: string[], n: NotificationInput): Promise<void> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    try {
      const createdAt = new Date();
      await this.prisma.notification.createMany({
        data: ids.map((userId) => ({ userId, ...n, createdAt })),
      });
      await this.pub.publish(this.channel, JSON.stringify({ userIds: ids, ...n, createdAt }));
      const tokens = await this.prisma.pushToken.findMany({
        where: { userId: { in: ids } },
        select: { token: true },
      });
      if (tokens.length)
        await this.messenger.sendPush({
          to: tokens.map((t) => t.token),
          title: n.title,
          body: n.body,
          data: n.link ? { link: n.link } : undefined,
        });
    } catch (err) {
      this.logger.error({ err, title: n.title }, 'Notification failed');
    }
  }

  /** User ids of the active students in a batch. */
  async batchStudentUserIds(batchId: string): Promise<string[]> {
    const rows = await this.prisma.batchStudent.findMany({
      where: { batchId, leftAt: null },
      select: { student: { select: { userId: true } } },
    });
    return rows.map((r) => r.student.userId);
  }

  async list(userId: string, before?: Date) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, ...(before ? { createdAt: { lt: before } } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  async markRead(userId: string, ids?: string[]) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  async onModuleDestroy(): Promise<void> {
    await this.pub.quit().catch(() => undefined);
  }
}

@ApiTags('notifications')
@ApiBearerAuth()
@AllowWithoutMfa()
@Controller({ path: 'notifications', version: '1' })
export class NotificationsController {
  constructor(
    private readonly inbox: Inbox,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query('before') before?: string) {
    const d = before ? new Date(before) : undefined;
    if (d && Number.isNaN(d.getTime())) throw new BadRequestException('Invalid "before" date');
    return this.inbox.list(user.id, d);
  }

  @Post('read')
  @HttpCode(200)
  read(@CurrentUser() user: AuthenticatedUser, @Body('ids') ids?: unknown) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string')))
      throw new BadRequestException('ids must be a list of notification ids');
    return this.inbox.markRead(user.id, ids as string[] | undefined);
  }

  /** Registers this device for push. A token moves to whoever signed in on the device last. */
  @Post('push-tokens')
  @HttpCode(204)
  async register(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { token?: unknown; platform?: unknown },
  ) {
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const platform = body.platform === 'ios' || body.platform === 'android' ? body.platform : null;
    if (!/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,100}\]$/.test(token) || !platform)
      throw new BadRequestException('Expected an Expo push token and platform ios/android');
    await this.prisma.pushToken.upsert({
      where: { token },
      create: { token, platform, userId: user.id },
      update: { userId: user.id, platform, lastSeenAt: new Date() },
    });
  }

  @Delete('push-tokens')
  @HttpCode(204)
  async unregister(@CurrentUser() user: AuthenticatedUser, @Body('token') token?: unknown) {
    if (typeof token !== 'string') throw new BadRequestException('token is required');
    await this.prisma.pushToken.deleteMany({ where: { token, userId: user.id } });
  }
}

/**
 * Live delivery. Clients connect to /ws with `auth: { token: <access token> }` (websocket transport
 * only). The socket is closed when the access token expires; clients reconnect with a fresh one.
 */
@WebSocketGateway({ path: '/ws', transports: ['websocket'], cors: false, serveClient: false })
export class NotificationsGateway implements OnGatewayInit, OnGatewayConnection, OnModuleDestroy {
  private readonly logger = new Logger('NotificationsGateway');
  @WebSocketServer() server!: Server;
  private sub?: Redis;

  constructor(
    private readonly jwt: JwtService,
    private readonly access: AccessResolver,
    private readonly inbox: Inbox,
    @Inject(QUEUE_CONNECTION) private readonly connection: Redis,
  ) {}

  afterInit(): void {
    this.sub = this.connection.duplicate();
    void this.sub.subscribe(this.inbox.channel);
    this.sub.on('message', (_channel, raw: string) => {
      try {
        const { userIds, ...n } = JSON.parse(raw) as { userIds: string[] } & NotificationInput;
        for (const id of userIds) this.server.to(`user:${id}`).emit('notification', n);
      } catch (err) {
        this.logger.warn({ err }, 'Bad notification message');
      }
    });
  }

  async handleConnection(client: Socket): Promise<void> {
    const token = (client.handshake.auth as { token?: unknown })?.token;
    try {
      if (typeof token !== 'string') throw new Error('missing token');
      const claims = await this.jwt.verifyAsync<AccessTokenClaims & { exp: number }>(token, {
        algorithms: ['HS256'],
      });
      if (claims.typ !== 'access') throw new Error('wrong token type');
      const user = await this.access.resolve(claims.sub, claims.sid);
      if (!user) throw new Error('session revoked');
      await client.join(`user:${user.id}`);
      const ms = claims.exp * 1000 - Date.now();
      const timer = setTimeout(() => client.disconnect(true), Math.max(0, ms));
      client.on('disconnect', () => clearTimeout(timer));
      client.emit('ready', { userId: user.id });
    } catch {
      client.emit('unauthorized');
      client.disconnect(true);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.sub?.quit().catch(() => undefined);
  }
}
