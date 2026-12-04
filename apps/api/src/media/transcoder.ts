import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface ProbeResult {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export interface Rendition {
  height: number;
  videoKbps: number;
  audioKbps: number;
}

/** Ladder used for course videos: lecture content compresses well, so bitrates are modest. */
export const LADDER: Rendition[] = [
  // 240p keeps classes watchable on weak mobile data.
  { height: 240, videoKbps: 300, audioKbps: 64 },
  { height: 360, videoKbps: 700, audioKbps: 96 },
  { height: 480, videoKbps: 1200, audioKbps: 96 },
  { height: 720, videoKbps: 2500, audioKbps: 128 },
  { height: 1080, videoKbps: 4500, audioKbps: 128 },
];

/** Renditions at or below the source height (never upscale); at least one. */
export function pickRenditions(sourceHeight: number): Rendition[] {
  const fit = LADDER.filter((r) => r.height <= sourceHeight);
  if (fit.length) return fit;
  const h = Math.max(144, sourceHeight - (sourceHeight % 2));
  return [{ height: h, videoKbps: 500, audioKbps: 96 }];
}

export function masterPlaylist(renditions: Rendition[], aspect: number): string {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  for (const r of renditions) {
    const width = Math.round((r.height * aspect) / 2) * 2;
    const bandwidth = Math.round((r.videoKbps * 1.1 + r.audioKbps) * 1000);
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${r.height},CODECS="avc1.4d401f,mp4a.40.2"`,
      `${r.height}/index.m3u8`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    // Arguments are passed as an array (no shell), so file names cannot inject commands.
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => {
      err += d.toString();
      if (err.length > 20_000) err = err.slice(-10_000);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise(out);
      else
        reject(
          new Error(
            `${cmd} failed (${signal ? `killed by ${signal}` : `exit ${code}`}): ${err.trim().split('\n').slice(-3).join(' | ')}`,
          ),
        );
    });
  });
}

export async function probe(ffprobe: string, input: string): Promise<ProbeResult> {
  const out = await run(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', input],
    60_000,
  );
  const data = JSON.parse(out) as {
    streams?: {
      codec_type?: string;
      width?: number;
      height?: number;
      tags?: { rotate?: string };
    }[];
    format?: { duration?: string };
  };
  const video = data.streams?.find((s) => s.codec_type === 'video');
  if (!video?.width || !video.height) throw new Error('The file has no video stream');
  const rotated = Math.abs(Number(video.tags?.rotate ?? 0)) % 180 === 90;
  const durationSec = Math.round(Number(data.format?.duration ?? 0));
  if (!durationSec) throw new Error('Could not read the video duration');
  return {
    durationSec,
    width: rotated ? video.height : video.width,
    height: rotated ? video.width : video.height,
    hasAudio: Boolean(data.streams?.some((s) => s.codec_type === 'audio')),
  };
}

/**
 * Transcodes `input` into `<outDir>/<height>/index.m3u8` + segments for each rendition, and
 * writes `<outDir>/master.m3u8`. H.264/AAC in MPEG-TS segments plays everywhere: hls.js on
 * desktop/Android browsers, natively on iOS/Safari, and in expo-video.
 */
export async function transcodeToHls(
  ffmpeg: string,
  input: string,
  outDir: string,
  info: ProbeResult,
): Promise<Rendition[]> {
  const renditions = pickRenditions(info.height);
  // Generous ceiling: CPU-only veryfast encodes run well above real time.
  const timeoutMs = Math.max(10 * 60_000, info.durationSec * 3 * 1000 * renditions.length);
  // One pass: decode the source once and fan out to every rendition (re-decoding a long 1080p
  // recording per rendition multiplied the processing time).
  const split = renditions.map((_, i) => `[v${i}]`).join('');
  const filter = [
    `[0:v:0]split=${renditions.length}${split}`,
    ...renditions.map((r, i) => `[v${i}]scale=-2:${r.height}[o${i}]`),
  ].join(';');
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-filter_complex', filter];
  for (const [i, r] of renditions.entries()) {
    const dir = join(outDir, String(r.height));
    await mkdir(dir, { recursive: true });
    args.push(
      '-map',
      `[o${i}]`,
      ...(info.hasAudio ? ['-map', '0:a:0'] : []),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-profile:v',
      'main',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '23',
      '-maxrate',
      `${r.videoKbps}k`,
      '-bufsize',
      `${r.videoKbps * 2}k`,
      // Keyframe every 2 s so 6 s segments cut cleanly at the same points in every rendition.
      '-force_key_frames',
      'expr:gte(t,n_forced*2)',
      '-sc_threshold',
      '0',
      ...(info.hasAudio ? ['-c:a', 'aac', '-b:a', `${r.audioKbps}k`, '-ac', '2'] : []),
      '-f',
      'hls',
      '-hls_time',
      '6',
      '-hls_playlist_type',
      'vod',
      '-hls_segment_filename',
      join(dir, 'seg_%04d.ts'),
      join(dir, 'index.m3u8'),
    );
  }
  await run(ffmpeg, args, timeoutMs);
  await writeFile(
    join(outDir, 'master.m3u8'),
    masterPlaylist(renditions, info.width / info.height),
  );
  return renditions;
}
