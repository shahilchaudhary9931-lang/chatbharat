# Performance optimization roadmap

- [x] Close message mutation and attachment ownership authorization gaps without deleting existing data. (Applied database restrictions and safe per-user hiding.)
- [x] Fix authenticated participant access to reply, reactions, pins, and per-user message hiding; preserve sender-only delete-for-everyone. (Verified with two accounts on the live preview; message_pins made per-user via migration 0003.)
- [x] Audit startup, chat, contacts/search, media, and realtime hot paths; prior database checks showed no slow queries.
- [x] Coalesce relevant conversation refreshes, index profile lookups in memory, cache repeated contact searches briefly, and expire media URL cache entries safely.
- [x] Review database indexes; no additional indexes were justified by the existing health and slow-query results.
- [x] Validate preview diagnostics and inspect the completed roadmap.
- [x] Add instant optimistic sending with clear pending/confirmed/failed states, invite links and profile QR sharing, and client-side photo compression without changing existing data or security rules.
- [x] Verify invite-to-chat flow, optimistic send behavior, photo compression fallback, and build diagnostics.
- [ ] Add a dismissible install banner, browser fallback guide, home-screen icons, and standalone app manifest without changing the messaging worker.
- [ ] Verify native-install handling, installed-state detection, dismissal persistence, and fallback instructions in the preview.
