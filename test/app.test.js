// End-to-end tests against a real Postgres (TEST_DATABASE_URL) with Stripe, Twilio,
// SendGrid and QuickBooks replaced by a local fake server.
//   TEST_DATABASE_URL=postgres://postgres@localhost:5433/crmtest npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";

const DB = process.env.TEST_DATABASE_URL;
if (!DB) { console.log("TEST_DATABASE_URL not set; skipping"); process.exit(0); }

const calls = [];
let fake, app, base, fakeBase, cookie = "";
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));

before(async () => {
  fake = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    calls.push({ method: req.method, url: req.url, body, headers: req.headers });
    const send = (o, s = 200) => { res.statusCode = s; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    if (req.url.startsWith("/v1/checkout/sessions")) return send({ id: "cs_test_1", url: "https://checkout.stripe.test/cs_test_1" });
    if (req.url.startsWith("/v1/webhook_endpoints")) return send({ id: "we_1", secret: "whsec_auto", livemode: false });
    if (req.url.includes("/IncomingPhoneNumbers.json?")) return send({ incoming_phone_numbers: [{ sid: "PN1", phone_number: "+15595551111" }] });
    if (req.url.includes("/IncomingPhoneNumbers/PN1.json")) return send({ sid: "PN1" });
    if (req.url.includes("/Messages.json")) return send({ sid: "SM" + calls.length, status: "queued" }, 201);
    if (req.url.startsWith("/v3/mail/send")) { res.statusCode = 202; return res.end(); }
    if (req.url.startsWith("/token")) return send({ access_token: "qa", refresh_token: "qr", expires_in: 3600 });
    if (req.url.includes("/query?")) {
      const q = decodeURIComponent(req.url);
      if (q.includes("from Account")) return send({ QueryResponse: { Account: [{ Id: "79" }] } });
      return send({ QueryResponse: {} });
    }
    if (req.url.includes("/item?")) return send({ Item: { Id: "I" + calls.length } });
    if (req.url.includes("/customer?")) return send({ Customer: { Id: "C1" } });
    if (req.url.includes("/invoice?")) return send({ Invoice: { Id: "V1" } });
    if (req.url.includes("/payment?")) return send({ Payment: { Id: "P1" } });
    send({ error: "unknown" }, 404);
  });
  fakeBase = await listen(fake);
  Object.assign(process.env, {
    DATABASE_URL: DB, SESSION_SECRET: "test-secret-test-secret-test-secret", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "correct horse 1",
    LEAD_INTAKE_KEY: "intake-key", CRON_SECRET: "cron-key", OFFICE_ALERT_PHONE: "5595550000",
    STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_API_BASE: fakeBase,
    TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "twtoken", TWILIO_FROM_NUMBER: "+15595551111", TWILIO_API_BASE: fakeBase,
    SENDGRID_API_KEY: "SG.x", SENDGRID_FROM_EMAIL: "office@example.com", SENDGRID_API_BASE: fakeBase,
    QBO_CLIENT_ID: "qid", QBO_CLIENT_SECRET: "qsecret", QBO_TOKEN_URL: fakeBase + "/token", QBO_API_BASE: fakeBase, QBO_AUTH_BASE: fakeBase + "/auth",
  });
  const pg = (await import("pg")).default;
  const c = new pg.Client({ connectionString: DB }); await c.connect();
  await c.query("drop table if exists docs, users, kv"); await c.end();
  const { handle } = await import("../lib/router.js");
  app = createServer(handle);
  base = await listen(app);
  process.env.APP_URL = base;
  (await import("../lib/config.js")).config.appUrl = base;
});
after(async () => { app?.close(); fake?.close(); (await import("../lib/db.js")).getPool().end(); });

