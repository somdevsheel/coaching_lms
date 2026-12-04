import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AccessToken,
  EgressClient,
  EgressStatus,
  EncodedFileOutput,
  EncodedFileType,
  EncodingOptionsPreset,
  RoomServiceClient,
  S3Upload,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { PERMISSIONS } from '@cip/shared-types';
import { AuthenticatedUser } from '../common/auth/decorators';
import { ScopeService } from '../common/auth/scope.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';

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

  /**
   * Recording needs a bucket LiveKit can upload to: the institute's S3-compatible storage with
   * explicit keys (LiveKit's servers cannot use this server's IAM role or local disk).
   */
  get recordingEnabled(): boolean {
    return (
      this.enabled &&
      this.config.get('LIVE_RECORDING_ENABLED') &&
      this.config.get('STORAGE_DRIVER') === 's3' &&
      Boolean(this.config.get('S3_ACCESS_KEY_ID') && this.config.get('S3_SECRET_ACCESS_KEY'))
    );
  }

  private egress(): EgressClient {
    return new EgressClient(
      this.url.replace(/^ws/, 'http'),
      this.config.get('LIVEKIT_API_KEY'),
      this.config.get('LIVEKIT_API_SECRET'),
    );
  }

  /** Starts a composite (speaker layout) MP4 recording of the room into storage at `key`. */
  async startRecording(room: string, key: string): Promise<string> {
    const file = new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: key,
      disableManifest: true,
      output: {
        case: 's3',
        value: new S3Upload({
          accessKey: this.config.get('S3_ACCESS_KEY_ID')!,
          secret: this.config.get('S3_SECRET_ACCESS_KEY')!,
          region: this.config.get('S3_REGION'),
          endpoint: this.config.get('S3_ENDPOINT') ?? '',
          bucket: this.config.get('S3_BUCKET')!,
          forcePathStyle: this.config.get('S3_FORCE_PATH_STYLE'),
        }),
      },
    });
    const info = await this.egress().startRoomCompositeEgress(room, file, {
      layout: 'speaker',
      // LiveKit's default is 720p, which blurs shared slides and whiteboards.
      encodingOptions:
        this.config.get('LIVE_RECORDING_QUALITY') === '720p'
          ? EncodingOptionsPreset.H264_720P_30
          : EncodingOptionsPreset.H264_1080P_30,
    });
    return info.egressId;
  }

  async stopRecording(egressId: string): Promise<void> {
    await this.egress().stopEgress(egressId);
  }

  /** Current state of a recording, normalised for the finaliser. */
  async recordingInfo(egressId: string): Promise<RecordingInfo> {
    const [info] = await this.egress().listEgress({ egressId });
    if (!info) return { state: 'failed', error: 'Recording not found on LiveKit' };
    const file = info.fileResults[0];
    switch (info.status) {
      case EgressStatus.EGRESS_COMPLETE:
        return {
          state: 'complete',
          sizeBytes: file ? Number(file.size) : undefined,
          // LiveKit reports durations in nanoseconds.
          durationSec: file ? Math.round(Number(file.duration) / 1e9) : undefined,
        };
      case EgressStatus.EGRESS_FAILED:
      case EgressStatus.EGRESS_ABORTED:
        return { state: 'failed', error: info.error || 'Recording failed' };
      default:
        return { state: 'active' };
    }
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

export type Role = 'host' | 'student';

/**
 * Host = the class teacher, another teacher of the batch, or staff with LIVE_CLASSES_START.
 * Student = a current member of the batch. Anyone else gets 404.
 */
export async function liveRole(
  prisma: PrismaService,
  scope: ScopeService,
  user: AuthenticatedUser,
  s: { teacherId: string; batchId: string },
): Promise<Role> {
  if (user.permissions.has(PERMISSIONS.LIVE_CLASSES_START)) return 'host';
  const teacherId = await scope.teacherId(user);
  if (teacherId) {
    if (teacherId === s.teacherId) return 'host';
    const assigned = await prisma.batchTeacher.findFirst({
      where: { batchId: s.batchId, teacherId },
    });
    if (assigned) return 'host';
  }
  if (await scope.studentInBatch(user, s.batchId)) return 'student';
  throw new NotFoundException('Class not found');
}

export type RecordingInfo =
  | { state: 'active' }
  | { state: 'complete'; sizeBytes?: number; durationSec?: number }
  | { state: 'failed'; error: string };
