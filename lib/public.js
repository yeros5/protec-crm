// Customer-facing pages: view and pay an invoice, view and approve an estimate.
// They are reached by an unguessable token, not by login.
import { config } from "./config.js";
import { esc } from "./http.js";
import { invoiceTotals, quoteTotals, options, money2, fdate, num } from "./money.js";

const shell = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font:16px/1.5 Inter,system-ui,Arial,sans-serif;color:#14161a;background:#f4f6f6}
header{background:#0b5d63;color:#fff;padding:20px 16px}header div{max-width:760px;margin:auto}header b{font-size:22px;display:block}
main{max-width:760px;margin:20px auto;padding:0 16px 40px}.box{background:#fff;border-radius:14px;padding:20px;margin-bottom:16px;border:1px solid #dfe3e5}
table{width:100%;border-collapse:collapse}td,th{padding:8px 4px;border-bottom:1px solid #eef0f1;text-align:left;vertical-align:top}td.r,th.r{text-align:right;white-space:nowrap}
.tot td{border:0;padding:3px 4px}.big{font-size:22px;font-weight:700}
button,.btn{display:inline-block;font:inherit;font-weight:600;background:#0b5d63;color:#fff;border:0;border-radius:10px;padding:14px 22px;min-height:48px;cursor:pointer;text-decoration:none}
.opt{border:2px solid #dfe3e5}.opt.rec{border-color:#0b5d63}.tag{display:inline-block;font-size:12px;font-weight:700;padding:2px 8px;border-radius:99px;background:#e1efef;color:#0b5d63}
.ok{background:#e6f4ea;color:#1d6b3a;padding:12px 16px;border-radius:10px;font-weight:600}.muted{color:#5b6268;font-size:14px}
</style></head><body><header><div><b>${esc(config.company.name)}</b>${esc(config.company.phone)}</div></header><main>${body}</main></body></html>`;

const itemsTable = (items) => `<table><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr>${(items || []).map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${esc(num(i.qty))}</td><td class="r">${money2(i.price)}</td><td class="r">${money2(num(i.qty) * num(i.price))}</td></tr>`).join("")}</table>`;

export function invoicePage(inv, customer, settings, { paid, canPay }) {
  const t = invoiceTotals(inv, settings.tax);
  const who = customer ? esc(customer.business || customer.name) : "";
  return shell(`Invoice ${inv.number}`, `
  ${paid ? `<p class="ok">Thank you! Your payment went through. A receipt is on its way.</p>` : ""}
  <div class="box"><h1 style="margin:0 0 4px;font-size:26px">Invoice #${esc(inv.number)}</h1><p class="muted">${who}${customer?.address ? " · " + esc(customer.address) : ""}<br>Issued ${fdate(inv.date)}${inv.due ? " · Due " + fdate(inv.due) : ""}</p>
  ${itemsTable(inv.items)}
  <table class="tot" style="margin-top:10px"><tr><td class="r">Subtotal</td><td class="r" style="width:120px">${money2(t.sub)}</td></tr><tr><td class="r">Sales tax</td><td class="r">${money2(t.tax)}</td></tr>${num(inv.discount) ? `<tr><td class="r">Discount</td><td class="r">-${money2(inv.discount)}</td></tr>` : ""}<tr><td class="r">Total</td><td class="r">${money2(t.total)}</td></tr><tr><td class="r">Paid</td><td class="r">${money2(t.paid)}</td></tr><tr><td class="r big">Balance due</td><td class="r big">${money2(Math.max(0, t.bal))}</td></tr></table>
  ${inv.notes ? `<p class="muted" style="white-space:pre-wrap">${esc(inv.notes)}</p>` : ""}</div>
  ${t.bal > 0.49 && canPay && !inv.void ? `<form method="post" action="/api/pay/${esc(inv.payToken)}"><button>Pay ${money2(t.bal)} securely</button></form><p class="muted">Payments are processed by Stripe. Card, Apple Pay, Google Pay and bank transfer may be offered.</p>` : t.bal <= 0.005 ? `<p class="ok">This invoice is paid in full.</p>` : `<p class="muted">To pay, call ${esc(config.company.phone)}.</p>`}`);
}

export function estimatePage(q, customer, settings, { approved }) {
  const opts = options(q);
  const done = q.status === "Accepted";
  return shell(`Estimate ${q.number}`, `
  ${approved ? `<p class="ok">Thank you! We received your approval and will call you to schedule the install.</p>` : ""}
  <div class="box"><h1 style="margin:0 0 4px;font-size:26px">${esc(q.title || "Estimate")} <span class="muted">#${esc(q.number)}</span></h1><p class="muted">${customer ? esc(customer.business || customer.name) : ""}${customer?.address ? " · " + esc(customer.address) : ""} · ${fdate(q.date)}</p>${q.notes ? `<p style="white-space:pre-wrap">${esc(q.notes)}</p>` : ""}</div>
  ${opts.map((o, i) => { const t = quoteTotals(q, i, settings.tax); const rec = num(q.recommended) === i; const chosen = done && q.chosen === i;
    return `<div class="box opt ${rec ? "rec" : ""}"><h2 style="margin:0 0 8px">${esc(o.name)} ${rec ? `<span class="tag">Recommended</span>` : ""} ${chosen ? `<span class="tag">Approved</span>` : ""}</h2>${itemsTable(o.items)}
    <p style="text-align:right;margin:10px 0">Tax ${money2(t.tax)} · <span class="big">${money2(t.total)}</span></p>
    ${!done && q.status !== "Declined" ? `<form method="post" action="/api/e/${esc(q.publicToken)}"><input type="hidden" name="option" value="${i}"><label style="display:block;margin-bottom:8px" class="muted">Your name<br><input name="signer" required style="font:inherit;padding:10px;border:1px solid #ccd;border-radius:8px;width:100%;max-width:320px"></label><button>Approve ${esc(o.name)}</button></form>` : ""}</div>`; }).join("")}
  <p class="muted">Questions? Call ${esc(config.company.phone)}.</p>`);
}

export const notFoundPage = () => shell("Not found", `<div class="box"><h1>This link is no longer valid</h1><p>Please call ${esc(config.company.phone)}.</p></div>`);
