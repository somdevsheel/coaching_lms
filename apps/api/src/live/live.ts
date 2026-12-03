import {
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { AccessToken, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import { PERMISSIONS } from '@cip/shared-types';
import { AuthenticatedUser, CurrentUser, Public } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { Inbox } from '../notifications/inbox';

/** Hosts may open the room this long before the scheduled start. */
const HOST_EARLY_MS = 15 * 60_000;
/** Rooms stay joinable this long after the scheduled end (classes overrun). */
const LATE_MS = 30 * 60_000;

export const roomName = (sessionId: string) => `class-${sessionId}`;

/** Thin wrapper over the LiveKit server SDK, so tests can substitute the room API. */
@Injectable()
export class LiveKitService {
  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return Boolean(this.config.get('LIVEKIT_URL'));
  }

  get url(): string {
    return this.config.get('LIVEKIT_URL')!;
  }

  async token(opts: {
    identity: string;
    name: string;
    room: string;
    host: boolean;
    ttlSec: number;
  }): Promise<string> {
    const at = new AccessToken(
      this.config.get('LIVEKIT_API_KEY'),
      this.config.get('LIVEKIT_API_SECRET'),
      {
        identity: opts.identity,
        name: opts.name,
        ttl: opts.ttlSec,
        metadata: JSON.stringify({ role: opts.host ? 'host' : 'student' }),
      },
    );
    at.addGrant({
      roomJoin: true,
      room: opts.room,
      canSubscribe: true,
      // Students listen and use chat/raise-hand (data); hosts present.
      canPublish: opts.host,
      canPublishData: true,
      roomAdmin: opts.host,
    });
    return at.toJwt();
  }

  receiver(): WebhookReceiver {
    return new WebhookReceiver(
      this.config.get('LIVEKIT_API_KEY')!,
      this.config.get('LIVEKIT_API_SECRET')!,
    );
  }

  async closeRoom(room: string): Promise<void> {
    const http = this.url.replace(/^ws/, 'http');
    await new RoomServiceClient(
      http,
      this.config.get('LIVEKIT_API_KEY'),
      this.config.get('LIVEKIT_API_SECRET'),
    ).deleteRoom(room);
  }
}

type Role = 'host' | 'student';

@Injectable()
export class LiveClassesService {
  private readonly logger = new Logger('LiveClasses');
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ScopeService,
    private readonly livekit: LiveKitService,
    private readonly inbox: Inbox,
  ) {}

  private async load(id: string) {
    const s = await this.prisma.classSession.findUnique({
      where: { id },
      include: {
        batch: { select: { id: true, code: true, name: true } },
        subject: { select: { name: true } },
      },
    });
    if (!s) throw new NotFoundException('Class not found');
    return s;
  }

  /** Host = the class teacher, another teacher of the batch, or staff with LIVE_CLASSES_START. */
  private async roleFor(
    user: AuthenticatedUser,
    s: { teacherId: string; batchId: string },
  ): Promise<Role> {
    if (user.permissions.has(PERMISSIONS.LIVE_CLASSES_START)) return 'host';
    const teacherId = await this.scope.teacherId(user);
    if (teacherId) {
      if (teacherId === s.teacherId) return 'host';
      const assigned = await this.prisma.batchTeacher.findFirst({
        where: { batchId: s.batchId, teacherId },
      });
      if (assigned) return 'host';
    }
    if (await this.scope.studentInBatch(user, s.batchId)) return 'student';
    throw new NotFoundException('Class not found');
  }

  private state(
    s: {
      startsAt: Date;
      endsAt: Date;
      status: string;
      mode: string;
      liveStartedAt: Date | null;
      liveEndedAt: Date | null;
    },
    role: Role,
    now = Date.now(),
  ) {
    const online = s.mode !== 'OFFLINE';
    const live = Boolean(s.liveStartedAt && !s.liveEndedAt);
    const open =
      online &&
      s.status === 'SCHEDULED' &&
      !s.liveEndedAt &&
      now >= s.startsAt.getTime() - HOST_EARLY_MS &&
      now <= s.endsAt.getTime() + LATE_MS;
    return { online, live, canJoin: open && (role === 'host' || live) };
  }

  async status(user: AuthenticatedUser, id: string) {
    const s = await this.load(id);
    const role = await this.roleFor(user, s);
    return {
      id: s.id,
      title: s.title ?? s.subject?.name ?? 'Class',
      batch: s.batch,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      mode: s.mode,
      status: s.status,
      role,
      configured: this.livekit.enabled,
      liveStartedAt: s.liveStartedAt,
      liveEndedAt: s.liveEndedAt,
      ...this.state(s, role),
    };
  }

  async join(user: AuthenticatedUser, id: string) {
    const s = await this.load(id);
    const role = await this.roleFor(user, s);
    if (!this.livekit.enabled)
      throw new ServiceUnavailableException('Live classes are not configured');
    const st = this.state(s, role);
    if (!st.online) throw new ConflictException('This is an in-person class');
    if (!st.canJoin)
      throw new ConflictException(
        role === 'student' && st.online && !s.liveEndedAt && s.status === 'SCHEDULED'
          ? 'The class has not started yet. You can join once your teacher starts it.'
          : 'This class is not open for joining',
      );
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId: user.id },
      select: { firstName: true, lastName: true },
    });
    const name = profile ? `${profile.firstName} ${profile.lastName}`.trim() : 'Participant';
    const ttlSec = Math.max(3600, Math.ceil((s.endsAt.getTime() + LATE_MS - Date.now()) / 1000));
    const token = await this.livekit.token({
      identity: user.id,
      name,
      room: roomName(s.id),
      host: role === 'host',
      ttlSec,
    });

    if (role === 'host' && !s.liveStartedAt) {
      const started = await this.prisma.classSession.updateMany({
        where: { id: s.id, liveStartedAt: null },
        data: { liveStartedAt: new Date() },
      });
      if (started.count)
        await this.inbox.notify(await this.inbox.batchStudentUserIds(s.batchId), {
          title: 'Class is live',
          body: `${s.title ?? s.subject?.name ?? 'Your class'} (${s.batch.name}) has started. Join now.`,
          link: `/live/${s.id}`,
        });
    }
    return { url: this.livekit.url, token, room: roomName(s.id), role };
  }

  async end(user: AuthenticatedUser, id: string) {
    const s = await this.load(id);
    if ((await this.roleFor(user, s)) !== 'host') throw new NotFoundException('Class not found');
    if (!s.liveStartedAt || s.liveEndedAt) throw new ConflictException('The class is not live');
    await this.prisma.classSession.update({ where: { id }, data: { liveEndedAt: new Date() } });
    await this.prisma.liveParticipation.updateMany({
      where: { classSessionId: id, leftAt: null },
      data: { leftAt: new Date() },
    });
    // Disconnect everyone. Best effort: the room also closes on its own once empty.
    await this.livekit
      .closeRoom(roomName(id))
      .catch((err) => this.logger.warn({ err, id }, 'Could not close LiveKit room'));
    return this.status(user, id);
  }

  /** Minutes each student spent in the live room (from LiveKit webhooks). */
  async participation(user: AuthenticatedUser, id: string) {
    const s = await this.load(id);
    if ((await this.roleFor(user, s)) !== 'host') throw new NotFoundException('Class not found');
    return liveSecondsByUser(this.prisma, id);
  }

  async webhook(raw: Buffer | undefined, authorization: string | undefined) {
    if (!this.livekit.enabled)
      throw new ServiceUnavailableException('Live classes are not configured');
    if (!raw || !authorization) throw new UnauthorizedException('Missing signature');
    const evt = await this.livekit
      .receiver()
      .receive(raw.toString('utf8'), authorization)
      .catch(() => {
        throw new UnauthorizedException('Invalid signature');
      });
    const sessionId = evt.room?.name?.match(/^class-([0-9a-f-]{36})$/)?.[1];
    if (!sessionId) return { ignored: true };
    if (evt.id) {
      try {
        await this.prisma.webhookEvent.create({
          data: {
            id: `lk:${evt.id}`.slice(0, 80),
            provider: 'livekit',
            type: evt.event,
            payload: {
              room: evt.room?.name ?? null,
              participant: evt.participant?.identity ?? null,
            },
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
          return { duplicate: true };
        throw err;
      }
    }
    const at = evt.createdAt ? new Date(Number(evt.createdAt) * 1000) : new Date();
    const p = evt.participant;
    const session = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      select: { id: true },
    });
    if (!session) return { ignored: true };
    switch (evt.event) {
      case 'participant_joined':
        if (p?.sid && /^[0-9a-f-]{36}$/.test(p.identity))
          await this.prisma.liveParticipation.upsert({
            where: { participantSid: p.sid },
            create: {
              classSessionId: sessionId,
              userId: p.identity,
              participantSid: p.sid,
              joinedAt: at,
            },
            update: {},
          });
        break;
      case 'participant_left':
      case 'participant_connection_aborted':
        if (p?.sid)
          await this.prisma.liveParticipation.updateMany({
            where: { participantSid: p.sid, leftAt: null },
            data: { leftAt: at },
          });
        break;
      case 'room_finished':
        await this.prisma.liveParticipation.updateMany({
          where: { classSessionId: sessionId, leftAt: null },
          data: { leftAt: at },
        });
        await this.prisma.classSession.updateMany({
          where: { id: sessionId, liveStartedAt: { not: null }, liveEndedAt: null },
          data: { liveEndedAt: at },
        });
        break;
      default:
        break;
    }
    return { ok: true };
  }
}

