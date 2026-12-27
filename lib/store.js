'use strict';
/* Document store on free Postgres (Neon / Supabase) via DATABASE_URL.
   One table: docs(collection, id, data jsonb). Schema auto-created.
   Without DATABASE_URL an in-memory store is used (local demo/tests only —
   data resets on restart; NEVER use that mode for real students). */
let pool = null, ready = null;
const mem = new Map(); // collection -> Map(id -> doc)

function dbUrl() {
  if (process.env.DATABASE_URL || process.env.NETLIFY_DB_URL) return process.env.DATABASE_URL || process.env.NETLIFY_DB_URL;
  try { return require('@netlify/database').getConnectionString(); } catch { return null; }
}
function useDb() { return !!dbUrl(); }
async function db() {
  if (!pool) {
    try { pool = require('@netlify/database').getDatabase().pool; }
    catch {
      const { Pool } = require('pg');
      pool = new Pool({ connectionString: dbUrl(), ssl: { rejectUnauthorized: false }, max: 3 });
    }
  }
  if (!ready) ready = pool.query(`CREATE TABLE IF NOT EXISTS docs(
    collection text NOT NULL, id text NOT NULL, data jsonb NOT NULL,
    updated_at timestamptz DEFAULT now(), PRIMARY KEY(collection,id));
    CREATE INDEX IF NOT EXISTS docs_coll_idx ON docs(collection);
    CREATE INDEX IF NOT EXISTS docs_data_idx ON docs USING gin(data);`);
  await ready;
  return pool;
}
function memColl(c) { if (!mem.has(c)) mem.set(c, new Map()); return mem.get(c); }
const match = (doc, filter) => Object.entries(filter || {}).every(([k, v]) => doc[k] === v);

async function all(coll, filter) {
  if (!useDb()) return [...memColl(coll).values()].filter(d => match(d, filter));
  const p = await db();
  if (filter && Object.keys(filter).length) {
    const r = await p.query('SELECT data FROM docs WHERE collection=$1 AND data @> $2::jsonb', [coll, JSON.stringify(filter)]);
    return r.rows.map(r => r.data);
  }
  const r = await p.query('SELECT data FROM docs WHERE collection=$1', [coll]);
  return r.rows.map(r => r.data);
}
async function get(coll, id) {
  if (!useDb()) return memColl(coll).get(id) || null;
  const p = await db();
  const r = await p.query('SELECT data FROM docs WHERE collection=$1 AND id=$2', [coll, id]);
  return r.rows[0] ? r.rows[0].data : null;
}
async function put(coll, doc) {
  if (!useDb()) { memColl(coll).set(doc.id, doc); return doc; }
  const p = await db();
  await p.query(`INSERT INTO docs(collection,id,data) VALUES($1,$2,$3::jsonb)
    ON CONFLICT(collection,id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`,
    [coll, doc.id, JSON.stringify(doc)]);
  return doc;
}
async function putMany(coll, docs) {
  if (!docs.length) return 0;
  if (!useDb()) { docs.forEach(d => memColl(coll).set(d.id, d)); return docs.length; }
  const p = await db();
  const CH = 500; let n = 0;
  for (let i = 0; i < docs.length; i += CH) {
    const chunk = docs.slice(i, i + CH);
    const vals = [], params = [];
    chunk.forEach((d, j) => { vals.push(`($1,$${j * 2 + 2},$${j * 2 + 3}::jsonb)`); params.push(d.id, JSON.stringify(d)); });
    await p.query(`INSERT INTO docs(collection,id,data) VALUES ${vals.join(',')}
      ON CONFLICT(collection,id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`, [coll, ...params]);
    n += chunk.length;
  }
  return n;
}
async function del(coll, id) {
  if (!useDb()) return memColl(coll).delete(id);
  const p = await db();
  await p.query('DELETE FROM docs WHERE collection=$1 AND id=$2', [coll, id]);
  return true;
}
async function delWhere(coll, filter) {
  const rows = await all(coll, filter);
  for (const r of rows) await del(coll, r.id);
  return rows.length;
}
async function practiceMeta(category, subject) {
  if (!useDb()) return null;
  const p = await db();
  const r = await p.query(`SELECT data->>'subject' subject, data->>'chapter' chapter, data->>'topic' topic, count(*)::int n
    FROM docs WHERE collection='mcqs' AND (data->>'testId') IS NULL
    AND ($1='' OR data->'categories' @> to_jsonb($1::text))
    AND ($2='' OR data->>'subject'=$2)
    GROUP BY 1,2,3`, [category || '', subject || '']);
  return r.rows;
}
module.exports = { all, get, put, putMany, del, delWhere, useDb, practiceMeta };
