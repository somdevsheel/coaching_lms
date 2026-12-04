'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { errorMessage } from '@/lib/api';
import type { SignedUrl } from '@/lib/types';
import { ErrorState, Loading } from './ui';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const SPEED_KEY = 'player-speed';
const QUALITY_KEY = 'player-quality';
const barBtn =
  'inline-flex h-8 items-center gap-1 rounded-md px-2 transition-colors hover:bg-white/10 focus-visible:outline-white';
const barSelect =
  'h-8 rounded-md border border-white/15 bg-neutral-800 px-2 text-xs text-white hover:border-white/30 focus:outline-none focus:ring-2 focus:ring-white/40 disabled:opacity-60';

const label = (h: number) => (h >= 720 ? `${h}p HD` : `${h}p`);

function savedSpeed(): number {
  const v = Number(localStorage.getItem(SPEED_KEY));
  return SPEEDS.includes(v) ? v : 1;
}
function savedQuality(): number | null {
  const v = Number(localStorage.getItem(QUALITY_KEY));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * HLS player: hls.js (Media Source) where available, with a quality menu; native HLS on iOS. The playback URL
 * carries a short-lived token; when it expires mid-session a fresh one is fetched and playback
 * resumes from the same position.
 */
export function VideoPlayer({
  getUrl,
  startAt = 0,
  onProgress,
  onEnded,
}: {
  getUrl: () => Promise<SignedUrl>;
  startAt?: number;
  onProgress?: (sec: number) => void;
  onEnded?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<import('hls.js').default | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  /** Heights available for manual selection (hls.js only; Safari picks quality itself). */
  const [levels, setLevels] = useState<number[]>([]);
  /** -1 = automatic. Index into hls.levels. */
  const [quality, setQuality] = useState(-1);
  /** Height currently playing (shown next to "Auto"). */
  const [playing, setPlaying] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const getUrlRef = useRef(getUrl);
  getUrlRef.current = getUrl;
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  useEffect(() => {
    let destroyed = false;
    let hls: import('hls.js').default | null = null;
    const el = video.current!;
    let resumeAt = startAt;

    async function load() {
      const { url } = await getUrlRef.current();
      if (destroyed) return;
      const seek = () => {
        if (resumeAt > 0 && resumeAt < (el.duration || Infinity) - 5) el.currentTime = resumeAt;
        el.playbackRate = savedSpeed();
        setSpeed(el.playbackRate);
        setReady(true);
      };
      const Hls = (await import('hls.js')).default;
      if (destroyed) return;
      // Prefer hls.js wherever Media Source works: it gives the quality menu. Recent Chrome
      // also plays HLS natively but then offers no quality control, so native playback is only
      // the fallback (iOS Safari, which has no Media Source on iPhone).
      if (!Hls.isSupported()) {
        if (!el.canPlayType('application/vnd.apple.mpegurl'))
          throw new Error('This browser cannot play the video');
        el.src = url;
        el.addEventListener('loadedmetadata', seek, { once: true });
        return;
      }
      hls?.destroy();
      hls = new Hls({
        maxBufferLength: 30,
        // hls.js assumes a 0.5 Mbps link until it has measured one, so it always opened at
        // 360p. Assume a typical broadband link instead; it still steps down if that's wrong.
        abrEwmaDefaultEstimate: 3_000_000,
      });
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        const heights = data.levels.map((l) => l.height);
        setLevels(heights);
        // Reapply the viewer's preferred quality if this video has it.
        const want = savedQuality();
        const idx = want ? heights.indexOf(want) : -1;
        hls!.currentLevel = idx;
        setQuality(idx);
        seek();
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        setPlaying(hls!.levels[data.level]?.height ?? null);
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        // Expired token → 404 on the next segment: fetch a new URL and continue where we were.
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          resumeAt = el.currentTime;
          void load().catch((err) => setError(errorMessage(err)));
        } else setError('Playback failed. Reload the page to try again.');
      });
      hls.loadSource(url);
      hls.attachMedia(el);
    }
    load().catch((err) => setError(errorMessage(err)));

    let last = 0;
    const tick = () => {
      const t = Math.floor(el.currentTime);
      if (Math.abs(t - last) >= 15) {
        last = t;
        progressRef.current?.(t);
      }
    };
    el.addEventListener('timeupdate', tick);
    return () => {
      destroyed = true;
      el.removeEventListener('timeupdate', tick);
      hls?.destroy();
      hlsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const skip = (sec: number) => {
    const el = video.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || Infinity, el.currentTime + sec));
  };
  const changeSpeed = (v: number) => {
    if (video.current) video.current.playbackRate = v;
    setSpeed(v);
    localStorage.setItem(SPEED_KEY, String(v));
  };
  const changeQuality = (idx: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    // currentLevel switches immediately (flushes the buffer) so the change is visible at once.
    hls.currentLevel = idx;
    setQuality(idx);
    if (idx === -1) localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, String(levels[idx]));
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen();
  };
  const sorted = levels.map((h, i) => ({ h, i })).sort((a, b) => b.h - a.h);

  if (error) return <ErrorState message={error} />;
  return (
    <div
      ref={frame}
      className={`overflow-hidden bg-black ${fullscreen ? 'flex h-full flex-col' : 'rounded-xl'}`}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === 'SELECT') return;
        if (e.key === 'ArrowLeft' || e.key === 'j') skip(-10);
        else if (e.key === 'ArrowRight' || e.key === 'l') skip(10);
        else return;
        e.preventDefault();
      }}
    >
      <div className={`relative ${fullscreen ? 'min-h-0 flex-1' : ''}`}>
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center text-white">
            <Loading label="Loading video…" />
          </div>
        )}
        <video
          ref={video}
          controls
          playsInline
          // Our fullscreen button keeps the speed/quality bar visible in fullscreen.
          controlsList="nodownload nofullscreen"
          className={fullscreen ? 'h-full w-full' : 'aspect-video w-full'}
          onEnded={onEnded}
          onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)}
          onPause={(e) => progressRef.current?.(Math.floor(e.currentTarget.currentTime))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1 bg-neutral-900 px-2 py-1.5 text-sm text-white/90 sm:gap-2 sm:px-3">
        <button
          type="button"
          className={barBtn}
          onClick={() => skip(-10)}
          aria-label="Back 10 seconds"
          title="Back 10 s (←)"
        >
          <Icon name="rewind" size={18} />
          <span className="text-xs tabular-nums">10</span>
        </button>
        <button
          type="button"
          className={barBtn}
          onClick={() => skip(10)}
          aria-label="Forward 10 seconds"
          title="Forward 10 s (→)"
        >
          <span className="text-xs tabular-nums">10</span>
          <Icon name="forward" size={18} />
        </button>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-xs text-white/60">Speed</span>
            <select
              className={barSelect}
              value={speed}
              onChange={(e) => changeSpeed(Number(e.target.value))}
            >
              {SPEEDS.map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? 'Normal' : `${v}×`}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-xs text-white/60">Quality</span>
            <select
              className={barSelect}
              value={quality}
              disabled={!levels.length}
              onChange={(e) => changeQuality(Number(e.target.value))}
              title={levels.length ? undefined : 'Your browser chooses the quality automatically'}
            >
              <option value={-1}>
                Auto{quality === -1 && playing ? ` (${label(playing)})` : ''}
              </option>
              {sorted.map(({ h, i }) => (
                <option key={i} value={i}>
                  {label(h)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={barBtn}
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
            title={fullscreen ? 'Exit full screen' : 'Full screen'}
          >
            <Icon name={fullscreen ? 'minimize' : 'maximize'} size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
