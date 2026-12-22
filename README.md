# Chapterly

A responsive, shared study planner. Anyone who can reach the server can view and edit the same board, without signing in.

## Run

Requires Node.js 22 or later (Render uses Node 24). Install the pinned dependencies once; no frontend build is needed.

```powershell
npm ci --include=dev --ignore-scripts
npm start
```

Open **http://localhost:3000**. Keep this process running while using the app. To run checks:

```powershell
npm test
```

## Features

- Add, rename, categorize, and remove chapters.
- Track Reading, Learning, Revision, and Test independently for every chapter.
- Import one JPG, PNG, WEBP, or PDF, then edit the detected chapter names before saving. Text PDFs are extracted directly; photos and scanned PDF pages use English OCR. Duplicate chapters within a subject are skipped.
- Set a shared plan name, study start date, finish date, and exam date. Includes exam countdown and overall completion.
- Search chapters and filter by subject or progress.
- Chapters are grouped into collapsible subject sections, each with its own completion summary. Imports require a subject; every chapter in that batch is saved under it. Import different subjects separately. Existing subject spelling is reused for case-insensitive matches such as `Science` and `science`.
- Switch between list and card layouts, sort by name or progress, filter by unfinished study stage, or jump to your next incomplete chapter with **Continue studying**.
- Includes stage progress bars, completion celebrations, keyboard search (`/`), arrow-key tab navigation, and larger mobile controls. Animations respect reduced-motion preferences. Layout preference is local to each browser; shared study progress remains the same for everyone.
- Changes synchronize across browsers using Server-Sent Events and reconnect automatically.
- All changes are saved to `data/planner.json`. Writes are serialized and the file is replaced atomically. Stale chapter edits and date changes are rejected instead of silently overwriting someone else's changes. Independent stage updates merge.

## Sharing

On the same Wi-Fi/network, use this computer's LAN IP address, for example `http://192.168.1.10:3000`, instead of `localhost`. The computer must stay on and the network/firewall must allow incoming traffic to the chosen port. The Share board button copies the address currently in use.

For free internet hosting, deploy the Node server to **Render Free** with a **Neon Free database**, expose it over HTTPS, and share the public URL. A static-only host is insufficient. Run **one server instance** for live synchronization. There are intentionally no accounts or per-user permissions: anyone with network access to the board can change or delete entries.

Optional environment variables:

- `PORT`: server port (default `3000`).
- `HOST`: bind address (default `0.0.0.0`).
- `DATA_DIR`: persistent data directory (default `./data` beside the server).
- `DATABASE_URL`: Neon PostgreSQL connection string. When set, the database stores the shared board and recovery snapshots; local files are used only when it is absent. Render startup requires this value.
- `NODE_ENV`: set to `production` on Render for production browser security headers.
- `PUBLIC_ORIGIN`: canonical HTTPS URL if using a custom domain; otherwise Render's URL is used automatically.
- `INITIAL_DATA_FILE`: optional validated JSON seed, used only for an empty database or missing local data file.

Back up `data/planner.json` regularly. The server stops if an existing data file cannot be parsed; it does not overwrite damaged data with a blank board.

## Deploy on Render

See [DEPLOYMENT.md](DEPLOYMENT.md) for deployment settings, moving your current chapters, and launch checks. [SECURITY.md](SECURITY.md) explains the implemented protections and the limits of public editing.

The repository includes a free-tier `render.yaml` Blueprint. Create a **Node Web Service** using the **Free** plan and set `DATABASE_URL` to a dedicated Neon Free project:

- Build command: `npm ci --include=dev --ignore-scripts && npm test && npm prune --omit=dev --ignore-scripts`
- Start command: `node server.mjs`
- Node version: 22 or later.
- Health check: `/healthz`; set `NODE_ENV=production`.

The server uses Render's `PORT` and listens on `0.0.0.0`. Use one service instance. The Neon database preserves changes across Render restarts and deploys. No paid disk is required. Render Free sleeps after inactivity, and both providers enforce free usage limits. See [Render Free](https://render.com/docs/free) and [Neon plans](https://neon.com/docs/introduction/plans).

Photo/PDF recognition runs in the visitor's browser and works with this hosting setup. It needs an internet connection for recognition libraries and models, but no AI API key.

## Import details

Import uses [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 and [PDF.js](https://github.com/mozilla/pdf.js) 5.4.149, loaded on demand from jsDelivr. OCR also downloads its WebAssembly engine and English recognition model. An internet connection is required for import; the main planner works without those libraries. Fonts load from Google Fonts with local fallback fonts.

File content is processed in the browser, not uploaded to the Node server. Only reviewed chapter titles and subjects are sent to the shared board. Limits: one file, 15 MB, 30 PDF pages, 40 megapixels, and 200 chapters per import. OCR quality depends on image clarity and layout. The importer suggests headings using text patterns; review its output, especially for tables, multiple columns, handwriting, or non-English syllabuses. Password-protected PDFs must be unlocked first.

## Project files

- `server.mjs`: HTTP server, API, persistence, and live updates.
- `public/index.html`, `public/styles.css`, `public/app.js`: responsive interface.
- `public/importer.js`: PDF extraction and image/scanned-PDF OCR.
- `public/helpers.js`: chapter parsing and date calculations.
- `test/planner.test.mjs`: persistence, concurrent updates, streaming, validation, and parsing tests.
