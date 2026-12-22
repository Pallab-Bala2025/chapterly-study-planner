import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createDatabaseStore } from '../database.mjs';
import { createApp } from '../server.mjs';
import { validateStoredState } from '../storage.mjs';

const empty = () => ({revision:0,settings:{title:'Shared test board',startDate:'',endDate:'',examDate:''},chapters:[],updatedAt:null});
test('PostgreSQL stores revisions and backups atomically and rejects stale writes',async () => {
  // PGlite runs real PostgreSQL SQL locally. No production database is used.
  const db = new PGlite();
  try {
    const query = async (text,params=[]) => (await db.query(text,params)).rows;
    const store = await createDatabaseStore({query,initialState:empty});
    const original = await store.load(), next = structuredClone(original);
    next.revision=1; next.settings.title='Saved in Postgres'; next.updatedAt=new Date().toISOString();
    assert.equal(await store.save(original,next),true);
    assert.equal((await store.load()).settings.title,'Saved in Postgres');
    assert.equal(await store.save(original,{...next,settings:{...next.settings,title:'Stale overwrite'}}),false);
    assert.equal((await store.load()).settings.title,'Saved in Postgres');
    const copies = await query('SELECT data FROM chapterly_snapshots');
    assert.equal(copies.length,2); assert.ok(copies.every(c=>c.data.settings.title==='Shared test board'));
    const reopened = await createDatabaseStore({query,initialState:() => { throw new Error('Existing data must not be replaced by the seed.'); }});
    assert.equal((await reopened.load()).revision,1);
  } finally { await db.close(); }
});
test('HTTP app persists through a database-backed restart and escapes SQL-like chapter text',async () => {
  const db = new PGlite(); let app;
  const directory = await mkdtemp(join(tmpdir(),'chapterly-db-test-'));
  try {
    const query = async (text,params=[]) => (await db.query(text,params)).rows;
    const stateStore = await createDatabaseStore({query,initialState:empty});
    const config = {dataDir:directory,stateStore,databaseUrl:'',initialDataFile:'',production:false,publicOrigin:''};
    app=await createApp(config); app.server.listen(0,'127.0.0.1'); await once(app.server,'listening');
    let origin=`http://127.0.0.1:${app.server.address().port}`;
    const title="Cells'); DROP TABLE chapterly_board; --";
    const result=await fetch(origin+'/api/chapters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chapters:[{title,subject:'Science'}]})});
    assert.equal(result.status,201);
    const closed=once(app.server,'close'); await app.close(); await closed;
    app=await createApp(config); app.server.listen(0,'127.0.0.1'); await once(app.server,'listening');
    origin=`http://127.0.0.1:${app.server.address().port}`;
    const saved=await (await fetch(origin+'/api/state')).json();
    assert.equal(saved.chapters[0].title,title); assert.equal(saved.revision,1);
  } finally {
    if(app?.server.listening) { const closed=once(app.server,'close'); await app.close(); await closed; }
    await db.close(); await rm(directory,{recursive:true,force:true});
  }
});
test('stored board validation rejects malformed data and removes unknown properties',() => {
  assert.throws(()=>validateStoredState({...empty(),revision:-1}));
  assert.throws(()=>validateStoredState({...empty(),chapters:[{title:'Missing required fields'}]}));
  const validated=validateStoredState({...empty(),unrelated:'not part of board'});
  assert.equal('unrelated' in validated,false);
});
