// A small stand-in for Supabase's web API, answering from the real schema in PGlite.
// It covers only the requests lib/store.js and the website make. The secret key acts as
// "service_role"; the publishable key acts as the signed-in person, so the access rules
// in schema.sql decide what they see. Google sign-in is pretend: it succeeds at once.
import http from "node:http";
import { randomUUID } from "node:crypto";
import { startDatabase, as, A } from "./database.mjs";

export const SECRET = "sb_secret_test";
export const PUBLISHABLE = "sb_publishable_test";
export const sessions = new Map(); // access token -> user id
export const faults = { down: false, failSave: false };

const ident = (s) => {
  if (!/^[a-z_]+$/.test(s)) throw new Error(`bad name ${s}`);
  return s;
};

const accounts = new Map(); // email -> { id, password }, for people who sign up with an email
const emailOf = (id) => [...accounts].find(([, a]) => a.id === id)?.[0] || `${id.slice(0, 4)}@example.com`;

const person = (id) => ({
  id,
  aud: "authenticated",
  role: "authenticated",
  email: emailOf(id),
  app_metadata: {},
  user_metadata: {},
  created_at: new Date().toISOString()
});

function newSession(uid) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const signature = randomUUID().replaceAll("-", "");
  const access_token = [part({ alg: "HS256", typ: "JWT" }), part({ sub: uid, exp, role: "authenticated" }), signature].join(".");
  sessions.set(access_token, uid);
  return { access_token, refresh_token: uid, token_type: "bearer", expires_in: 3600, expires_at: exp, user: person(uid) };
}

// Lists of words are arrays in the database; every other list is JSON.
const ARRAYS = ["provider_order", "providers_off", "alert_events", "events"];
const NOT_FILTERS = ["select", "order", "limit", "offset", "columns", "on_conflict"];

// The part of a query after the table name: filters, order and page.
function clauses(search) {
  const params = [];
  const where = [...search]
    .filter(([k]) => !NOT_FILTERS.includes(k))
    .map(([k, v]) => {
      const is = v.match(/^(not\.)?is\.(null|true|false)$/);
      if (is) return `${ident(k)} is ${is[1] ? "not " : ""}${is[2]}`;
      if (v.startsWith("in.(")) {
        params.push(v.slice(4, -1).split(",").map((x) => x.replaceAll('"', "")));
        return `${ident(k)}::text = any($${params.length})`;
      }
      const [, op, value] = v.match(/^(eq|neq|gte|lt|ilike|like)\.(.*)$/s) || [];
      if (!op) throw new Error(`unsupported filter ${v}`);
      params.push(value);
      return `${ident(k)} ${{ eq: "=", neq: "<>", gte: ">=", lt: "<", ilike: "ilike", like: "like" }[op]} $${params.length}`;
    });
  const order = (search.get("order") || "")
    .split(",")
    .filter(Boolean)
    .map((o) => `${ident(o.split(".")[0])} ${o.includes(".desc") ? "desc" : "asc"}${o.includes(".nullsfirst") ? " nulls first" : ""}`);
  let page = order.length ? ` order by ${order.join(", ")}` : "";
  for (const k of ["limit", "offset"]) if (search.get(k)) page += ` ${k} ${Number(search.get(k))}`;
  return { params, filter: where.length ? ` where ${where.join(" and ")}` : "", page };
}

