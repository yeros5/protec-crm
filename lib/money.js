// Same math as the browser app, so totals match on the server (Stripe, QuickBooks, texts).
export const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
export const round2 = (n) => Math.round(num(n) * 100) / 100;
export const money2 = (n) => "$" + num(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const lineSum = (items) => (items || []).reduce((a, i) => a + num(i.qty) * num(i.price), 0);
export const taxSum = (items, taxable, rate) =>
  taxable === false ? 0 : (items || []).filter((i) => i.taxable !== false).reduce((a, i) => a + num(i.qty) * num(i.price), 0) * num(rate) / 100;
export function invoiceTotals(v, taxRate) {
  const sub = lineSum(v.items), tax = taxSum(v.items, v.taxable, taxRate);
  const total = round2(sub + tax - num(v.discount));
  const paid = round2((v.payments || []).reduce((a, p) => a + num(p.amount), 0));
  return { sub: round2(sub), tax: round2(tax), total, paid, bal: round2(total - paid) };
}
export const options = (q) => (q.options && q.options.length ? q.options : [{ name: "Option", items: q.items || [] }]);
export function quoteTotals(q, i, taxRate) {
  const o = options(q)[i] || { items: [] };
  const sub = lineSum(o.items), tax = taxSum(o.items, q.taxable, taxRate);
  return { sub: round2(sub), tax: round2(tax), total: round2(sub + tax) };
}
export const ymd = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export function addDays(s, n) { const [a, b, c] = s.split("-").map(Number); const d = new Date(a, b - 1, c); d.setDate(d.getDate() + n); return ymd(d); }
export function fdate(s) { if (!s) return ""; const [a, b, c] = s.slice(0, 10).split("-").map(Number); return new Date(a, b - 1, c).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); }
// Business runs in Fresno: "today" for reminders means Pacific time, not the server's UTC.
export function todayPacific() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
