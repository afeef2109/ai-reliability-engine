// The real schema.sql running in Postgres (PGlite), with the parts Supabase adds:
// its roles, the auth.users table and auth.uid().
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

export const A = "aaaaaaaa-0000-4000-8000-000000000001";
export const B = "bbbbbbbb-0000-4000-8000-000000000002";

export const FILES = ["schema", "automations", "evidence", "platform", "reliability"];

export async function startDatabase(files = FILES) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    insert into auth.users values ('${A}', 'a@test'), ('${B}', 'b@test');
  `);
  for (const f of files) await db.exec(readFileSync(new URL(`../../supabase/${f}.sql`, import.meta.url), "utf8"));
  return db;
}

// Runs one statement the way Supabase would for that role and person.
export async function as(db, role, uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || ""]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows;
  });
}
