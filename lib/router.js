import { config, integrations } from "./config.js";
import { COLLECTIONS, migrate, getDoc, putDoc, deleteDoc, changesSince, kvGet, kvSet, claimOnce, listDocs, findDoc } from "./db.js";
import { readBody, readRaw, json, fail, send, redirect, uid, token } from "./http.js";
import { currentUser, login, sessionCookie, listUsers, createUser, setPassword, deleteUser } from "./auth.js";
import { sendSms, sendEmail, templates, validTwilioSignature, toE164, configureTwilioNumber } from "./notify.js";
import { checkoutForInvoice, verifyStripeSignature, registerWebhook, webhookSecret } from "./stripe.js";
import { invoicePage, estimatePage, notFoundPage } from "./public.js";
import { intake } from "./intake.js";
import * as qbo from "./qbo.js";
import { runDaily } from "./cron.js";
import { invoiceTotals, quoteTotals, options, money2, fdate, todayPacific, round2 } from "./money.js";

let migrated = null;
const ensureDb = () => (migrated ||= migrate().catch((e) => { migrated = null; throw e; }));

// Fields the server owns. A browser tab with an older copy must not wipe them on save.
const SERVER_FIELDS = ["qboId", "payToken", "publicToken", "reminderSent", "reminded", "overdueSteps", "approvedAt", "signer", "confirmedAt"];
const WRITE = { admin: COLLECTIONS, office: COLLECTIONS, tech: ["jobs", "calls", "customers", "leads", "messages"] };

const settingsOf = async () => ({ tax: 8.35, ...((await kvGet("settings")) || {}) });
const firstName = (c) => (c?.name || c?.business || "").split(" ")[0];
const who = async (id) => (await getDoc("customers", id)) || (await getDoc("leads", id));
const payUrl = (inv) => `${config.appUrl}/api/pay/${inv.payToken}`;
const estUrl = (q) => `${config.appUrl}/api/e/${q.publicToken}`;

async function withPayToken(inv) {
  if (inv.payToken) return inv;
  return putDoc("invoices", inv.id, { ...inv, payToken: token() });
}
async function withPublicToken(q) {
  if (q.publicToken) return q;
  return putDoc("quotes", q.id, { ...q, publicToken: token() });
}

function mergeServerFields(incoming, existing, col) {
  if (!existing) return incoming;
  const out = { ...incoming };
  for (const k of SERVER_FIELDS) if (existing[k] !== undefined && out[k] === undefined) out[k] = existing[k];
  if (col === "invoices") {
    // Keep payments that arrived from Stripe (or were synced) while this tab was open.
    const ids = new Set((out.payments || []).map((p) => p.id).filter(Boolean));
    const keep = (existing.payments || []).filter((p) => p.id && !ids.has(p.id) && (p.source === "stripe" || p.qboId));
    out.payments = [...(out.payments || []).map((p) => ({ ...p, id: p.id || uid() })), ...keep];
    for (const p of out.payments) { const old = (existing.payments || []).find((x) => x.id === p.id); if (old?.qboId && !p.qboId) p.qboId = old.qboId; }
  }
  return out;
}

async function recordStripePayment(session) {
  const invId = session.metadata?.invoice_id || session.client_reference_id;
  if (!invId || session.payment_status !== "paid") return "ignored";
  if (!(await claimOnce(`stripe:session:${session.id}`))) return "duplicate";
  const inv = await getDoc("invoices", invId);
  if (!inv) return "no invoice";
  const amount = round2((session.amount_total || 0) / 100);
  const payment = { id: uid(), amount, method: "Card (Stripe)", ref: String(session.payment_intent || session.id), date: todayPacific(), source: "stripe" };
  const saved = await putDoc("invoices", inv.id, { ...inv, payments: [...(inv.payments || []), payment] });
  const c = await who(inv.customer);
  const body = templates.receipt({ name: firstName(c), amount: money2(amount), number: inv.number, company: config.company.name });
  try { if (c?.email && integrations().sendgrid) await sendEmail({ to: c.email, subject: `Receipt for invoice #${inv.number}`, text: body + `\n\nView your invoice: ${payUrl(saved)}`, customer: c.id, kind: "receipt" }); else if (c?.phone && integrations().twilio) await sendSms({ to: c.phone, body, customer: c.id, kind: "receipt" }); } catch {}
  return "recorded";
}

