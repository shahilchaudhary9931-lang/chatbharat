# Project architecture rules

- Restrict authenticated message updates with both column-level grants and participant-scoped RLS; enforce immutable content and sender-only soft deletion in the trigger, and require attachments to belong to the sender before participant reads are allowed.
- Keep invite targets as validated same-origin route IDs until authentication completes, so public invitations continue through the existing sign-in flow without adding backend endpoints.
- Compress supported chat photos in the browser before storage upload, but keep the original when encoding is unsupported or produces a larger file; do not alter non-image attachments.
- Coalesce home conversation refreshes from participant message events and expire cached signed-media links early, reducing burst requests without changing message visibility.
- Keep RLS helper functions with SECURITY DEFINER in the non-API `private` schema so policies can call them without exposing them as public RPC endpoints.
- Keep home-screen installability manifest-only; `public/sw.js` is dedicated to web push, so no app-shell caching or offline behavior is introduced.
