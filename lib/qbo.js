// QuickBooks Online: OAuth connection and one-way sync (CRM -> QuickBooks)
// of customers, invoices and payments. QuickBooks ids are stored on each CRM record.
import { config } from "./config.js";
import { kvGet, kvSet, listDocs, putDoc, getDoc } from "./db.js";
import { token as newToken } from "./http.js";
import { invoiceTotals, num, round2 } from "./money.js";

const basic = () => "Basic " + Buffer.from(`${config.qbo.clientId}:${config.qbo.clientSecret}`).toString("base64");
const redirectUri = () => `${config.appUrl}/api/qbo/callback`;

export async function authUrl() {
  const state = newToken();
  await kvSet("qbo_state", { state, at: Date.now() });
  const p = new URLSearchParams({ client_id: config.qbo.clientId, response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: redirectUri(), state });
  return `${config.qbo.authBase}?${p}`;
}

async function tokenCall(params) {
  const r = await fetch(config.qbo.tokenUrl, {
    method: "POST",
    headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("QuickBooks sign-in failed: " + (data.error_description || data.error || r.statusText));
  return data;
}

export async function handleCallback({ code, state, realmId }) {
  const saved = await kvGet("qbo_state");
  if (!saved || saved.state !== state || Date.now() - saved.at > 15 * 60 * 1000) throw new Error("QuickBooks connection expired, please try again");
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  await kvSet("qbo", { realmId, access: t.access_token, refresh: t.refresh_token, exp: Date.now() + t.expires_in * 1000, connectedAt: new Date().toISOString() });
}

async function session() {
  const s = await kvGet("qbo");
  if (!s) throw new Error("QuickBooks is not connected");
  if (Date.now() > s.exp - 60_000) {
    const t = await tokenCall({ grant_type: "refresh_token", refresh_token: s.refresh });
    Object.assign(s, { access: t.access_token, refresh: t.refresh_token || s.refresh, exp: Date.now() + t.expires_in * 1000 });
    await kvSet("qbo", s);
  }
  return s;
}

async function api(method, path, body) {
  const s = await session();
  const sep = path.includes("?") ? "&" : "?";
  const r = await fetch(`${config.qbo.apiBase}/v3/company/${s.realmId}/${path}${sep}minorversion=${config.qbo.minorVersion}`, {
    method,
    headers: { Authorization: `Bearer ${s.access}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const f = data.Fault?.Error?.[0];
    const err = new Error("QuickBooks: " + (f ? `${f.Message} ${f.Detail || ""}`.trim() : r.statusText));
    err.code = f?.code;
    throw err;
  }
  return data;
}
const query = (sql) => api("GET", "query?query=" + encodeURIComponent(sql));
const qs = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export async function status() {
  const s = await kvGet("qbo");
  const last = await kvGet("qbo_last_sync");
  return { connected: !!s, connectedAt: s?.connectedAt || null, environment: config.qbo.environment, lastSync: last };
}
export const disconnect = () => kvSet("qbo", null);

// One service item that every CRM line posts to, so QuickBooks reports stay simple.
async function salesItem(name = "CRM sales") {
  const found = await query(`select * from Item where Name = '${qs(name)}'`);
  if (found.QueryResponse?.Item?.[0]) return found.QueryResponse.Item[0].Id;
  const acct = await query("select * from Account where AccountType = 'Income' maxresults 1");
  const income = acct.QueryResponse?.Account?.[0];
  if (!income) throw new Error("QuickBooks has no income account to post sales to");
  const r = await api("POST", "item", { Name: name, Type: "Service", IncomeAccountRef: { value: income.Id } });
  return r.Item.Id;
}

async function syncCustomer(c) {
  if (c.qboId) return c.qboId;
  const display = (c.business || c.name || "Customer").slice(0, 90);
  const found = await query(`select * from Customer where DisplayName = '${qs(display)}'`);
  let id = found.QueryResponse?.Customer?.[0]?.Id;
  if (!id) {
    const body = { DisplayName: display };
    if (c.business) body.CompanyName = c.business.slice(0, 90);
    if (c.name) { const [g, ...f] = c.name.split(" "); body.GivenName = g.slice(0, 25); if (f.length) body.FamilyName = f.join(" ").slice(0, 25); }
    if (c.phone) body.PrimaryPhone = { FreeFormNumber: c.phone };
    if (c.email) body.PrimaryEmailAddr = { Address: c.email };
    if (c.billing || c.address) body.BillAddr = { Line1: (c.billing || c.address).slice(0, 500) };
    id = (await api("POST", "customer", body)).Customer.Id;
  }
  await putDoc("customers", c.id, { ...c, qboId: id });
  return id;
}

async function syncInvoice(v, customers, itemId, taxRate) {
  const c = customers[v.customer];
  if (!c) return null; // leads aren't pushed to accounting until they become customers
  const custId = await syncCustomer(c);
  const t = invoiceTotals(v, taxRate);
  if (!v.qboId) {
    const lines = (v.items || []).filter((i) => num(i.qty) * num(i.price) !== 0).map((i) => ({
      DetailType: "SalesItemLineDetail",
      Amount: round2(num(i.qty) * num(i.price)),
      Description: String(i.name || "").slice(0, 4000),
      SalesItemLineDetail: { ItemRef: { value: itemId }, Qty: num(i.qty), UnitPrice: num(i.price) },
    }));
    if (t.tax) lines.push({ DetailType: "SalesItemLineDetail", Amount: t.tax, Description: `Sales tax ${taxRate}%`, SalesItemLineDetail: { ItemRef: { value: await salesItem("Sales tax (from CRM)") }, Qty: 1, UnitPrice: t.tax } });
    if (num(v.discount)) lines.push({ DetailType: "DiscountLineDetail", Amount: round2(v.discount), DiscountLineDetail: { PercentBased: false } });
    if (!lines.length) return null;
    const body = { CustomerRef: { value: custId }, DocNumber: String(v.number).slice(0, 21), TxnDate: v.date, Line: lines };
    if (v.due) body.DueDate = v.due;
    if (c.email) body.BillEmail = { Address: c.email };
    const r = await api("POST", "invoice", body);
    v = { ...v, qboId: r.Invoice.Id };
    await putDoc("invoices", v.id, v);
  }
  // Payments recorded in the CRM (Stripe or by hand) that QuickBooks hasn't seen yet.
  let changed = false;
  const pays = (v.payments || []).map((p) => ({ ...p }));
  for (const p of pays) {
    if (p.qboId || !num(p.amount)) continue;
    const r = await api("POST", "payment", {
      CustomerRef: { value: custId }, TotalAmt: round2(p.amount), TxnDate: p.date,
      PaymentRefNum: String(p.ref || p.method || "").slice(0, 21),
      Line: [{ Amount: round2(p.amount), LinkedTxn: [{ TxnId: v.qboId, TxnType: "Invoice" }] }],
    });
    p.qboId = r.Payment.Id; changed = true;
  }
  if (changed) await putDoc("invoices", v.id, { ...(await getDoc("invoices", v.id)), payments: pays });
  return v.qboId;
}

export async function syncAll() {
  const settings = (await kvGet("settings")) || {};
  const taxRate = settings.tax ?? 8.35;
  const customers = Object.fromEntries((await listDocs("customers")).map((c) => [c.id, c]));
  const itemId = await salesItem();
  const out = { customers: 0, invoices: 0, errors: [] };
  for (const c of Object.values(customers)) {
    if (c.qboId) continue;
    try { await syncCustomer(c); out.customers++; } catch (e) { out.errors.push(`${c.business || c.name}: ${e.message}`); }
  }
  // Re-read so customers carry their new qboId.
  const fresh = Object.fromEntries((await listDocs("customers")).map((c) => [c.id, c]));
  for (const v of await listDocs("invoices")) {
    if (v.void) continue;
    const pending = !v.qboId || (v.payments || []).some((p) => !p.qboId);
    if (!pending) continue;
    try { if (await syncInvoice(v, fresh, itemId, taxRate)) out.invoices++; } catch (e) { out.errors.push(`Invoice #${v.number}: ${e.message}`); }
  }
  await kvSet("qbo_last_sync", { at: new Date().toISOString(), ...out, errors: out.errors.slice(0, 20) });
  return out;
}