export async function handle(req, res) {
  const url = new URL(req.url, config.appUrl);
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  try {
    if (path === "/api/health") return json(res, { ok: true, integrations: integrations() });
    await ensureDb();

    /* ---------- public: customer pages and webhooks ---------- */
    let r;
    if ((r = path.match(/^\/api\/pay\/([a-z0-9]{20,})$/))) {
      const inv = await findDoc("invoices", "payToken", r[1]);
      if (!inv || inv.void) return send(res, 404, notFoundPage());
      const settings = await settingsOf();
      if (m === "POST") {
        const t = invoiceTotals(inv, settings.tax);
        const s = await checkoutForInvoice(inv, t.bal, await who(inv.customer));
        res.statusCode = 303; res.setHeader("Location", s.url); return res.end();
      }
      return send(res, 200, invoicePage(inv, await who(inv.customer), settings, { paid: url.searchParams.has("paid"), canPay: integrations().stripe }));
    }
    if ((r = path.match(/^\/api\/e\/([a-z0-9]{20,})$/))) {
      let q = await findDoc("quotes", "publicToken", r[1]);
      if (!q) return send(res, 404, notFoundPage());
      const settings = await settingsOf();
      if (m === "POST" && q.status !== "Accepted" && q.status !== "Declined") {
        const b = await readBody(req);
        const i = Math.max(0, Math.min(options(q).length - 1, parseInt(b.option) || 0));
        const opt = options(q)[i];
        const jobId = uid();
        const jobs = await listDocs("jobs");
        await putDoc("jobs", jobId, { id: jobId, number: Math.max(1000, ...jobs.map((j) => parseInt(j.number) || 0)) + 1, customer: q.customer, type: "Install", status: "Unscheduled", priority: "Normal", date: "", duration: 4, title: `Install: ${q.title} (${opt.name})`, notes: opt.items.map((x) => `${x.qty} × ${x.name}`).join("\n") });
        q = await putDoc("quotes", q.id, { ...q, status: "Accepted", chosen: i, job: jobId, approvedAt: new Date().toISOString(), signer: String(b.signer || "").slice(0, 120) });
        const lead = await getDoc("leads", q.customer);
        if (lead && lead.stage !== "Won") await putDoc("leads", lead.id, { ...lead, stage: "Won", value: quoteTotals(q, i, settings.tax).total });
        const c = await who(q.customer);
        const note = `${c?.business || c?.name || "A customer"} approved estimate #${q.number} (${opt.name}, ${money2(quoteTotals(q, i, settings.tax).total)}). An install job is waiting to be scheduled.`;
        try { if (process.env.OFFICE_ALERT_PHONE) await sendSms({ to: process.env.OFFICE_ALERT_PHONE, body: note, kind: "approval-alert" }); } catch {}
        try { if (process.env.OFFICE_ALERT_EMAIL) await sendEmail({ to: process.env.OFFICE_ALERT_EMAIL, subject: `Estimate #${q.number} approved`, text: note, kind: "approval-alert" }); } catch {}
        return redirect(res, `/api/e/${q.publicToken}?approved=1`);
      }
      return send(res, 200, estimatePage(q, await who(q.customer), settings, { approved: url.searchParams.has("approved") }));
    }
    if (path === "/api/stripe/webhook" && m === "POST") {
      const raw = await readRaw(req);
      if (!(await verifyStripeSignature(raw, req.headers["stripe-signature"]))) return fail(res, 400, "Bad signature");
      const ev = JSON.parse(raw);
      let result = "ignored";
      if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(ev.type)) result = await recordStripePayment(ev.data.object);
      return json(res, { received: true, result });
    }
    if ((path === "/api/twilio/inbound" || path === "/api/twilio/status") && m === "POST") {
      const params = await readBody(req);
      if (!validTwilioSignature(`${config.appUrl}${path}`, params, req.headers["x-twilio-signature"])) return fail(res, 403, "Bad signature");
      if (path === "/api/twilio/status") {
        const msg = params.MessageSid && (await findDoc("messages", "providerId", params.MessageSid));
        if (msg) await putDoc("messages", msg.id, { ...msg, status: params.MessageStatus });
        return send(res, 200, "<Response/>", { "Content-Type": "text/xml" });
      }
      const from = toE164(params.From);
      const all = [...(await listDocs("customers")), ...(await listDocs("leads"))];
      const c = all.find((x) => toE164(x.phone) === from);
      const body = String(params.Body || "").trim();
      const id = uid();
      await putDoc("messages", id, { id, at: new Date().toISOString(), channel: "sms", direction: "in", from, body, customer: c?.id || "", status: "received", unread: true });
      if (c && /^(c|y|yes|confirm(ed)?)\b/i.test(body)) {
        const job = (await listDocs("jobs")).filter((j) => j.customer === c.id && ["Scheduled", "Dispatched"].includes(j.status) && j.date >= todayPacific()).sort((a, b) => a.date.localeCompare(b.date))[0];
        if (job) await putDoc("jobs", job.id, { ...job, confirmedAt: new Date().toISOString() });
      }
      if (c && /^(stop|unsubscribe|cancel|end|quit)$/i.test(body)) await putDoc(c.stage ? "leads" : "customers", c.id, { ...c, smsOptOut: true });
      return send(res, 200, "<Response/>", { "Content-Type": "text/xml" });
    }
    if (path === "/api/leads/intake" && m === "POST") {
      const key = req.headers["x-intake-key"] || url.searchParams.get("key");
      if (!config.intakeKey || key !== config.intakeKey) return fail(res, 401, "Bad intake key");
      return json(res, { ok: true, ...(await intake(await readBody(req))) });
    }
    if (path === "/api/cron/daily") {
      if (!config.cronSecret || req.headers.authorization !== `Bearer ${config.cronSecret}`) return fail(res, 401, "Unauthorized");
      return json(res, await runDaily());
    }
    if (path === "/api/qbo/callback" && m === "GET") {
      const u = await currentUser(req);
      if (!u || u.role !== "admin") return fail(res, 401, "Sign in as an admin first");
      if (url.searchParams.get("error")) return redirect(res, "/#setup");
      await qbo.handleCallback({ code: url.searchParams.get("code"), state: url.searchParams.get("state"), realmId: url.searchParams.get("realmId") });
      return redirect(res, "/?qbo=connected#setup");
    }
    if (path === "/api/auth/login" && m === "POST") {
      const b = await readBody(req);
      const out = await login(b.email, b.password);
      if (out.error) return fail(res, 401, out.error);
      res.setHeader("Set-Cookie", out.cookie);
      return json(res, { ok: true });
    }
    if (path === "/api/auth/logout" && m === "POST") { res.setHeader("Set-Cookie", sessionCookie("", true)); return json(res, { ok: true }); }

    /* ---------- everything below needs a signed-in staff member ---------- */
    const user = await currentUser(req);
    if (!user) return fail(res, 401, "Please sign in");
    // Basic CSRF guard: state-changing calls must come from our own page.
    if (m !== "GET" && req.headers["x-requested-with"] !== "protec-crm") return fail(res, 403, "Bad request origin");
    const admin = user.role === "admin";

    if (path === "/api/me") return json(res, { user, integrations: integrations(), company: config.company, appUrl: config.appUrl, intakeUrl: admin && config.intakeKey ? `${config.appUrl}/api/leads/intake` : null, intakeKey: admin ? config.intakeKey || null : null, stripeWebhook: !!(await webhookSecret()), twilioInbound: !!(await kvGet("twilio_inbound")), qbo: integrations().qbo ? await qbo.status() : null });
    if (path === "/api/data" && m === "GET") {
      const since = url.searchParams.get("since");
      const valid = since && /^\d{4}-\d\d-\d\d[ T][\d:.]+([+-]\d\d(:?\d\d)?|Z)?$/.test(since);
      const rows = await changesSince(valid ? since : null);
      const cursor = rows.length ? rows[rows.length - 1].ts : valid ? since : "1970-01-01 00:00:00+00";
      return json(res, { cursor, full: !since, changes: rows.map((x) => ({ col: x.col, id: x.id, deleted: x.deleted, data: x.deleted ? null : x.data })), settings: await kvGet("settings") });
    }
    if ((r = path.match(/^\/api\/docs\/([a-z]+)\/([\w-]{1,80})$/))) {
      const [, col, id] = r;
      if (!COLLECTIONS.includes(col)) return fail(res, 404, "Unknown collection");
      if (!WRITE[user.role]?.includes(col)) return fail(res, 403, "Your role can't change " + col);
      if (m === "PUT") {
        const b = await readBody(req);
        const saved = await putDoc(col, id, mergeServerFields({ ...b, id }, await getDoc(col, id), col));
        return json(res, saved);
      }
      if (m === "DELETE") { if (user.role === "tech") return fail(res, 403, "Technicians can't delete"); await deleteDoc(col, id); return json(res, { ok: true }); }
    }
    if (path === "/api/settings" && m === "PUT") {
      if (user.role === "tech") return fail(res, 403, "Technicians can't change settings");
      const b = await readBody(req); await kvSet("settings", b); return json(res, { ok: true });
    }

    /* messaging */
    if (path === "/api/send" && m === "POST") {
      const b = await readBody(req);
      const base = { customer: b.customer || "", kind: b.kind || "manual", user: user.name || user.email };
      const out = b.channel === "email"
        ? await sendEmail({ ...base, to: b.to, subject: b.subject || `Message from ${config.company.name}`, text: b.body })
        : await sendSms({ ...base, to: b.to, body: b.body });
      return json(res, out);
    }
    if ((r = path.match(/^\/api\/invoices\/([\w-]+)\/(link|send)$/)) && m === "POST") {
      let inv = await getDoc("invoices", r[1]);
      if (!inv) return fail(res, 404, "Save the invoice first");
      inv = await withPayToken(inv);
      if (r[2] === "link") return json(res, { url: payUrl(inv), invoice: inv });
      const b = await readBody(req);
      const c = await who(inv.customer);
      const t = invoiceTotals(inv, (await settingsOf()).tax);
      const text = templates.invoice({ name: firstName(c), number: inv.number, amount: money2(t.bal > 0 ? t.bal : t.total), link: payUrl(inv), company: config.company.name });
      const base = { customer: inv.customer, kind: "invoice", user: user.name || user.email };
      const msg = b.channel === "email"
        ? await sendEmail({ ...base, to: b.to || c?.email, subject: `Invoice #${inv.number} from ${config.company.name}`, text })
        : await sendSms({ ...base, to: b.to || c?.phone, body: text });
      inv = await putDoc("invoices", inv.id, { ...inv, sentAt: new Date().toISOString() });
      return json(res, { message: msg, invoice: inv, url: payUrl(inv) });
    }
    if ((r = path.match(/^\/api\/quotes\/([\w-]+)\/(link|send)$/)) && m === "POST") {
      let q = await getDoc("quotes", r[1]);
      if (!q) return fail(res, 404, "Save the estimate first");
      q = await withPublicToken(q);
      if (r[2] === "link") return json(res, { url: estUrl(q), quote: q });
      const b = await readBody(req);
      const c = await who(q.customer);
      const text = templates.estimate({ name: firstName(c), number: q.number, link: estUrl(q), company: config.company.name });
      const base = { customer: q.customer, kind: "estimate", user: user.name || user.email };
      const msg = b.channel === "email"
        ? await sendEmail({ ...base, to: b.to || c?.email, subject: `Your estimate from ${config.company.name}`, text })
        : await sendSms({ ...base, to: b.to || c?.phone, body: text });
      if (q.status === "Draft") q = await putDoc("quotes", q.id, { ...q, status: "Sent" });
      return json(res, { message: msg, quote: q, url: estUrl(q) });
    }
    if ((r = path.match(/^\/api\/jobs\/([\w-]+)\/notify$/)) && m === "POST") {
      const j = await getDoc("jobs", r[1]);
      if (!j) return fail(res, 404, "Save the job first");
      const b = await readBody(req);
      const c = await who(j.customer);
      if (!c?.phone) return fail(res, 400, "This customer has no phone number");
      const tech = j.techId ? await getDoc("techs", j.techId) : null;
      const vars = { name: firstName(c), date: fdate(j.date), window: j.time, tech: tech?.name, company: config.company.name, eta: b.eta, url: config.company.reviewUrl };
      const body = { confirm: templates.confirm, onMyWay: templates.onMyWay, review: templates.review }[b.kind]?.(vars);
      if (!body) return fail(res, 400, "Unknown message type");
      return json(res, await sendSms({ to: c.phone, body, customer: c.id, kind: b.kind, user: user.name || user.email }));
    }

    /* one-click setup of the webhooks in Stripe and Twilio */
    if (path === "/api/setup/stripe" && m === "POST") {
      if (!admin) return fail(res, 403, "Only an admin can do this");
      return json(res, await registerWebhook());
    }
    if (path === "/api/setup/twilio" && m === "POST") {
      if (!admin) return fail(res, 403, "Only an admin can do this");
      const out = await configureTwilioNumber();
      await kvSet("twilio_inbound", { ...out, at: new Date().toISOString() });
      return json(res, out);
    }

    /* QuickBooks */
    if (path.startsWith("/api/qbo/")) {
      if (!admin) return fail(res, 403, "Only an admin can manage QuickBooks");
      if (!integrations().qbo) return fail(res, 400, "QuickBooks keys are not set");
      if (path === "/api/qbo/connect") return json(res, { url: await qbo.authUrl() });
      if (path === "/api/qbo/sync" && m === "POST") return json(res, await qbo.syncAll());
      if (path === "/api/qbo/status") return json(res, await qbo.status());
      if (path === "/api/qbo/disconnect" && m === "POST") { await qbo.disconnect(); return json(res, { ok: true }); }
    }

    /* staff accounts */
    if (path === "/api/users") {
      if (!admin) return fail(res, 403, "Only an admin can manage logins");
      if (m === "GET") return json(res, await listUsers());
      if (m === "POST") { const b = await readBody(req); return json(res, await createUser(b)); }
    }
    if ((r = path.match(/^\/api\/users\/([\w-]+)$/))) {
      if (!admin && r[1] !== user.id) return fail(res, 403, "Not allowed");
      if (m === "PUT") { const b = await readBody(req); await setPassword(r[1], b.password); return json(res, { ok: true }); }
      if (m === "DELETE" && admin) { if (r[1] === user.id) return fail(res, 400, "You can't remove yourself"); await deleteUser(r[1]); return json(res, { ok: true }); }
    }
    return fail(res, 404, "Not found");
  } catch (e) {
    console.error(e);
    return fail(res, /not set up|not connected|valid|first|Nothing left|no phone|keys/i.test(e.message) ? 400 : 500, e.message || "Server error");
  }
}
