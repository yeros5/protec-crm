import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { kvGet, kvSet } from "./db.js";

function form(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out); else out.append(key, String(v));
  }
  return out;
}

export async function stripeApi(path, params, idempotencyKey) {
  if (!config.stripe.secretKey) throw new Error("Card payments are not set up yet (Stripe key missing)");
  const r = await fetch(`${config.stripe.apiBase}/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.stripe.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: form(params),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Stripe: " + (data.error?.message || r.statusText));
  return data;
}

// A fresh Checkout session for the invoice's current balance.
// Payment methods (card, Apple Pay, Google Pay, ACH) follow the Stripe dashboard settings.
export async function checkoutForInvoice(inv, balance, customer) {
  const cents = Math.round(balance * 100);
  if (cents < 50) throw new Error("Nothing left to pay on this invoice");
  const back = `${config.appUrl}/api/pay/${inv.payToken}`;
  return stripeApi("checkout/sessions", {
    mode: "payment",
    success_url: back + "?paid=1",
    cancel_url: back,
    client_reference_id: inv.id,
    customer_email: customer?.email || undefined,
    metadata: { invoice_id: inv.id, invoice_number: inv.number },
    payment_intent_data: { metadata: { invoice_id: inv.id, invoice_number: inv.number }, description: `${config.company.name} invoice #${inv.number}` },
    line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name: `Invoice #${inv.number}` } } } },
  }, `inv-${inv.id}-${cents}-${Math.floor(Date.now() / 600000)}`);
}

// The signing secret comes from STRIPE_WEBHOOK_SECRET, or from the endpoint the app
// registered itself with the "Connect Stripe webhook" button (stored in the database).
export async function webhookSecret() {
  return config.stripe.webhookSecret || (await kvGet("stripe_webhook"))?.secret || "";
}
export async function registerWebhook() {
  const url = `${config.appUrl}/api/stripe/webhook`;
  const ep = await stripeApi("webhook_endpoints", {
    url,
    description: "Protec CRM invoice payments",
    enabled_events: { 0: "checkout.session.completed", 1: "checkout.session.async_payment_succeeded" },
  });
  await kvSet("stripe_webhook", { id: ep.id, secret: ep.secret, url, livemode: ep.livemode, at: new Date().toISOString() });
  return { id: ep.id, url, livemode: ep.livemode };
}

// https://docs.stripe.com/webhooks#verify-manually
export async function verifyStripeSignature(raw, header, tolerance = 300) {
  const secret = await webhookSecret();
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")).filter((p) => p.length === 2 && p[0] === "t").map((p) => [p[0], p[1]]));
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > tolerance) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return sigs.some((s) => { const got = Buffer.from(s); return got.length === want.length && timingSafeEqual(got, want); });
}
