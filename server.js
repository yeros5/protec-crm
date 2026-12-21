// Local development server: serves public/ and the same API as Vercel.
//   cp .env.example .env   (fill it in)   then   npm run dev
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";

if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { handle } = await import("./lib/router.js");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const port = Number(process.env.PORT || 3000);
createServer(async (req, res) => {
  if (req.url.startsWith("/api/")) return handle(req, res);
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join("public", p === "/" ? "index.html" : p);
  try { const body = await readFile(file); res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream"); res.end(body); }
  catch { res.statusCode = 404; res.end("Not found"); }
}).listen(port, () => console.log(`Protec CRM on http://localhost:${port}`));
