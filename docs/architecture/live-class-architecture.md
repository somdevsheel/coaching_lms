# Live class architecture (Phase 7 — design, not yet implemented)

- **LiveKit** SFU (self-hosted or LiveKit Cloud). Secrets live only in the API.
- `POST /api/v1/live-classes/:sessionId/token` — API validates that the caller is the assigned
  teacher (publisher + room admin grants) or an enrolled student of the session's batch
  (subscribe + data-channel grants), then mints a short-lived LiveKit token. Room name = class
  session id.
- **Attendance** comes from LiveKit **webhooks** (`participant_joined/left`), verified with the
  webhook signature, stored as `live_class_events`; attendance is computed from cumulative
  connected time vs. a configurable threshold. Opening a page never marks attendance.
- **Recording** via LiveKit Egress to object storage → processed by the video pipeline → playable
  as a recorded lecture.
- Chat, raise-hand, polls and Q&A over LiveKit data channels; persisted server-side via webhook /
  API calls for moderation and history.