async function call(path, { method = "GET", body, headers = {}, raw } = {}) {
  const r = await fetch(base + path, {
    method, redirect: "manual",
    headers: { "Content-Type": "application/json", "X-Requested-With": "protec-crm", Cookie: cookie, ...headers },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}
const stripeSig = (payload) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac("sha256", "whsec_test").update(`${t}.${payload}`).digest("hex")}`; };

test("login is required and the first admin is created from env", async () => {
  assert.equal((await call("/api/data")).status, 401);
  assert.equal((await call("/api/auth/login", { method: "POST", body: { email: "owner@example.com", password: "nope" } })).status, 401);
  const ok = await call("/api/auth/login", { method: "POST", body: { email: "Owner@Example.com", password: "correct horse 1" } });
  assert.equal(ok.status, 200);
  const me = await call("/api/me");
  assert.equal(me.data.user.role, "admin");
  assert.equal(me.data.integrations.stripe, true);
});

test("writes need the CSRF header", async () => {
  const r = await fetch(base + "/api/docs/leads/x1", { method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: "{}" });
  assert.equal(r.status, 403);
});

test("documents save, sync incrementally and delete", async () => {
  const s = await call("/api/docs/customers/c1", { method: "PUT", body: { name: "Jane Doe", business: "Fresno Bakery", phone: "(559) 555-1212", email: "jane@example.com", address: "1 Main St" } });
  assert.equal(s.status, 200);
  const all = await call("/api/data");
  assert.ok(all.data.changes.find((c) => c.id === "c1"));
  const cur = all.data.cursor;
  await call("/api/docs/leads/l1", { method: "PUT", body: { name: "Temp" } });
  await call("/api/docs/leads/l1", { method: "DELETE" });
  const inc = await call("/api/data?since=" + encodeURIComponent(cur));
  assert.deepEqual(inc.data.changes.map((c) => [c.id, c.deleted]), [["l1", true]]);
  assert.equal((await call("/api/docs/nope/x", { method: "PUT", body: {} })).status, 404);
});

test("website lead intake creates a lead and alerts the office", async () => {
  assert.equal((await call("/api/leads/intake", { method: "POST", body: { Phone: "1" } })).status, 401);
  const before = calls.length;
  const r = await call("/api/leads/intake", { method: "POST", headers: { "X-Intake-Key": "intake-key" }, body: { "Name (First)": "Bob", "Name (Last)": "Smith", Phone: "559-555-3434", Email: "bob@example.com", Message: "Need 6 cameras for a warehouse" } });
  assert.equal(r.status, 200);
  const data = await call("/api/data");
  const lead = data.data.changes.find((c) => c.id === r.data.lead).data;
  assert.equal(lead.name, "Bob Smith"); assert.equal(lead.source, "Website form"); assert.match(lead.notes, /6 cameras/);
  const sent = calls.slice(before);
  assert.ok(sent.some((c) => c.url.includes("Messages.json") && c.body.includes("To=%2B15595550000")), "office text");
  assert.ok(sent.some((c) => c.url.startsWith("/v3/mail/send") && c.body.includes("bob@example.com")), "thank-you email");
});

test("invoice pay link, Stripe checkout and webhook record the payment once", async () => {
  await call("/api/settings", { method: "PUT", body: { tax: 8.35 } });
  await call("/api/docs/invoices/v1", { method: "PUT", body: { number: 5001, customer: "c1", date: "2026-12-01", due: "2026-12-31", taxable: true, items: [{ name: "4MP IP dome camera", qty: 6, price: 189 }], payments: [] } });
  const link = await call("/api/invoices/v1/link", { method: "POST", body: {} });
  assert.match(link.data.url, /\/api\/pay\/[a-z0-9]{20,}$/);
  const path = new URL(link.data.url).pathname;
  const page = await call(path);
  assert.equal(page.status, 200); assert.match(page.data, /\$1,228\.69/); assert.match(page.data, /Pay \$1,228\.69 securely/);
  const pay = await call(path, { method: "POST", raw: "", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  assert.equal(pay.status, 303); assert.equal(pay.headers.get("location"), "https://checkout.stripe.test/cs_test_1");
  const co = calls.filter((c) => c.url.startsWith("/v1/checkout")).pop();
  assert.match(co.body, /unit_amount%5D=122869/);

  // A browser tab with the old invoice saves after the payment lands: the payment must survive.
  const stale = (await call("/api/data")).data.changes.find((c) => c.id === "v1").data;
  const event = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { id: "cs_test_1", payment_status: "paid", amount_total: 122869, payment_intent: "pi_1", metadata: { invoice_id: "v1" } } } });
  assert.equal((await call("/api/stripe/webhook", { method: "POST", raw: event, headers: { "Stripe-Signature": "t=1,v1=bad" } })).status, 400);
  const w1 = await call("/api/stripe/webhook", { method: "POST", raw: event, headers: { "Stripe-Signature": stripeSig(event) } });
  assert.equal(w1.data.result, "recorded");
  const w2 = await call("/api/stripe/webhook", { method: "POST", raw: event, headers: { "Stripe-Signature": stripeSig(event) } });
  assert.equal(w2.data.result, "duplicate");
  await call("/api/docs/invoices/v1", { method: "PUT", body: { ...stale, notes: "edited in an old tab" } });
  const inv = (await call("/api/data")).data.changes.find((c) => c.id === "v1").data;
  assert.equal(inv.payments.length, 1); assert.equal(inv.payments[0].amount, 1228.69); assert.equal(inv.notes, "edited in an old tab");
  assert.ok(inv.payToken, "server-owned token kept");
  assert.match((await call(path)).data, /paid in full/);
});

test("text and email an invoice", async () => {
  const s = await call("/api/invoices/v1/send", { method: "POST", body: { channel: "sms" } });
  assert.equal(s.status, 200); assert.match(s.data.message.body, /invoice #5001/);
  const e = await call("/api/invoices/v1/send", { method: "POST", body: { channel: "email" } });
  assert.equal(e.status, 200); assert.equal(e.data.message.to, "jane@example.com");
});

test("customer approves an estimate online and an install job is created", async () => {
  await call("/api/docs/quotes/q1", { method: "PUT", body: { number: 2001, title: "Camera system", customer: "c1", date: "2026-12-21", status: "Draft", taxable: true, recommended: 1, options: [{ name: "Good", items: [{ name: "Cam", qty: 4, price: 189 }] }, { name: "Better", items: [{ name: "Cam", qty: 8, price: 189 }] }] } });
  const sent = await call("/api/quotes/q1/send", { method: "POST", body: { channel: "sms" } });
  assert.equal(sent.data.quote.status, "Sent");
  const path = new URL(sent.data.url).pathname;
  assert.match((await call(path)).data, /Approve Better/);
  const ap = await call(path, { method: "POST", raw: "option=1&signer=Jane", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  assert.equal(ap.status, 302);
  const ch = (await call("/api/data")).data.changes;
  const q = ch.find((c) => c.id === "q1").data;
  assert.equal(q.status, "Accepted"); assert.equal(q.chosen, 1); assert.equal(q.signer, "Jane");
  const job = ch.find((c) => c.id === q.job).data;
  assert.equal(job.status, "Unscheduled"); assert.match(job.title, /Better/);
});

test("inbound text is logged and confirms the next appointment", async () => {
  await call("/api/docs/jobs/j1", { method: "PUT", body: { customer: "c1", status: "Scheduled", date: "2099-01-01", title: "Install" } });
  const params = { From: "+15595551212", Body: "C", MessageSid: "SMin" };
  const url = base + "/api/twilio/inbound";
  const sig = createHmac("sha1", "twtoken").update(url + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest("base64");
  assert.equal((await call("/api/twilio/inbound", { method: "POST", raw: new URLSearchParams(params).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": "bad" } })).status, 403);
  const r = await call("/api/twilio/inbound", { method: "POST", raw: new URLSearchParams(params).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": sig } });
  assert.equal(r.status, 200);
  const ch = (await call("/api/data")).data.changes;
  assert.ok(ch.find((c) => c.id === "j1").data.confirmedAt);
  assert.ok(ch.some((c) => c.col === "messages" && c.data?.direction === "in" && c.data.customer === "c1"));
});

test("daily cron sends tomorrow's reminders once", async () => {
  const { todayPacific, addDays } = await import("../lib/money.js");
  await call("/api/docs/jobs/j2", { method: "PUT", body: { customer: "c1", status: "Scheduled", date: addDays(todayPacific(), 1), time: "8–10 AM", title: "Service" } });
  assert.equal((await call("/api/cron/daily")).status, 401);
  const r1 = await call("/api/cron/daily", { headers: { Authorization: "Bearer cron-key" } });
  assert.equal(r1.data.reminders, 1);
  const r2 = await call("/api/cron/daily", { headers: { Authorization: "Bearer cron-key" } });
  assert.equal(r2.data.reminders, 0);
});

test("QuickBooks connect and sync pushes customers, invoices and payments", async () => {
  const c = await call("/api/qbo/connect");
  const state = new URL(c.data.url).searchParams.get("state");
  const cb = await call(`/api/qbo/callback?code=abc&state=${state}&realmId=123`);
  assert.equal(cb.status, 302);
  const s = await call("/api/qbo/sync", { method: "POST", body: {} });
  assert.deepEqual(s.data.errors, []);
  assert.ok(s.data.invoices >= 1);
  const inv = calls.filter((x) => x.url.includes("/invoice?")).pop();
  const body = JSON.parse(inv.body);
  assert.equal(body.CustomerRef.value, "C1"); assert.equal(body.DocNumber, "5001");
  assert.ok(calls.some((x) => x.url.includes("/payment?") && JSON.parse(x.body).TotalAmt === 1228.69));
  const again = await call("/api/qbo/sync", { method: "POST", body: {} });
  assert.equal(again.data.invoices, 0, "nothing re-sent");
});

test("technicians can't delete or manage logins", async () => {
  const u = await call("/api/users", { method: "POST", body: { email: "tech@example.com", name: "Mike", role: "tech", password: "techpass123" } });
  assert.equal(u.status, 200);
  const admin = cookie; cookie = "";
  await call("/api/auth/login", { method: "POST", body: { email: "tech@example.com", password: "techpass123" } });
  assert.equal((await call("/api/docs/jobs/j1", { method: "DELETE" })).status, 403);
  assert.equal((await call("/api/docs/pricebook/p1", { method: "PUT", body: { name: "x" } })).status, 403);
  assert.equal((await call("/api/users")).status, 403);
  cookie = admin;
});

test("one-click Stripe webhook and Twilio reply setup", async () => {
  const st = await call("/api/setup/stripe", { method: "POST", body: {} });
  assert.equal(st.status, 200); assert.equal(st.data.url, base + "/api/stripe/webhook");
  const reg = calls.filter((c) => c.url.startsWith("/v1/webhook_endpoints")).pop();
  assert.match(reg.body, /enabled_events%5B0%5D=checkout.session.completed/);
  const tw = await call("/api/setup/twilio", { method: "POST", body: {} });
  assert.equal(tw.status, 200); assert.equal(tw.data.number, "+15595551111");
  const upd = calls.filter((c) => c.url.includes("/IncomingPhoneNumbers/PN1.json")).pop();
  assert.match(upd.body, /SmsUrl=/);
  const me = await call("/api/me");
  assert.equal(me.data.stripeWebhook, true); assert.equal(me.data.twilioInbound, true);
});
