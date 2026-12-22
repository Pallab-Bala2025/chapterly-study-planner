import http from 'node:http';
import { readFile, mkdir, writeFile, rename, readdir, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createRequestGuard, setSecurityHeaders } from './security.mjs';
import { validateStoredState } from './storage.mjs';
import { createDatabaseStore } from './database.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const stages = ['reading', 'learning', 'revision', 'test'];
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const allowedFiles = new Set(['/index.html', '/styles.css', '/app.js', '/importer.js', '/helpers.js', '/favicon.svg']);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
function date(value) {
  if (value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw fail('Enter a valid date.');
  return value;
}
async function body(req) {
  if (Number(req.headers['content-length'] || 0) > 256_000) throw fail('This request is too large.',413);
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256_000) throw fail('This request is too large.', 413);
    chunks.push(chunk);
  }
  try { const value = JSON.parse(Buffer.concat(chunks).toString()); if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(); return value; }
  catch { throw fail('Invalid request data.'); }
}

export async function createApp({ dataDir = process.env.DATA_DIR || join(root, 'data'), production = process.env.NODE_ENV === 'production', publicOrigin = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL || '', initialDataFile = process.env.INITIAL_DATA_FILE || '', databaseUrl = process.env.DATABASE_URL || '', stateStore = null, limits = {} } = {}) {
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, 'planner.json');
  const emptyState = () => ({ revision:0,settings:{title:'Our study plan',startDate:'',endDate:'',examDate:''},chapters:[],updatedAt:null });
  const store = stateStore || (databaseUrl ? await createDatabaseStore({databaseUrl,initialState:async () => initialDataFile ? JSON.parse(await readFile(initialDataFile,'utf8')) : emptyState()}) : null);
  let state;
  if (store) state = await store.load();
  else {
  try { state = validateStoredState(JSON.parse(await readFile(file, 'utf8'))); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read planner.json. Restore a valid backup before restarting.', { cause: error });
    state = emptyState();
    if (initialDataFile) {
      state = validateStoredState(JSON.parse(await readFile(initialDataFile,'utf8')));
      await writeFile(file,JSON.stringify(state,null,2),{flag:'wx',mode:0o600});
    }
  }
  }
  const clients = new Set();
  const guard = createRequestGuard({production,publicOrigin,...limits});
  const backupDir = join(dataDir,'backups');
  await mkdir(backupDir,{recursive:true});
  let pendingWrites = 0, closing = false;
  let queue = Promise.resolve();
  async function mutate(fn) {
    if (closing) throw fail('The board is restarting. Please try again shortly.',503);
    if (pendingWrites >= 50) throw fail('The board is busy saving changes. Please try again shortly.',429);
    pendingWrites++;
    const job = queue.then(async () => {
      const draft = structuredClone(state);
      const result = fn(draft);
      draft.revision++;
      draft.updatedAt = new Date().toISOString();
      if (store) {
        if (!await store.save(state,draft)) {
          state = await store.load();
          for (const client of clients) if (!client.destroyed) client.write(`data: ${JSON.stringify(state)}\n\n`);
          throw fail('The board changed on another server. Please try again.',409);
        }
      } else {
      const previous = JSON.stringify(state,null,2);
      const day = draft.updatedAt.slice(0,10);
      try { await writeFile(join(backupDir,`${day}.json`),previous,{flag:'wx',mode:0o600}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      await writeFile(file + '.previous.tmp',previous,{mode:0o600});
      await rename(file + '.previous.tmp',file + '.previous');
      await writeFile(file + '.tmp', JSON.stringify(draft, null, 2));
      await rename(file + '.tmp', file);
      }
      state = draft;
      const message = `data: ${JSON.stringify(state)}\n\n`;
      for (const client of clients) {
        if (client.destroyed || client.writableLength > 1024*1024) { clients.delete(client); client.destroy(); }
        else client.write(message);
      }
      // Keep only known daily snapshot files, never arbitrary paths.
      if (!store) {
        const snapshots = (await readdir(backupDir).catch(() => [])).filter(name => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();
        for (const name of snapshots.slice(0,-14)) await unlink(join(backupDir,name)).catch(() => {});
      }
      return { state, ...result };
    });
    queue = job.catch(() => {}).finally(() => pendingWrites--);
    return job;
  }
  const server = http.createServer({maxHeaderSize:16384,headersTimeout:15000,requestTimeout:30000,keepAliveTimeout:5000},async (req, res) => {
    const json = (code, value) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
    setSecurityHeaders(res,{production});
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (path === '/healthz' && req.method === 'GET') return json(closing ? 503 : 200,{status:closing ? 'restarting' : 'ok'});
      guard.check(req,res,['POST','PATCH','DELETE'].includes(req.method));
      if (req.method === 'GET' && path === '/api/state') return json(200, state);
      if (req.method === 'GET' && path === '/api/events') {
        if (clients.size >= 200) throw fail('The board has too many open connections. Please close unused tabs and try again.',503);
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`data: ${JSON.stringify(state)}\n\n`); clients.add(res);
        res.on('error',() => clients.delete(res));
        req.on('close', () => clients.delete(res)); return;
      }
      if (path.startsWith('/api/') && ['POST', 'PATCH', 'DELETE'].includes(req.method)) {
        if (!req.headers['content-type']?.startsWith('application/json')) throw fail('Expected JSON.', 415);
        const input = await body(req);
        if (path === '/api/settings' && req.method === 'PATCH') {
          return json(200, await mutate(draft => {
            if (input.revision !== draft.revision) throw fail('The board changed while you were editing. Reopen the dates and try again.', 409);
            const settings = { ...draft.settings };
            if ('title' in input) { settings.title = clean(input.title, 80); if (!settings.title) throw fail('Give your plan a name.'); }
            for (const field of ['startDate', 'endDate', 'examDate']) if (field in input) settings[field] = date(input[field]);
            if (settings.startDate && settings.endDate && settings.startDate > settings.endDate) throw fail('The finish date must be on or after the start date.');
            if (settings.endDate && settings.examDate && settings.endDate > settings.examDate) throw fail('Finish your study plan on or before the exam date.');
            if (settings.startDate && settings.examDate && settings.startDate > settings.examDate) throw fail('The exam date must be on or after the start date.');
            draft.settings = settings;
          }));
        }
        if (path === '/api/chapters' && req.method === 'POST') {
          if (!Array.isArray(input.chapters) || input.chapters.length < 1 || input.chapters.length > 200) throw fail('Add between 1 and 200 chapters at a time.');
          return json(201, await mutate(draft => {
            let added = 0, skipped = 0;
            for (const item of input.chapters) {
              const title = clean(item?.title); const requestedSubject = clean(item?.subject, 50) || 'General';
              const subject = draft.chapters.find(c => c.subject.toLowerCase() === requestedSubject.toLowerCase())?.subject || requestedSubject;
              if (!title) throw fail('Every chapter needs a title.');
              if (draft.chapters.some(c => c.title.toLowerCase() === title.toLowerCase() && c.subject.toLowerCase() === subject.toLowerCase())) { skipped++; continue; }
              if (draft.chapters.length >= 2000) throw fail('This board has reached its 2,000 chapter limit.');
              draft.chapters.push({ id: randomUUID(), title, subject, stages: Object.fromEntries(stages.map(s => [s, false])), createdAt: new Date().toISOString(), version: 0 }); added++;
            }
            return { added, skipped };
          }));
        }
        const match = path.match(/^\/api\/chapters\/([a-zA-Z0-9-]+)$/);
        if (match && ['PATCH', 'DELETE'].includes(req.method)) {
          return json(200, await mutate(draft => {
            const index = draft.chapters.findIndex(c => c.id === match[1]);
            if (index === -1) throw fail('This chapter was removed by someone else.', 404);
            const chapter = draft.chapters[index];
            if (req.method === 'DELETE') {
              if (input.version !== chapter.version) throw fail('This chapter changed. Review it before deleting.', 409);
              draft.chapters.splice(index, 1); return;
            }
            if ('stage' in input) {
              if (!stages.includes(input.stage) || typeof input.completed !== 'boolean') throw fail('Choose a valid study stage.');
              chapter.stages[input.stage] = input.completed;
            } else {
              if (input.version !== chapter.version) throw fail('This chapter changed. Reopen it to make your edit.', 409);
              const title = clean(input.title); const requestedSubject = clean(input.subject, 50) || 'General';
              const subject = draft.chapters.find(c => c.subject.toLowerCase() === requestedSubject.toLowerCase())?.subject || requestedSubject;
              if (!title) throw fail('Enter a chapter title.');
              if (draft.chapters.some(c => c.id !== chapter.id && c.title.toLowerCase() === title.toLowerCase() && c.subject.toLowerCase() === subject.toLowerCase())) throw fail('That chapter already exists in this subject.');
              chapter.title = title; chapter.subject = subject;
            }
            chapter.version++;
          }));
        }
        throw fail('Endpoint not found.', 404);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw fail('Method not allowed.', 405);
      const filename = path === '/' ? '/index.html' : path;
      if (!allowedFiles.has(filename)) throw fail('Page not found.', 404);
      const ext = filename.slice(filename.lastIndexOf('.'));
      const content = await readFile(join(root, 'public', filename));
      res.writeHead(200, { 'Content-Type': `${types[ext] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) { if (!res.headersSent) json(error.status || 500, { error: error.status ? error.message : 'Unable to save your changes. Please try again.' }); else res.end(); }
  });
  const heartbeat = setInterval(() => { for (const client of clients) {
    if (client.destroyed || client.writableLength > 1024*1024) { clients.delete(client); client.destroy(); }
    else client.write(': keep-alive\n\n');
  } }, 20000);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));
  return { server, close: async () => { closing = true; for (const client of clients) client.end(); server.close(); await queue; } };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
  if (process.env.RENDER === 'true' && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is required on Render.');
  const { server,close } = await createApp();
  server.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () => console.log(`Chapterly is running at http://localhost:${server.address().port}`));
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal,async () => {
    const deadline = setTimeout(() => process.exit(1),10000); deadline.unref();
    await close();
  });
  } catch {
    console.error('Chapterly could not start. Check DATABASE_URL, data permissions, and the saved board format. Connection credentials are not printed.');
    process.exitCode = 1;
  }
}
