# Publish Chapterly for free

This deployment uses one **Render Free Node Web Service** and a dedicated **Neon Free Postgres project**. No paid resources or disks are defined in `render.yaml`.

Everyone with the website URL can view, add, edit, and delete chapters without an account or code, as requested. The Render, Neon, and GitHub owner accounts are separate from website visitors and are required to manage hosting.

## 1. Put the source in a private GitHub repository

Push the application source, tests, `package.json`, `package-lock.json`, and `render.yaml`. Do not upload `.env`, `data/`, `deployment-data/`, `node_modules/`, or `test-results/`. These are excluded by `.gitignore`.

## 2. Create the free database

In [Neon](https://console.neon.tech/), use the **Free** plan and create a dedicated project named `chapterly`. Keep it separate from unrelated data. Copy its PostgreSQL connection string from **Connect**. Do not put the connection string in chat, source files, or the browser JavaScript.

The application creates its board and recovery tables automatically on first startup. Queries are parameterized and use Neon's official serverless driver over HTTPS. If the database is unavailable, saves fail visibly; they do not silently fall back to Render's temporary filesystem.

## 3. Create the free Render service

In [Render](https://dashboard.render.com/), create a Blueprint from the repository's `render.yaml`, or create a Web Service with these values:

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Plan | **Free** |
| Build command | `npm ci --include=dev --ignore-scripts && npm test && npm prune --omit=dev --ignore-scripts` |
| Start command | `node server.mjs` |
| Node major version | 24 |
| Health check | `/healthz` |
| Instance count | 1 |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Your Neon connection string, entered as a secret environment variable |

Do **not** add a disk, paid instance, or paid Render Postgres database. The server reads Render's `PORT` and `RENDER_EXTERNAL_URL` automatically. For a custom domain, set `PUBLIC_ORIGIN=https://your-domain.example` to the canonical browser origin.

Render's free service sleeps after 15 minutes without inbound traffic; waking can take about a minute. Both providers have free-tier usage limits. Exceeding them can interrupt service. Do not upgrade or add a payment method if you want hosting to remain free.

## 4. Bring your current chapters across

Before the first deployment, run:

```powershell
node scripts/export-board.mjs
```

This creates `deployment-data/initial-planner.json`, which is excluded from Git. In Render, add a **Secret File** named `initial-planner.json` with that file's JSON content and set `INITIAL_DATA_FILE=/etc/secrets/initial-planner.json`.

The server validates and imports it **only when the Neon board does not already exist**. Restarting never overwrites an existing board. After confirming the chapter count, subjects, progress, and dates on the live site, remove the initial secret file and `INITIAL_DATA_FILE` environment variable. If you already launched with an empty board, stop and perform an explicit database restore rather than expecting the seed to replace it.

Only chapter metadata is transferred. Uploaded photos and PDFs remain in the visitor's browser. All chapter metadata on the published board is publicly readable.

## 5. Verify the public website

Check `/healthz`, HTTPS, photo/PDF import, and shared updates between two browsers. Add a temporary chapter, restart the service, and confirm the change survives. Confirm `/data/planner.json`, `/server.mjs`, and `/security.mjs` return 404. Test and remove only your own temporary entries.

The app keeps recovery snapshots in Neon, separate from the public editing API. Enable MFA for your hosting, database, and GitHub accounts and take occasional off-host exports. Read [SECURITY.md](SECURITY.md) for protections and remaining risks.

References: [Render free services](https://render.com/docs/free), [Render Blueprints](https://render.com/docs/infrastructure-as-code), [Neon Free plan](https://neon.com/docs/introduction/plans), and [Render environment variables and secret files](https://render.com/docs/configure-environment-variables).
