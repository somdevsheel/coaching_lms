import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../src/config/app-config.service';
import { LiveKitService, type RecordingInfo } from '../src/live/livekit';
import { StorageService } from '../src/media/storage';
import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { classAt, teachingFixture } from './fixtures';

/**
 * Stands in for LiveKit Egress: "recording" uploads a real MP4 to storage when stopped, so the
 * rest of the pipeline (FFmpeg → HLS → publish → playback) runs for real.
 */
class FakeEgress extends LiveKitService {
  storage!: StorageService;
  clip = '';
  started: { room: string; key: string; egressId: string }[] = [];
  stopped = new Set<string>();
  failNext = false;
  private failed = new Set<string>();

  override get recordingEnabled() {
    return true;
  }
  override async closeRoom() {}
  override async startRecording(room: string, key: string) {
    const egressId = `EG_${randomUUID()}`;
    this.started.push({ room, key, egressId });
    if (this.failNext) {
      this.failed.add(egressId);
      this.failNext = false;
    }
    return egressId;
  }
  override async stopRecording(egressId: string) {
    this.stopped.add(egressId);
    const s = this.started.find((x) => x.egressId === egressId)!;
    if (!this.failed.has(egressId)) await this.storage.putFile(s.key, this.clip, 'video/mp4');
  }
  override async recordingInfo(egressId: string): Promise<RecordingInfo> {
    if (this.failed.has(egressId)) return { state: 'failed', error: 'Egress ran out of disk' };
    if (!this.stopped.has(egressId)) return { state: 'active' };
    return { state: 'complete', sizeBytes: 1000, durationSec: 2 };
  }
}

