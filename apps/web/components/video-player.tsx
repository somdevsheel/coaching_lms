'use client';

import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import type { SignedUrl } from '@/lib/types';
import { ErrorState, Loading } from './ui';

/**
 * HLS player. Safari/iOS play HLS natively; other browsers use hls.js (MSE). The playback URL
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
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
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
        setReady(true);
      };
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = url;
        el.addEventListener('loadedmetadata', seek, { once: true });
        return;
      }
      const Hls = (await import('hls.js')).default;
      if (!Hls.isSupported()) throw new Error('This browser cannot play the video');
      hls?.destroy();
      hls = new Hls({ maxBufferLength: 30 });
      hls.on(Hls.Events.MANIFEST_PARSED, seek);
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <ErrorState message={error} />;
  return (
    <div className="relative overflow-hidden rounded-xl bg-black">
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center text-white">
          <Loading label="Loading video…" />
        </div>
      )}
      <video
        ref={video}
        controls
        playsInline
        controlsList="nodownload"
        className="aspect-video w-full"
        onEnded={onEnded}
        onPause={(e) => progressRef.current?.(Math.floor(e.currentTarget.currentTime))}
      />
    </div>
  );
}
