import { validateStoredState } from './storage.mjs';

// Parameterized SQL only. The database connection string stays on the server.
export async function createDatabaseStore({ databaseUrl, query:providedQuery, initialState }) {
  let query = providedQuery;
  if (!query) {
    let parsed;
    try { parsed = new URL(databaseUrl); } catch { throw new Error('DATABASE_URL is invalid.'); }
    if (!['postgres:','postgresql:'].includes(parsed.protocol) || !parsed.hostname.endsWith('.neon.tech') || !parsed.username || !parsed.password) throw new Error('Use the PostgreSQL connection string from your Neon project.');
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(databaseUrl);
    query = (text,params = []) => sql.query(text,params,{fetchOptions:{signal:AbortSignal.timeout(15000)}});
  }
  await query(`CREATE TABLE IF NOT EXISTS chapterly_board (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    revision BIGINT NOT NULL CHECK (revision >= 0),
    data JSONB NOT NULL
  )`);
  await query(`CREATE TABLE IF NOT EXISTS chapterly_snapshots (
    snapshot_key TEXT PRIMARY KEY,
    revision BIGINT NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const existing = await query('SELECT data FROM chapterly_board WHERE id = 1');
  if (!existing.length) {
    const seed = validateStoredState(await initialState());
    await query('INSERT INTO chapterly_board (id,revision,data) VALUES (1,$1,$2::jsonb) ON CONFLICT (id) DO NOTHING',[seed.revision,JSON.stringify(seed)]);
  }
  return {
    async load() {
      const rows = await query('SELECT data FROM chapterly_board WHERE id = 1');
      if (!rows.length) throw new Error('The database board is missing.');
      return validateStoredState(rows[0].data);
    },
    async save(previous,draft) {
      const rows = await query(`WITH updated AS (
        UPDATE chapterly_board SET revision = $1, data = $2::jsonb
        WHERE id = 1 AND revision = $3 RETURNING id
      ), backups AS (
        INSERT INTO chapterly_snapshots (snapshot_key,revision,data)
        SELECT names.key,$3,$4::jsonb FROM updated
        CROSS JOIN (VALUES ($5::text),($6::text)) AS names(key)
        ON CONFLICT (snapshot_key) DO NOTHING RETURNING snapshot_key
      ), pruned AS (
        DELETE FROM chapterly_snapshots WHERE
          (snapshot_key LIKE 'revision:%' AND revision < $3 - 50)
          OR (snapshot_key LIKE 'day:%' AND created_at < now() - interval '14 days')
        RETURNING snapshot_key
      ) SELECT id FROM updated`,[
        draft.revision,JSON.stringify(draft),previous.revision,JSON.stringify(previous),
        `revision:${previous.revision}`,`day:${draft.updatedAt.slice(0,10)}`
      ]);
      return rows.length === 1;
    }
  };
}