describe('Live class recordings (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;
  const livekit = new FakeEgress({
    get: (k: string) =>
      ({
        LIVEKIT_URL: 'wss://live.example.test',
        LIVEKIT_API_KEY: 'APItestkey',
        LIVEKIT_API_SECRET: 'test-livekit-secret-0123456789abcdef',
      })[k],
  } as unknown as AppConfig);

  beforeAll(async () => {
    t = await createTestApp([{ provide: LiveKitService, useValue: livekit }]);
    livekit.storage = t.app.get(StorageService);
    admin = await staffWithRoles(t, ['institute_admin']);
    const dir = join(tmpdir(), `cip-rec-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    livekit.clip = join(dir, 'class.mp4');
    execFileSync('ffmpeg', [
      ...['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '2'],
      ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', livekit.clip],
    ]);
  }, 60_000);
  afterAll(() => t.close());

  const api = (method: 'get' | 'post' | 'delete', path: string, token: string) =>
    t.http[method](`/api/v1${path}`).set(auth(token));

  it('records a live class and publishes it to the batch when the class ends', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const other = await teachingFixture(t, admin, 1);
    const session = await classAt(t, admin, f, new Date(Date.now() - 5 * 60_000));

    // Not live yet: nothing to record, and students can't trigger recording.
    expect(
      (await api('post', `/live/sessions/${session.id}/recording`, f.teacherToken)).body,
    ).toMatchObject({ recording: false });
    expect((await api('post', `/live/sessions/${session.id}/recording`, stu.token)).status).toBe(
      404,
    );

    await api('post', `/live/sessions/${session.id}/join`, f.teacherToken);
    const start = await api('post', `/live/sessions/${session.id}/recording`, f.teacherToken);
    expect(start.body).toEqual({ recording: true });
    // Reconnects don't start a second recording.
    await api('post', `/live/sessions/${session.id}/recording`, f.teacherToken);
    expect(livekit.started.filter((s) => s.room === `class-${session.id}`)).toHaveLength(1);
    expect(livekit.started.at(-1)!.key).toMatch(
      /^recordings\/\d{4}\/\d{2}\/[0-9a-f-]{36}\/original\.mp4$/,
    );

    const status = await api('get', `/live/sessions/${session.id}`, stu.token);
    expect(status.body.recording).toEqual({ available: true, active: true });
    // In progress: hosts see it, students don't.
    expect((await api('get', '/recordings', f.teacherToken)).body[0]).toMatchObject({
      status: 'RECORDING',
      classSessionId: session.id,
    });
    expect((await api('get', '/recordings', stu.token)).body).toEqual([]);

    // Ending the class stops the recording; the MP4 is transcoded and published.
    expect((await api('post', `/live/sessions/${session.id}/end`, f.teacherToken)).status).toBe(
      200,
    );
    const list = await api('get', '/recordings', stu.token);
    expect(list.body).toHaveLength(1);
    const rec = list.body[0];
    expect(rec).toMatchObject({
      status: 'READY',
      batch: { id: f.batch.id },
      teacher: 'Ravi Kumar',
      title: 'Chemistry',
      durationSec: 2,
    });

    const play = await api('get', `/recordings/${rec.id}/playback`, stu.token);
    expect(play.status).toBe(200);
    const master = await t.http.get(new URL(play.body.url).pathname);
    expect(master.status).toBe(200);
    expect(master.text).toContain('#EXTM3U');

    // Students were told it's ready.
    const inbox = await api('get', '/notifications', stu.token);
    expect(inbox.body.items.map((n: { title: string }) => n.title)).toContain(
      'Class recording available',
    );

    // Another batch's student can't find it; students can't delete it.
    const outsider = other.students[0]!;
    expect((await api('get', '/recordings', outsider.token)).body).toEqual([]);
    expect((await api('get', `/recordings/${rec.id}`, outsider.token)).status).toBe(404);
    expect((await api('get', `/recordings/${rec.id}/playback`, outsider.token)).status).toBe(404);
    expect((await api('delete', `/recordings/${rec.id}`, stu.token)).status).toBe(404);
    expect((await api('get', `/recordings/${rec.id}`, stu.token)).body.canManage).toBe(false);

    // The teacher can take it down; the video goes with it.
    expect((await api('get', `/recordings/${rec.id}`, f.teacherToken)).body.canManage).toBe(true);
    expect((await api('delete', `/recordings/${rec.id}`, f.teacherToken)).status).toBe(204);
    expect((await api('get', '/recordings', stu.token)).body).toEqual([]);
    const row = await t.prisma.classRecording.findUniqueOrThrow({ where: { id: rec.id } });
    const media = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: row.mediaAssetId! } });
    expect(media.deletedAt).not.toBeNull();
    expect(media.sha256).not.toBe('0'.repeat(64));
  }, 60_000);

  it('reports a failed recording to the teacher only', async () => {
    const f = await teachingFixture(t, admin, 1);
    const session = await classAt(t, admin, f, new Date(Date.now() - 5 * 60_000));
    await api('post', `/live/sessions/${session.id}/join`, f.teacherToken);
    livekit.failNext = true;
    await api('post', `/live/sessions/${session.id}/recording`, f.teacherToken);
    await api('post', `/live/sessions/${session.id}/end`, f.teacherToken);

    const mine = (await api('get', '/recordings', f.teacherToken)).body.find(
      (r: { classSessionId: string }) => r.classSessionId === session.id,
    );
    expect(mine).toMatchObject({ status: 'FAILED', error: 'Egress ran out of disk' });
    expect((await api('get', '/recordings', f.students[0]!.token)).body).toEqual([]);
  }, 60_000);

  it('the sweep finishes recordings whose end event was missed', async () => {
    const f = await teachingFixture(t, admin, 1);
    const session = await classAt(t, admin, f, new Date(Date.now() - 5 * 60_000));
    await api('post', `/live/sessions/${session.id}/join`, f.teacherToken);
    await api('post', `/live/sessions/${session.id}/recording`, f.teacherToken);
    // The room ended without our end endpoint being called.
    await t.prisma.classSession.update({
      where: { id: session.id },
      data: { liveEndedAt: new Date(Date.now() - 10 * 60_000) },
    });
    const { RecordingsService } = await import('../src/live/recordings');
    expect(await t.app.get(RecordingsService).sweep()).toBe(1);
    const list = await api('get', '/recordings', f.students[0]!.token);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].status).toBe('READY');
  }, 60_000);
});
