import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "./config.js";
import { q, kvGet, kvSet } from "./db.js";
import { parseCookies, uid } from "./http.js";

const COOKIE = "protec_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function secret() {
  if (!config.sessionSecret || config.sessionSecret.length < 24) throw new Error("SESSION_SECRET must be set (at least 24 characters)");
  return config.sessionSecret;
}
const sign = (payload) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function makeSession(user) {
  // Embed a per-user version so a password change or removal ends old sessions.
  const payload = Buffer.from(JSON.stringify({ u: user.id, v: user.password_hash.slice(-10), exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
  return payload + "." + sign(payload);
}
export function sessionCookie(value, clear = false) {
  const secure = config.appUrl.startsWith("https") ? "; Secure" : "";
  return `${COOKIE}=${clear ? "" : value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : MAX_AGE}${secure}`;
}

export async function currentUser(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw || !raw.includes(".")) return null;
  const [payload, sig] = raw.split(".");
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(sig || "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, "base64url").toString()); } catch { return null; }
  if (!data.exp || data.exp < Date.now()) return null;
  const r = await q("select id,email,name,role,password_hash from users where id=$1", [data.u]);
  const u = r.rows[0];
  if (!u || u.password_hash.slice(-10) !== data.v) return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role };
}

// Simple in-memory throttle per email; serverless instances reset it, which is acceptable here.
const attempts = new Map();
export async function login(email, password) {
  email = String(email || "").trim().toLowerCase();
  const a = attempts.get(email) || { n: 0, t: 0 };
  if (a.n >= 8 && Date.now() - a.t < 15 * 60 * 1000) return { error: "Too many attempts. Try again in 15 minutes." };
  await ensureFirstAdmin();
  const r = await q("select * from users where email=$1", [email]);
  const u = r.rows[0];
  const ok = u && (await bcrypt.compare(String(password || ""), u.password_hash));
  if (!ok) { attempts.set(email, { n: a.n + 1, t: Date.now() }); return { error: "Wrong email or password" }; }
  attempts.delete(email);
  return { user: u, cookie: sessionCookie(makeSession(u)) };
}

// On the very first login, create the owner account from ADMIN_EMAIL / ADMIN_PASSWORD.
async function ensureFirstAdmin() {
  if (await kvGet("admin_bootstrapped")) return;
  const r = await q("select count(*)::int n from users");
  if (r.rows[0].n === 0 && config.adminEmail && config.adminPassword) {
    await createUser({ email: config.adminEmail, password: config.adminPassword, name: "Owner", role: "admin" });
  }
  if (r.rows[0].n > 0 || (config.adminEmail && config.adminPassword)) await kvSet("admin_bootstrapped", true);
}

export async function createUser({ email, password, name = "", role = "office" }) {
  email = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email");
  if (String(password || "").length < 8) throw new Error("Password must be at least 8 characters");
  if (!["admin", "office", "tech"].includes(role)) role = "office";
  const hash = await bcrypt.hash(password, 10);
  const id = uid();
  await q("insert into users (id,email,name,role,password_hash) values ($1,$2,$3,$4,$5)", [id, email, name, role, hash]);
  return { id, email, name, role };
}
export async function setPassword(id, password) {
  if (String(password || "").length < 8) throw new Error("Password must be at least 8 characters");
  await q("update users set password_hash=$2 where id=$1", [id, await bcrypt.hash(password, 10)]);
}
export const listUsers = async () => (await q("select id,email,name,role,created_at from users order by created_at")).rows;
export const deleteUser = (id) => q("delete from users where id=$1", [id]);
