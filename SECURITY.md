# Security and operating notes

No application is guaranteed immune to compromise. These controls reduce specific risks; they are not an independent penetration test or a guarantee against abuse.

## Public board

The current application intentionally exposes chapter names, subjects, progress, and plan dates to anyone who can reach it. The original open-editing mode also allows anyone to change or delete those entries. A secret URL is not authentication. Request limits and browser headers cannot stop a visitor from using intentionally public editing features.

Do not store private student records, personal contact details, passwords, or sensitive documents in a public board. Protect the Render and GitHub owner accounts with MFA and keep repository access limited.

## Implemented protections

- Only exact, approved frontend filenames are served. Source files, environment files, data files, and backups have no public file routes.
- Server-side request size limits, field validation, chapter limits, and stored-state validation.
- Text is HTML-escaped before rendering. The importer processes photo/PDF bytes in the visitor's browser.
- JSON-only mutations with origin and Fetch Metadata checks. No permissive CORS headers.
- Content Security Policy restricting scripts, workers, fonts, and network destinations. Inline scripts, embedded objects, and third-party framing are blocked. Inline styles remain allowed for progress bars; WebAssembly compilation is allowed for OCR.
- Browser permissions are disabled for camera, microphone, geolocation, payment, and USB. A standard file input still allows photo selection.
- HSTS in production; Render provides HTTPS termination. Do not expose a production deployment directly over unencrypted HTTP.
- Per-socket-address and global request limits, a bounded write queue, request/header timeouts, and a maximum of 200 live-update connections. Slow live-update readers are disconnected and reconnect automatically.
- Forwarded client IP headers are deliberately not trusted. Users behind Render's reverse proxy can share a rate-limit bucket. Adjust limits for legitimate traffic; these limits do not replace network-level DDoS protection.
- Atomic persistence, graceful shutdown, a previous-revision recovery copy, and up to 14 daily snapshots. Backups remain private files, not public download endpoints.
- In database mode, parameterized PostgreSQL queries and revision comparisons prevent SQL injection and stale writes. Every update and its recovery snapshots commit in the same SQL statement. Recent revision and daily snapshots live in a separate database table with no public API.
- Secrets, local data, deployment data, logs, and ZIP archives are excluded from Git.

## Restore a backup

Stop the server first. Copy `planner.json` somewhere safe. Replace it with a validated recovery file from `planner.json.previous` or `backups/YYYY-MM-DD.json`, then restart. Do not restore over a running process: it keeps the active board in memory.

Daily snapshots capture the board before the first mutation of that day. The previous-revision file captures the board before the most recent successful mutation. These share the service's disk; take off-host backups as well. Render disk snapshots provide a separate recovery mechanism.

For the free Render + Neon deployment, the source of truth is `chapterly_board` in Neon, not the local JSON file. `chapterly_snapshots` retains approximately the last 51 revisions plus daily snapshots for 14 days. An owner can restore through the Neon SQL editor; stop the app first, validate the selected snapshot, and advance the board revision so clients do not ignore the restored state. Keep exports outside the database as an additional recovery copy. No visitor-facing route exposes or deletes these snapshots.

## Dependencies and maintenance

The server uses Node's built-in modules and the official `@neondatabase/serverless` driver, pinned in the lockfile. PGlite is a development-only PostgreSQL test dependency and is pruned from production deployments. Browser import libraries are pinned to explicit CDN versions. A trusted CDN and those libraries are still supply-chain dependencies. Keep Node and those versions maintained, review upstream advisories, and verify both photo and PDF import after updates.

The CSP allows `cdn.jsdelivr.net` for import libraries and OCR assets, `fonts.googleapis.com` for styles, and `fonts.gstatic.com` for fonts. A compromise of an allowed dependency remains a risk. The current PDF extraction disables `isEvalSupported` and does not instantiate a scripted PDF viewer.

Run `npm ci --include=dev --ignore-scripts` and `npm test` before deploying. Tests cover request boundaries, origin rejection, private-file routing, rate limits, recovery copies, concurrent updates, PostgreSQL SQL execution, SQL-like text, and persisted state. Tests explicitly ignore the production database environment. These are focused correctness checks, not a complete security audit.
