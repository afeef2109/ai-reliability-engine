import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startDatabase, as, A, B } from "./support/database.mjs";

const db = await startDatabase();
const server = (sql, p) => as(db, "service_role", null, sql, p);
const person = (uid, sql, p) => as(db, "authenticated", uid, sql, p);
const visitor = (sql, p) => as(db, "anon", null, sql, p);
const denied = /permission denied|row-level security/;

const addCheck = (uid, prompt) =>
  server("insert into checks (user_id, kind, source, prompt, outputs, verdict, issue) values ($1, 'full', 'dashboard', $2, '[]', 'passed', 'Pass') returning id", [uid, prompt]);
await addCheck(A, "from A");
await addCheck(B, "from B");
await server("insert into api_keys (user_id, name, prefix, key_hash) values ($1, 'bot', 'stable_abcd', repeat('a', 64)), ($2, 'bot', 'stable_wxyz', repeat('b', 64))", [A, B]);

test("people see only their own checks and keys", async () => {
  assert.deepEqual((await person(A, "select prompt from checks")).map((r) => r.prompt), ["from A"]);
  assert.deepEqual((await person(B, "select prefix from api_keys")).map((r) => r.prefix), ["stable_wxyz"]);
});

test("nobody can read a key hash from the browser", async () => {
  await assert.rejects(person(A, "select key_hash from api_keys"), denied);
  await assert.rejects(person(A, "select * from api_keys"), denied);
});

test("people cannot write checks or keys directly", async () => {
  await assert.rejects(person(A, "insert into checks (user_id, kind, source, prompt, outputs, verdict, issue) values ($1, 'full', 'dashboard', 'x', '[]', 'passed', 'Pass')", [A]), denied);
  await assert.rejects(person(A, "update checks set verdict = 'passed'"), denied);
  await assert.rejects(person(A, "insert into api_keys (user_id, name, prefix, key_hash) values ($1, 'x', 'x', 'x')", [A]), denied);
  await assert.rejects(person(A, "update api_keys set revoked_at = null"), denied);
  await assert.rejects(person(A, "delete from api_keys"), denied);
});

test("people can delete their own checks and no one else's", async () => {
  await person(A, "delete from checks");
  assert.deepEqual((await server("select prompt from checks")).map((r) => r.prompt), ["from B"]);
});

test("people read and change only their own automation rules", async () => {
  await person(A, "insert into automations (user_id, auto_fix) values ($1, true)", [A]);
  await assert.rejects(person(A, "insert into automations (user_id, auto_fix) values ($1, true)", [B]), denied);
  await assert.rejects(person(A, "update automations set user_id = $1", [B]), denied);
  await person(B, "update automations set auto_fix = false");
  assert.equal((await person(B, "select 1 from automations")).length, 0);
  assert.equal((await person(A, "select auto_fix from automations"))[0].auto_fix, true);
  await assert.rejects(visitor("select * from automations"), denied);
});

test("people add, read and delete only their own documents, ten at most", async () => {
  const add = (uid) => person(uid, "insert into documents (title, content) values ('Returns', '14 days')");
  await add(A);
  await add(B);
  assert.deepEqual((await person(A, "select user_id from documents")).map((r) => r.user_id), [A]);
  await assert.rejects(person(A, "insert into documents (user_id, title, content) values ($1, 'x', 'x')", [B]), denied);
  await assert.rejects(person(A, "update documents set content = 'x'"), denied);
  await assert.rejects(visitor("select * from documents"), denied);
  await assert.rejects(person(A, "insert into documents (title, content) values ('x', repeat('x', 20001))"), /check constraint/);
  await person(A, "delete from documents");
  assert.equal((await server("select 1 from documents")).length, 1);
  for (let i = 0; i < 10; i++) await add(A);
  await assert.rejects(add(A), /document limit/);
});

test("signed-out visitors get nothing", async () => {
  for (const t of ["checks", "daily_usage"]) await assert.rejects(visitor(`select * from ${t}`), denied);
  await assert.rejects(visitor("select id from api_keys"), denied);
  await assert.rejects(visitor("select reserve_usage('x', 5, 1, 5)"), denied);
});

test("people cannot read or change usage", async () => {
  await assert.rejects(person(A, "select * from daily_usage"), denied);
  await assert.rejects(person(A, "select reserve_usage('x', 5, 1, 5)"), denied);
  await assert.rejects(person(A, "select release_usage('x', 1)"), denied);
});

const reserve = async (scope, limit, units, total) => (await server("select reserve_usage($1, $2, $3, $4) r", [scope, limit, units, total]))[0].r;
const used = async (scope) => (await server("select used from daily_usage where scope = $1", [scope]))[0]?.used ?? 0;

test("personal and shared limits hold, and refused checks are not counted", async () => {
  assert.equal(await reserve("u1", 2, 4, 10), "ok");
  assert.equal(await reserve("u1", 2, 4, 10), "ok");
  assert.equal(await reserve("u1", 2, 1, 10), "user_limit");
  assert.equal(await used("total"), 8);
  assert.equal(await reserve("u2", 5, 4, 10), "total_limit");
  assert.equal(await used("u2"), 0);
  assert.equal(await reserve("u2", 5, 2, 10), "ok");
  assert.equal(await used("total"), 10);
});

test("limits of zero and oversized first checks are refused", async () => {
  assert.equal(await reserve("u3", 0, 1, 100), "user_limit");
  await server("delete from daily_usage");
  assert.equal(await reserve("u3", 5, 4, 3), "total_limit");
  assert.equal(await used("u3"), 0);
});

test("a failed check is given back, and never goes below zero", async () => {
  await server("delete from daily_usage");
  await reserve("u4", 5, 4, 100);
  await server("select release_usage('u4', 4)");
  await server("select release_usage('u4', 4)");
  assert.equal(await used("u4"), 0);
  assert.equal(await used("total"), 0);
});

test("deleting an account deletes its checks and keys", async () => {
  await db.query("delete from auth.users where id = $1", [B]);
  assert.equal((await server("select 1 from checks where user_id = $1 union all select 1 from api_keys where user_id = $1", [B])).length, 0);
});

after(() => db.close());
