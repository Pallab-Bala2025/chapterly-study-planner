import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';

async function fixture(options = {}) {
  const directory = await mkdtemp(join(tmpdir(),'chapterly-security-'));
  const app = await createApp({dataDir:directory,databaseUrl:'',initialDataFile:'',production:false,publicOrigin:'',...options});
  app.server.listen(0,'127.0.0.1'); await once(app.server,'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  return {origin,directory,async close() { const closed = once(app.server,'close'); await app.close(); await closed; await rm(directory,{recursive:true,force:true}); }};
}
const write = (origin,payload,headers = {}) => fetch(origin+'/api/chapters',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)});
test('production responses apply browser protections and restrict cross-origin writes',async () => {
  const app = await fixture({production:true,publicOrigin:'https://planner.example'});
  try {
    const response = await fetch(app.origin);
    assert.equal(response.status,200);
    const csp = response.headers.get('Content-Security-Policy');
    assert.match(csp,/frame-ancestors 'none'/); assert.match(csp,/object-src 'none'/);
    assert.match(csp,/script-src 'self' https:\/\/cdn.jsdelivr.net 'wasm-unsafe-eval'/);
    assert.doesNotMatch(csp,/script-src[^;]*'unsafe-inline'/);
    assert.equal(response.headers.get('X-Frame-Options'),'DENY');
    assert.match(response.headers.get('Strict-Transport-Security'),/max-age=/);
    const payload = {chapters:[{title:'Allowed chapter'}]};
    assert.equal((await write(app.origin,payload,{Origin:'https://unrelated.example'})).status,403);
    assert.equal((await write(app.origin,payload,{Origin:'https://planner.example','Sec-Fetch-Site':'cross-site'})).status,403);
    assert.equal((await write(app.origin,payload,{Origin:'https://planner.example','Sec-Fetch-Site':'same-origin'})).status,201);
  } finally { await app.close(); }
});
test('write limits reject excess traffic, including spoofed forwarding headers',async () => {
  const app = await fixture({limits:{writeLimit:2}});
  try {
    assert.equal((await write(app.origin,{chapters:[{title:'One'}]})).status,201);
    assert.equal((await write(app.origin,{chapters:[{title:'Two'}]})).status,201);
    const response = await write(app.origin,{chapters:[{title:'Three'}]},{'X-Forwarded-For':'198.51.100.9'});
    assert.equal(response.status,429); assert.ok(Number(response.headers.get('Retry-After'))>0);
    assert.equal((await fetch(app.origin+'/healthz')).status,200);
  } finally { await app.close(); }
});
test('successful writes retain a recovery copy and private daily snapshots',async () => {
  const app = await fixture();
  try {
    await write(app.origin,{chapters:[{title:'One'}]});
    await write(app.origin,{chapters:[{title:'Two'}]});
    const previous = JSON.parse(await readFile(join(app.directory,'planner.json.previous'),'utf8'));
    assert.deepEqual(previous.chapters.map(c=>c.title),['One']);
    assert.equal((await readdir(join(app.directory,'backups'))).length,1);
    assert.equal((await fetch(app.origin+'/data/planner.json.previous')).status,404);
    assert.equal((await fetch(app.origin+'/security.mjs')).status,404);
    const state = await (await fetch(app.origin+'/api/state')).json();
    assert.equal(state.chapters.length,2);
  } finally { await app.close(); }
});