export async function startSupabase({ port = 0, signInAs = A, files } = {}) {
  const db = await startDatabase(files);
  const asServer = (sql, params) => as(db, "service_role", null, sql, params);

  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const send = (code, v) => {
      res.statusCode = code;
      res.setHeader("Content-Type", "application/json");
      res.end(v === undefined ? "" : JSON.stringify(v));
    };
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range");
    if (req.method === "OPTIONS") return send(204);

    try {
      if (faults.down) return send(503, { message: "down" });
      const url = new URL(req.url, "http://x");
      if (url.pathname === "/auth/v1/authorize") {
        const back = new URL(url.searchParams.get("redirect_to"));
        back.searchParams.set("code", "pretend");
        res.writeHead(302, { Location: back.href });
        return res.end();
      }

      const key = req.headers.apikey;
      if (key !== SECRET && key !== PUBLISHABLE) return send(401, { message: "Invalid API key" });
      if (url.pathname === "/auth/v1/settings") return send(200, { external: { email: true, github: true, google: true } });
      const uid = sessions.get((req.headers.authorization || "").replace("Bearer ", ""));
      if (url.pathname === "/auth/v1/signup") {
        const { email, password } = JSON.parse(body);
        if (accounts.has(email)) return send(422, { error_code: "user_already_exists", msg: "exists" });
        const id = randomUUID();
        accounts.set(email, { id, password });
        await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
        return send(200, person(id)); // no session: the real one waits for the email to be confirmed
      }
      if (url.pathname === "/auth/v1/recover") return send(200, {});
      if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
        const { email, password } = JSON.parse(body);
        const a = accounts.get(email);
        return a?.password === password ? send(200, newSession(a.id)) : send(400, { error_code: "invalid_credentials", msg: "no" });
      }
      if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") return send(200, newSession(JSON.parse(body).refresh_token));
      if (url.pathname === "/auth/v1/token") return send(200, newSession(signInAs));
      if (url.pathname === "/auth/v1/logout") return send(204);
      if (url.pathname.startsWith("/auth/v1/admin/users/")) {
        return key === SECRET ? send(200, person(url.pathname.split("/").pop())) : send(403, { code: "not_admin" });
      }
      if (url.pathname === "/auth/v1/user") return uid ? send(200, person(uid)) : send(403, { code: "bad_jwt" });

      const run = key === SECRET ? asServer : (sql, params) => as(db, uid ? "authenticated" : "anon", uid, sql, params);
      const data = body ? JSON.parse(body) : {};
      const name = ident(url.pathname.split("/").pop());
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const keys = Object.keys(data).map(ident);
        const args = keys.map((k, i) => `${k} => $${i + 1}`).join(", ");
        const [row] = await run(`select ${name}(${args}) r`, Object.values(data));
        return row.r === "" || row.r === null ? send(204) : send(200, row.r);
      }

      const { params, filter, page } = clauses(url.searchParams);
      const cols = (url.searchParams.get("select") || "").split(",").filter(Boolean).map((c) => (c === "*" ? c : ident(c))).join(", ");
      const names = Object.keys(data).map(ident);
      const values = Object.entries(data).map(([k, v]) => (!ARRAYS.includes(k) && v !== null && typeof v === "object" ? JSON.stringify(v) : v));
      if (req.method === "GET") return send(200, await run(`select ${cols} from ${name}${filter}${page}`, params));
      if (req.method === "POST") {
        if (faults.failSave && name === "checks") return send(500, { message: "scripted" });
        const slots = names.map((_, i) => `$${i + 1}`).join(", ");
        const key = url.searchParams.get("on_conflict");
        const merge = key ? ` on conflict (${ident(key)}) do update set ${names.map((n) => `${n} = excluded.${n}`).join(", ")}` : "";
        return send(201, await run(`insert into ${name} (${names.join(", ")}) values (${slots})${merge} returning ${cols || "1"}`, values));
      }
      if (req.method === "PATCH") {
        const sets = names.map((k, i) => `${k} = $${params.length + i + 1}`).join(", ");
        return send(200, await run(`update ${name} set ${sets}${filter} returning ${cols || "1"}`, [...params, ...values]));
      }
      if (req.method === "DELETE") {
        if (!filter) return send(400, { message: "DELETE requires a filter" });
        await run(`delete from ${name}${filter}`, params);
        return send(204);
      }
      return send(405, {});
    } catch (e) {
      return send(400, { message: e.message });
    }
  });

  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.SUPABASE_SECRET_KEY = SECRET;
  const close = async () => {
    server.closeAllConnections();
    server.close();
    await db.close();
  };
  return { db, run: asServer, close };
}
