import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { extractChapters, dayDifference, selectChapters, nextChapter } from '../public/helpers.js';

let app, directory, origin;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'chapterly-test-'));
  app = await createApp({ dataDir:directory,databaseUrl:'',initialDataFile:'',production:false,publicOrigin:'' });
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
  origin = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { app.close(); await once(app.server, 'close'); await rm(directory, { recursive:true, force:true }); });
async function request(path, method = 'GET', body, headers = {}) {
  const response = await fetch(origin + path, { method, headers:{ ...(body ? {'Content-Type':'application/json'} : {}), ...headers }, body:body ? JSON.stringify(body) : undefined });
  return { status:response.status, value:await response.json() };
}

test('shared planner survives concurrent changes, validates dates, broadcasts and persists', async () => {
  let response = await request('/api/state'); assert.equal(response.value.chapters.length, 0);
  response = await request('/api/chapters', 'POST', { chapters:[{title:'Cell biology',subject:'Biology'},{title:'Genetics',subject:'Biology'}] });
  assert.equal(response.status, 201); assert.equal(response.value.added, 2);
  const chapter = response.value.state.chapters[0];
  response = await request('/api/chapters', 'POST', { chapters:[{title:'cell BIOLOGY',subject:'biology'}] });
  assert.equal(response.value.skipped, 1);
  const updates = await Promise.all(['reading','learning','revision','test'].map(stage => request(`/api/chapters/${chapter.id}`, 'PATCH', {stage,completed:true})));
  assert.ok(updates.every(r => r.status === 200));
  response = await request('/api/state'); assert.ok(Object.values(response.value.chapters[0].stages).every(Boolean));
  let revision = response.value.revision;
  response = await request('/api/settings', 'PATCH', { revision, startDate:'2027-02-30' }); assert.equal(response.status, 400);
  response = await request('/api/settings', 'PATCH', { revision, startDate:'2027-04-01', endDate:'2027-03-20' }); assert.equal(response.status, 400);
  response = await request('/api/settings', 'PATCH', { revision, startDate:'2027-03-01', endDate:'2027-03-20', examDate:'2027-03-22', title:'Spring exams' }); assert.equal(response.status, 200);
  response = await request('/api/settings', 'PATCH', { revision, title:'Stale edit' }); assert.equal(response.status, 409);
  response = await request(`/api/chapters/${chapter.id}`, 'PATCH', {title:'Stale title',version:0}); assert.equal(response.status, 409);
  response = await request(`/api/chapters/${chapter.id}`, 'PATCH', {stage:'reading',completed:false}); assert.equal(response.status, 200);
  assert.equal(response.value.state.chapters[0].stages.reading, false);
  const controller = new AbortController();
  const stream = await fetch(origin + '/api/events', {signal:controller.signal});
  const reader = stream.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /Spring exams/);
  await request('/api/chapters', 'POST', {chapters:[{title:'Evolution'}]});
  const next = new TextDecoder().decode((await reader.read()).value); assert.match(next, /Evolution/);
  controller.abort(); await reader.cancel().catch(() => {});
  const saved = JSON.parse(await readFile(join(directory,'planner.json'),'utf8'));
  assert.equal(saved.settings.title,'Spring exams'); assert.equal(saved.chapters.length,3);
  const restarted = await createApp({dataDir:directory,databaseUrl:'',initialDataFile:'',production:false,publicOrigin:''}); restarted.server.listen(0,'127.0.0.1'); await once(restarted.server,'listening');
  const restored = await (await fetch(`http://127.0.0.1:${restarted.server.address().port}/api/state`)).json();
  assert.deepEqual(restored,saved); restarted.close(); await once(restarted.server,'close');
  response = await request(`/api/chapters/${chapter.id}`, 'DELETE', {version:0}); assert.equal(response.status,409);
  response = await request(`/api/chapters/${chapter.id}`, 'DELETE', {version:saved.chapters[0].version}); assert.equal(response.status,200);
  assert.equal(response.value.state.chapters.length,2);
});
test('API rejects cross-origin writes, malformed payloads, and private file reads', async () => {
  let response = await request('/api/chapters','POST',{chapters:[{title:'No'}]},{Origin:'https://unrelated.example'}); assert.equal(response.status,403);
  response = await request('/api/chapters','POST',{chapters:[{}]}); assert.equal(response.status,400);
  response = await request('/data/planner.json'); assert.equal(response.status,404);
  response = await request('/server.mjs'); assert.equal(response.status,404);
  response = await request('/api/chapters','POST',{chapters:[{title:'x'.repeat(260000)}]}); assert.equal(response.status,413);
});
test('syllabus parsing detects chapters and strips contents page numbers', () => {
  assert.deepEqual(extractChapters('Contents\nChapter 1: Cells .... 12\nChapter 2: Genetics ... 24\nA description of the course'),['Chapter 1: Cells','Chapter 2: Genetics']);
  assert.deepEqual(extractChapters('1. Algebra\n2. Geometry\n2. Geometry'),['Algebra','Geometry']);
  assert.deepEqual(extractChapters('Syllabus\nPhotosynthesis\nRespiration'),['Photosynthesis','Respiration']);
});
test('calendar arithmetic handles leap days and daylight-saving boundaries', () => {
  assert.equal(dayDifference('2028-02-28','2028-03-01'),2);
  assert.equal(dayDifference('2027-03-13','2027-03-15'),2);
  assert.equal(dayDifference('2027-01-02','2027-01-01'),-1);
});
test('subject names stay consistent across imports and edits', async () => {
  let response = await request('/api/chapters','POST',{chapters:[{title:'Atoms',subject:'Science'},{title:'Energy',subject:'science'}]});
  const imported = response.value.state.chapters.filter(c => ['Atoms','Energy'].includes(c.title));
  assert.deepEqual(imported.map(c => c.subject),['Science','Science']);
  response = await request(`/api/chapters/${imported[0].id}`,'PATCH',{title:'Matter',subject:'SCIENCE',version:imported[0].version});
  assert.equal(response.value.state.chapters.find(c => c.id === imported[0].id).subject,'Science');
});
test('combined chapter filters, sorting, and next-step suggestions preserve source order', () => {
  const chapters = [
    {id:'a',title:'Cells',subject:'Science',stages:{reading:false,learning:false,revision:false,test:false}},
    {id:'b',title:'Atoms',subject:'Science',stages:{reading:true,learning:true,revision:false,test:false}},
    {id:'c',title:'Algebra',subject:'Math',stages:{reading:true,learning:true,revision:true,test:true}}
  ];
  assert.equal(nextChapter(chapters).id,'b');
  assert.deepEqual(selectChapters(chapters,{subject:'Science',stage:'revision',sort:'most'}).map(c => c.id),['b','a']);
  assert.deepEqual(selectChapters(chapters,{query:'SCIENCE',status:'notstarted'}).map(c => c.id),['a']);
  assert.deepEqual(selectChapters(chapters,{status:'completed',stage:'reading'}),[]);
  assert.deepEqual(selectChapters(chapters,{sort:'name'}).map(c => c.id),['c','b','a']);
  assert.deepEqual(chapters.map(c => c.id),['a','b','c']);
  assert.equal(nextChapter([chapters[2]]),undefined);
});
