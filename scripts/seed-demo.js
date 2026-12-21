// Loads the demo data into a running CRM through its API.
//   CRM_URL=https://protec-crm.vercel.app CRM_EMAIL=... CRM_PASSWORD=... node scripts/seed-demo.js
import { buildDemo } from "../public/demo-data.js";
const base = (process.env.CRM_URL || "http://localhost:3000").replace(/\/$/, "");
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const login = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.CRM_EMAIL, password: process.env.CRM_PASSWORD }) });
if (!login.ok) throw new Error("Login failed: " + (await login.text()));
const cookie = login.headers.get("set-cookie").split(";")[0];
const data = buildDemo(today);
let count = 0;
const queue = Object.entries(data).flatMap(([col, docs]) => docs.map((d) => [col, d]));
async function worker() {
  while (queue.length) {
    const [col, d] = queue.shift();
    const r = await fetch(`${base}/api/docs/${col}/${d.id}`, { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "protec-crm", Cookie: cookie }, body: JSON.stringify(d) });
    if (!r.ok) throw new Error(`${col}/${d.id}: ${await r.text()}`);
    count++;
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
console.log(`Loaded ${count} demo records into ${base}`);
