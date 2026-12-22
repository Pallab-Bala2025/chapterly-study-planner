import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateStoredState } from '../storage.mjs';
const input = resolve(process.env.DATA_DIR || 'data','planner.json');
const state = validateStoredState(JSON.parse(await readFile(input,'utf8')));
await mkdir('deployment-data',{recursive:true});
await writeFile('deployment-data/initial-planner.json',JSON.stringify(state,null,2),{mode:0o600});
console.log(`Exported ${state.chapters.length} chapters to deployment-data/initial-planner.json. Keep this file out of Git; use it only for the first database import.`);
