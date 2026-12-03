# Video pipeline (Phase 6 — design, not yet implemented)

```text
Teacher → POST /media/uploads (API checks permission, returns pre-signed multipart URLs)
        → browser uploads parts directly to object storage (resumable)
        → POST /media/uploads/:id/complete
        → BullMQ `media` queue → worker: ffprobe validate → FFmpeg → HLS ladder (360p/720p/1080p)
          + thumbnails → object storage → status READY
Student → GET /lessons/:id/playback → API checks enrolment → short-lived signed CDN URL/cookie
```

The API never streams media bytes. FFmpeg runs only in workers.
