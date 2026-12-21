// Runs once a day (see vercel.json): reminders and QuickBooks sync.
// Each reminder is sent once; a flag on the record stops repeats.
import { config, integrations } from "./config.js";
import { listDocs, getDoc, putDoc, kvGet, claimOnce } from "./db.js";
import { sendSms, sendEmail, templates } from "./notify.js";
import { invoiceTotals, money2, fdate, addDays, todayPacific } from "./money.js";
import { syncAll, status as qboStatus } from "./qbo.js";
import { token } from "./http.js";

export async function runDaily() {
  const today = todayPacific();
  const tomorrow = addDays(today, 1);
  const settings = (await kvGet("settings")) || {};
  const auto = settings.automations || {};
  const out = { reminders: 0, membership: 0, overdue: 0, errors: [] };
  const company = config.company.name;
  const who = async (id) => (await getDoc("customers", id)) || (await getDoc("leads", id));
  const canText = integrations().twilio, canEmail = integrations().sendgrid;

  async function tell(c, kind, sms, subject) {
    if (canText && c.phone && c.smsOptOut !== true) return sendSms({ to: c.phone, body: sms, customer: c.id, kind });
    if (canEmail && c.email) return sendEmail({ to: c.email, subject, text: sms, customer: c.id, kind });
    throw new Error("no phone or email on file");
  }

  if (auto.apptReminders !== false) {
    for (const j of await listDocs("jobs")) {
      if (j.date !== tomorrow || !["Scheduled", "Dispatched"].includes(j.status) || j.reminderSent === j.date) continue;
      if (!(await claimOnce(`remind:${j.id}:${j.date}`))) continue;
      try {
        const c = await who(j.customer); if (!c) continue;
        await tell(c, "reminder", templates.reminder({ name: (c.name || "").split(" ")[0], date: fdate(j.date), window: j.time, company }), `Reminder: ${company} appointment tomorrow`);
        await putDoc("jobs", j.id, { ...j, reminderSent: j.date }); out.reminders++;
      } catch (e) { out.errors.push(`Job ${j.number}: ${e.message}`); }
    }
  }
  if (auto.membershipReminders !== false) {
    for (const m of await listDocs("memberships")) {
      if (m.status !== "Active" || !m.nextVisit || m.nextVisit > addDays(today, 14) || m.reminded === m.nextVisit) continue;
      if (!(await claimOnce(`mvisit:${m.id}:${m.nextVisit}`))) continue;
      try {
        const c = await who(m.customer); if (!c) continue;
        await tell(c, "membership", templates.membership({ name: (c.name || "").split(" ")[0], company, date: fdate(m.nextVisit) }), `Your ${company} maintenance visit is due`);
        await putDoc("memberships", m.id, { ...m, reminded: m.nextVisit }); out.membership++;
      } catch (e) { out.errors.push(`Membership: ${e.message}`); }
    }
  }
  if (auto.overdueReminders !== false) {
    for (let v of await listDocs("invoices")) {
      if (v.void || !v.due) continue;
      const t = invoiceTotals(v, settings.tax ?? 8.35);
      if (t.bal <= 0.49) continue;
      const late = Math.round((new Date(today) - new Date(v.due)) / 864e5);
      const step = [30, 14, 3].find((d) => late >= d);
      if (!step || (v.overdueSteps || []).includes(step)) continue;
      if (!(await claimOnce(`overdue:${v.id}:${step}`))) continue;
      try {
        const c = await who(v.customer); if (!c) continue;
        if (!v.payToken) v = { ...v, payToken: token() };
        const link = `${config.appUrl}/api/pay/${v.payToken}`;
        await tell(c, "overdue", templates.overdue({ name: (c.name || "").split(" ")[0], number: v.number, amount: money2(t.bal), link, company }), `Invoice #${v.number} from ${company}`);
        await putDoc("invoices", v.id, { ...v, overdueSteps: [...(v.overdueSteps || []), step] }); out.overdue++;
      } catch (e) { out.errors.push(`Invoice ${v.number}: ${e.message}`); }
    }
  }
  if (integrations().qbo && (await qboStatus()).connected) {
    try { out.qbo = await syncAll(); } catch (e) { out.errors.push("QuickBooks: " + e.message); }
  }
  return out;
}
