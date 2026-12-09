# SMM Project Status — 9 December 2026

## Project goal
Build the platform for personal use first. The immediate product milestone is to connect Facebook Pages and Instagram, then publish a real post. Expand for other users only after the personal workflow works.

## Current confirmed status
- Frontend: GitHub Pages at https://social.iamjiteshtiwari.in.
- Backend: Google Apps Script; data in Google Sheets; media in Google Drive.
- GitHub default/live branch: `JTCodes`.
- Backend development branch: `s4-backend-foundation`.
- TEST Apps Script is the active implementation/testing environment.
- Login and logout have already been checked; do not repeat that audit.
- Current TEST Apps Script `Api.gs` was reported by the project owner to have login/logout/session routes enabled.
- The copy of `Api.gs` on `s4-backend-foundation` is stale and must not be treated as the source of truth for the active TEST deployment.
- Frontend session token transport currently uses `sessionStorage`; XSS hardening is deferred.
- Public registration and recovery remain disabled.
- Meta OAuth state lifecycle foundation exists, but the complete real Meta OAuth flow has not yet been demonstrated.

## Not yet demonstrated end-to-end
1. Authenticated OAuth initiation that creates server-side state.
2. Meta authorization redirect and callback handling.
3. Authorization-code exchange and secure token storage.
4. Facebook Page discovery and persistence.
5. Instagram professional-account discovery and persistence.
6. Real provider publishing (existing mock-provider tests do not prove this).

## Next implementation milestone
Continue in TEST only with the Meta OAuth connection flow, starting from the authenticated server-side OAuth initiation and then callback/code exchange. Keep the existing login/logout work intact.

## Guardrails
- Do not merge or deploy to the live branch without explicit approval.
- Do not change Meta app settings or create another Meta app without explicit approval.
- Do not publish to a real social account without explicit approval.
- Avoid repeating completed login/logout audits and mock-only tests unless a new failure specifically requires them.
