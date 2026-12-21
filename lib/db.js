import pg from "pg";
import { config } from "./config.js";

let pool;
export function getPool() {
  if (!pool) {
    if (!config.databaseUrl) throw new Error("DATABASE_URL is not set");
    const local = /localhost|127\.0\.0\.1|\/tmp|host=\//.test(config.databaseUrl);
    pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 3,
      ssl: local ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}
export const q = (text, params) => getPool().query(text, params);

// Every CRM record lives in one table as a JSON document, grouped by collection.
// That mirrors the browser app's data model, so new fields need no migration.
export const COLLECTIONS = ["leads", "customers", "quotes", "jobs", "invoices", "memberships", "pricebook", "techs", "calls", "messages"];

export async function migrate() {
  await q(`
    create table if not exists docs (
      col text not null,
      id text not null,
      data jsonb not null,
      deleted boolean not null default false,
      updated_at timestamptz not null default now(),
      primary key (col, id)
    );
    create index if not exists docs_updated on docs (updated_at);
    create table if not exists users (
      id text primary key,
      email text unique not null,
      name text not null default '',
      role text not null default 'office',
      password_hash text not null,
      created_at timestamptz not null default now()
    );
    create table if not exists kv (
      key text primary key,
      value jsonb not null,
      updated_at timestamptz not null default now()
    );
  `);
}

export async function getDoc(col, id) {
  const r = await q("select data from docs where col=$1 and id=$2 and not deleted", [col, id]);
  return r.rows[0]?.data || null;
}
export async function putDoc(col, id, data) {
  data = { ...data, id, updated: new Date().toISOString() };
  await q(
    `insert into docs (col,id,data,deleted,updated_at) values ($1,$2,$3,false,now())
     on conflict (col,id) do update set data=excluded.data, deleted=false, updated_at=now()`,
    [col, id, data]
  );
  return data;
}
export async function deleteDoc(col, id) {
  await q("update docs set deleted=true, updated_at=now() where col=$1 and id=$2", [col, id]);
}
export async function listDocs(col) {
  const r = await q("select data from docs where col=$1 and not deleted", [col]);
  return r.rows.map((x) => x.data);
}
export async function findDoc(col, field, value) {
  const r = await q("select data from docs where col=$1 and not deleted and data->>$2 = $3 limit 1", [col, field, String(value)]);
  return r.rows[0]?.data || null;
}
// Cursor is Postgres' own microsecond timestamp text, so no change is skipped or repeated.
export async function changesSince(since) {
  const r = since
    ? await q("select col,id,data,deleted,updated_at::text as ts from docs where updated_at > $1::timestamptz order by updated_at", [since])
    : await q("select col,id,data,deleted,updated_at::text as ts from docs where not deleted order by updated_at");
  return r.rows;
}
export async function kvGet(key) {
  const r = await q("select value from kv where key=$1", [key]);
  return r.rows[0]?.value ?? null;
}
export async function kvSet(key, value) {
  await q(
    `insert into kv (key,value,updated_at) values ($1,$2,now())
     on conflict (key) do update set value=excluded.value, updated_at=now()`,
    [key, JSON.stringify(value)]
  );
}
// Returns true the first time a key is claimed; used to make webhooks idempotent.
export async function claimOnce(key) {
  const r = await q("insert into kv (key,value) values ($1,'true') on conflict do nothing returning key", [key]);
  return r.rowCount === 1;
}