/** Total seconds per user in a session's live room; open stretches count up to now. */
export async function liveSecondsByUser(
  prisma: PrismaService,
  sessionId: string,
): Promise<Record<string, number>> {
  const rows = await prisma.liveParticipation.findMany({ where: { classSessionId: sessionId } });
  const out: Record<string, number> = {};
  const now = Date.now();
  for (const r of rows) {
    const end = r.leftAt?.getTime() ?? now;
    out[r.userId] =
      (out[r.userId] ?? 0) + Math.max(0, Math.round((end - r.joinedAt.getTime()) / 1000));
  }
  return out;
}

@ApiTags('live classes')
@ApiBearerAuth()
@Controller({ path: 'live', version: '1' })
export class LiveController {
  constructor(private readonly live: LiveClassesService) {}

  @Get('sessions/:id')
  status(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.live.status(user, id);
  }

  @Post('sessions/:id/join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.live.join(user, id);
  }

  @Post('sessions/:id/end')
  @HttpCode(200)
  end(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.live.end(user, id);
  }

  @Get('sessions/:id/participation')
  participation(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.live.participation(user, id);
  }

  /** LiveKit webhook (configure <API_PUBLIC_URL>/api/v1/live/webhook in LiveKit). */
  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('authorization') authorization?: string) {
    return this.live.webhook(
      req.rawBody,
      authorization ?? (req.headers['authorize'] as string | undefined),
    );
  }
}
