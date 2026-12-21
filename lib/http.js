export async function readRaw(req) {
  if (req.rawBody != null) return req.rawBody;
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  req.rawBody = Buffer.concat(chunks).toString("utf8");
  return req.rawBody;
}
export async function readBody(req) {
  const raw = await readRaw(req);
  if (!raw) return {};
  const type = req.headers["content-type"] || "";
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { return {}; }
}
export function send(res, status, body, headers = {}) {
  const isStr = typeof body === "string";
  res.statusCode = status;
  res.setHeader("Content-Type", headers["Content-Type"] || (isStr ? "text/html; charset=utf-8" : "application/json"));
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) if (k !== "Content-Type") res.setHeader(k, v);
  res.end(isStr ? body : JSON.stringify(body));
}
export const json = (res, body, status = 200) => send(res, status, body);
export const fail = (res, status, message) => send(res, status, { error: message });
export const redirect = (res, url, headers = {}) => { res.statusCode = 302; res.setHeader("Location", url); for (const [k, v] of Object.entries(headers)) res.setHeader(k, v); res.end(); };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uid = () => crypto.randomUUID();
export const token = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 8);
export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
