import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Response } from 'supertest';
import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { teachingFixture } from './fixtures';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);

describe('Media, course content and documents (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;
  let video: Buffer;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await staffWithRoles(t, ['institute_admin']);
    // A real 2-second clip with audio, so the actual ffprobe/ffmpeg pipeline runs.
    const dir = join(tmpdir(), `cip-media-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    const out = join(dir, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=640x360:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      out,
    ]);
    video = readFileSync(out);
  }, 60_000);
  afterAll(() => t.close());

  const api = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    token: string,
    body?: object,
  ) => t.http[method](`/api/v1${path}`).set(auth(token)).send(body);

  const upload = (path: string, token: string, buf: Buffer, filename: string, fields = {}) => {
    const req = t.http.post(`/api/v1${path}`).set(auth(token));
    for (const [k, v] of Object.entries(fields)) req.field(k, v as string);
    return req.attach('file', buf, { filename });
  };

  /** GETs an absolute URL from the API as raw bytes, with no credentials. */
  const raw = (url: string): Promise<Response & { body: Buffer }> =>
    t.http
      .get(new URL(url).pathname)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }) as never;

  it('transcodes a lesson video to HLS and streams it only with a valid token', async () => {
    const f = await teachingFixture(t, admin, 1);
    const [student] = f.students;

    const up = await upload('/media/videos', f.teacherToken, video, 'Lecture 1.mp4');
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({ kind: 'VIDEO', status: 'UPLOADED' });
    expect(up.body.storageKey).toBeUndefined();
    // Tests transcode inline; in production a worker does this and the client polls.
    const ready = await api('get', `/media/${up.body.id}`, f.teacherToken);
    expect(ready.body).toMatchObject({ status: 'READY', durationSec: 2, height: 360, width: 640 });

    const mod = await api('post', `/courses/${f.course.id}/modules`, f.teacherToken, {
      title: 'Unit 1',
    });
    expect(mod.status).toBe(201);
    const lesson = await api('post', `/modules/${mod.body.id}/lessons`, f.teacherToken, {
      title: 'Atoms',
      type: 'VIDEO',
      mediaId: up.body.id,
      published: true,
    });
    expect(lesson.status).toBe(201);
    const draft = await api('post', `/modules/${mod.body.id}/lessons`, f.teacherToken, {
      title: 'Not yet',
      type: 'TEXT',
      body: 'Draft notes',
    });
    expect(draft.status).toBe(201);

    const content = await api('get', `/courses/${f.course.id}/content`, student!.token);
    expect(content.status).toBe(200);
    expect(content.body.canManage).toBe(false);
    expect(content.body.modules[0].lessons.map((l: { title: string }) => l.title)).toEqual([
      'Atoms',
    ]);
    expect((await api('get', `/lessons/${draft.body.id}`, student!.token)).status).toBe(404);

    const play = await api('post', `/lessons/${lesson.body.id}/playback`, student!.token);
    expect(play.status).toBe(200);
    const master = await raw(play.body.url);
    expect(master.status).toBe(200);
    expect(master.headers['content-type']).toContain('application/vnd.apple.mpegurl');
    expect(master.body.toString()).toContain('360/index.m3u8');

    const base = play.body.url.replace(/master\.m3u8$/, '');
    const playlist = await raw(`${base}360/index.m3u8`);
    expect(playlist.status).toBe(200);
    expect(playlist.body.toString()).toContain('seg_0000.ts');
    const seg = await raw(`${base}360/seg_0000.ts`);
    expect(seg.status).toBe(200);
    expect(seg.headers['content-type']).toBe('video/mp2t');
    expect(seg.body[0]).toBe(0x47); // MPEG-TS sync byte

    // Tampered token, path traversal and unknown files are all 404.
    const forged = play.body.url.replace(/\/hls\/([^.]+)\./, '/hls/$1x.');
    expect((await raw(forged)).status).toBe(404);
    expect((await raw(`${base}360/..%2F..%2Foriginal.mp4`)).status).toBe(404);
    expect((await raw(`${base}source`)).status).toBe(404);

    const progress = await api('put', `/lessons/${lesson.body.id}/progress`, student!.token, {
      positionSec: 2,
      completed: true,
    });
    expect(progress.status).toBe(200);
    expect(progress.body.completedAt).toBeTruthy();
    const mine = await api('get', '/my/courses', student!.token);
    expect(mine.body).toEqual([
      expect.objectContaining({ id: f.course.id, lessons: 1, completed: 1 }),
    ]);

    // Someone outside the course sees nothing.
    const other = await teachingFixture(t, admin, 1);
    expect((await api('get', `/lessons/${lesson.body.id}`, other.students[0]!.token)).status).toBe(
      404,
    );
    expect(
      (await api('post', `/lessons/${lesson.body.id}/playback`, other.teacherToken)).status,
    ).toBe(404);
    // Media in use cannot be deleted.
    expect((await api('delete', `/media/${up.body.id}`, f.teacherToken)).status).toBe(409);
  }, 120_000);

  it('validates uploads by content and enforces size and role limits', async () => {
    const f = await teachingFixture(t, admin, 1);
    const student = f.students[0]!;

    const spoofed = await upload(
      '/media/documents',
      f.teacherToken,
      Buffer.from('<html>'),
      'a.pdf',
    );
    expect(spoofed.status).toBe(415);
    const tooBig = await upload(
      '/media/documents',
      f.teacherToken,
      Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]),
      'big.pdf',
    );
    expect(tooBig.status).toBe(413);
    expect((await upload('/media/videos', student.token, video, 'x.mp4')).status).toBe(403);
    expect((await upload('/media/videos', f.teacherToken, PDF, 'x.mp4')).status).toBe(415);

    // Students cannot author content.
    expect(
      (await api('post', `/courses/${f.course.id}/modules`, student.token, { title: 'x' })).status,
    ).toBe(404);
    // Teachers of another course cannot either.
    const other = await teachingFixture(t, admin, 0);
    expect(
      (await api('post', `/courses/${f.course.id}/modules`, other.teacherToken, { title: 'x' }))
        .status,
    ).toBe(404);
  }, 60_000);

  it('serves lesson documents through expiring signed links', async () => {
    const f = await teachingFixture(t, admin, 1);
    const student = f.students[0]!;
    const doc = await upload('/media/documents', f.teacherToken, PDF, 'Notes – unit 1.pdf');
    expect(doc.status).toBe(201);
    expect(doc.body).toMatchObject({
      kind: 'DOCUMENT',
      status: 'READY',
      mimeType: 'application/pdf',
    });

    const mod = await api('post', `/courses/${f.course.id}/modules`, f.teacherToken, {
      title: 'U',
    });
    const lesson = await api('post', `/modules/${mod.body.id}/lessons`, f.teacherToken, {
      title: 'Notes',
      type: 'DOCUMENT',
      mediaId: doc.body.id,
      published: true,
    });
    expect(lesson.status).toBe(201);
    // A video lesson cannot point at a PDF.
    expect(
      (
        await api('post', `/modules/${mod.body.id}/lessons`, f.teacherToken, {
          title: 'Bad',
          type: 'VIDEO',
          mediaId: doc.body.id,
        })
      ).status,
    ).toBe(400);

    const link = await api('post', `/lessons/${lesson.body.id}/file-url`, student.token);
    expect(link.status).toBe(200);
    const file = await raw(link.body.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toContain("filename*=UTF-8''Notes%20%E2%80%93");
    expect(Buffer.compare(file.body, PDF)).toBe(0);
    expect((await raw(link.body.url.replace(/.$/, 'A'))).status).toBe(404);

    // Reorder: two modules swap places.
    const second = await api('post', `/courses/${f.course.id}/modules`, f.teacherToken, {
      title: 'V',
    });
    const reordered = await api('put', `/courses/${f.course.id}/modules/order`, f.teacherToken, {
      ids: [second.body.id, mod.body.id],
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.modules.map((m: { title: string }) => m.title)).toEqual(['V', 'U']);
    expect(
      (
        await api('put', `/courses/${f.course.id}/modules/order`, f.teacherToken, {
          ids: [mod.body.id],
        })
      ).status,
    ).toBe(400);
  });

  it('keeps student documents private to staff and the student', async () => {
    const f = await teachingFixture(t, admin, 2);
    const [owner, peer] = f.students;
    const up = await upload(`/students/${owner!.id}/documents`, admin.token, PNG, 'aadhaar.png', {
      type: 'ID_PROOF',
    });
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({ type: 'ID_PROOF', mimeType: 'image/png' });
    expect(
      (
        await upload(`/students/${owner!.id}/documents`, admin.token, PNG, 'x.png', {
          type: 'NOPE',
        })
      ).status,
    ).toBe(400);

    const own = await api('get', `/students/${owner!.id}/documents`, owner!.token);
    expect(own.status).toBe(200);
    expect(own.body).toHaveLength(1);
    expect((await api('get', `/students/${owner!.id}/documents`, peer!.token)).status).toBe(404);
    expect((await api('get', `/students/${owner!.id}/documents`, f.teacherToken)).status).toBe(404);
    expect(
      (
        await upload(`/students/${owner!.id}/documents`, owner!.token, PNG, 'x.png', {
          type: 'OTHER',
        })
      ).status,
    ).toBe(403);

    const link = await api(
      'post',
      `/students/${owner!.id}/documents/${up.body.id}/url`,
      owner!.token,
    );
    expect(link.status).toBe(200);
    expect((await raw(link.body.url)).status).toBe(200);

    const verified = await api(
      'patch',
      `/students/${owner!.id}/documents/${up.body.id}`,
      admin.token,
      {
        verified: true,
      },
    );
    expect(verified.body.verifiedAt).toBeTruthy();
    expect(
      (await api('delete', `/students/${owner!.id}/documents/${up.body.id}`, admin.token)).status,
    ).toBe(204);
    expect((await api('get', `/students/${owner!.id}/documents`, owner!.token)).body).toHaveLength(
      0,
    );
  });

  it('accepts assignment attachments from the submitting student only', async () => {
    const f = await teachingFixture(t, admin, 2);
    const [a, b] = f.students;
    const created = await api('post', '/assignments', f.teacherToken, {
      batchId: f.batch.id,
      title: 'Worksheet',
      instructions: 'Solve and upload',
      dueAt: new Date(Date.now() + 86400_000).toISOString(),
      maxMarks: 10,
    });
    const id = created.body.id;
    await api('post', `/assignments/${id}/publish`, f.teacherToken);

    const file = await upload(`/assignments/${id}/attachments`, a!.token, PDF, 'answers.pdf');
    expect(file.status).toBe(201);
    // Another student cannot submit someone else's upload.
    expect(
      (
        await api('put', `/assignments/${id}/submission`, b!.token, {
          attachmentIds: [file.body.id],
        })
      ).status,
    ).toBe(400);
    expect((await api('put', `/assignments/${id}/submission`, a!.token, {})).status).toBe(400);

    const sub = await api('put', `/assignments/${id}/submission`, a!.token, {
      attachmentIds: [file.body.id],
    });
    expect(sub.status).toBe(200);
    expect(sub.body.attachments).toHaveLength(1);

    const list = await api('get', `/assignments/${id}/submissions`, f.teacherToken);
    const row = list.body.rows.find((r: { studentId: string }) => r.studentId === a!.id);
    expect(row.submission.attachments[0].media.originalName).toBe('answers.pdf');

    const path = `/assignments/${id}/submissions/${sub.body.id}/attachments/${file.body.id}/url`;
    expect((await api('post', path, f.teacherToken)).status).toBe(200);
    expect((await api('post', path, a!.token)).status).toBe(200);
    expect((await api('post', path, b!.token)).status).toBe(404);
    // Submission uploads never show up in the course media library.
    const lib = await api('get', '/media', admin.token);
    expect(lib.body.find((m: { id: string }) => m.id === file.body.id)).toBeUndefined();
  });
});
