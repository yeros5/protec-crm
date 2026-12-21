// Turns a website contact-form submission (Gravity Forms or anything that can POST)
// into a CRM lead, then lets the office and the visitor know.
import { config } from "./config.js";
import { putDoc, listDocs, kvGet } from "./db.js";
import { uid } from "./http.js";
import { sendSms, sendEmail, toE164 } from "./notify.js";
import { todayPacific } from "./money.js";

export function normalize(raw) {
  // Flatten one level of nesting ({fields:{...}} or {entry:{...}}) and lowercase labels.
  const flat = {};
  const add = (o) => { for (const [k, v] of Object.entries(o || {})) { if (v && typeof v === "object" && !Array.isArray(v)) add(v); else flat[k.toLowerCase().trim()] = Array.isArray(v) ? v.join(", ") : v; } };
  add(raw);
  const used = new Set();
  const val = (k) => String(flat[k] ?? "").trim();
  const pick = (...patterns) => {
    for (const p of patterns) for (const k of Object.keys(flat)) if (!used.has(k) && p.test(k) && val(k)) { used.add(k); return val(k); }
    return "";
  };
  const pickAll = (p) => Object.keys(flat).filter((k) => !used.has(k) && p.test(k) && val(k)).map((k) => { used.add(k); return val(k); });
  const first = pick(/\(first\)|^first|first name/), last = pick(/\(last\)|^last|last name/);
  pickAll(/\((prefix|middle|suffix)\)/);
  const lead = {
    name: [first, last].filter(Boolean).join(" ") || pick(/^(your )?(full )?name$|contact name|^name\b/),
    business: pick(/company|business|organization/),
    email: pick(/e-?mail/),
    phone: pick(/phone|mobile|cell|tel/),
    address: pickAll(/address|street|city|state|zip|postal/).join(", "),
    cams: parseInt(pick(/camera|how many/)) || "",
    service: pick(/service|interest|type of|residential|commercial/),
    notes: pick(/message|comment|question|details|how can we help|describe/),
  };
  const skip = /key|token|nonce|form_id|entry_id|user_agent|^ip$|honeypot|website_url/;
  const extra = Object.keys(flat).filter((k) => !used.has(k) && !skip.test(k) && val(k)).map((k) => `${k}: ${val(k)}`);
  if (extra.length) lead.notes = [lead.notes, extra.join("\n")].filter(Boolean).join("\n\n");
  if (lead.service) lead.notes = `Interested in: ${lead.service}\n${lead.notes}`.trim();
  return lead;
}

export async function intake(raw) {
  // Honeypot: any field named "honeypot" or "website_url" that only bots fill.
  if (raw?.honeypot || raw?.website_url) return { skipped: "spam" };
  const l = normalize(raw);
  if (!l.name && !l.phone && !l.email) throw new Error("The form didn't include a name, phone or email");
  const settings = (await kvGet("settings")) || {};
  const existing = (await listDocs("customers")).find((c) => (l.phone && toE164(c.phone) && toE164(c.phone) === toE164(l.phone)) || (l.email && c.email && c.email.toLowerCase() === l.email.toLowerCase()));
  const id = uid();
  const lead = await putDoc("leads", id, {
    id, name: l.name, business: l.business, phone: l.phone, email: l.email, address: l.address, cams: l.cams,
    notes: (existing ? `Existing customer: ${existing.business || existing.name}\n` : "") + l.notes,
    stage: "New lead", source: "Website form", followUp: todayPacific(), created: new Date().toISOString(), fromWebsite: true,
  });
  const results = { lead: id };
  const summary = `New website lead: ${l.name || l.business || "No name"}${l.phone ? ", " + l.phone : ""}${l.email ? ", " + l.email : ""}${l.notes ? "\n" + l.notes.slice(0, 300) : ""}`;
  const alertPhone = process.env.OFFICE_ALERT_PHONE, alertEmail = process.env.OFFICE_ALERT_EMAIL;
  try { if (alertPhone) await sendSms({ to: alertPhone, body: summary.slice(0, 600), kind: "lead-alert" }); } catch (e) { results.alertSms = e.message; }
  try { if (alertEmail) await sendEmail({ to: alertEmail, subject: `New website lead: ${l.name || l.business || l.phone}`, text: summary + `\n\nOpen the CRM: ${config.appUrl}/#pipeline`, kind: "lead-alert" }); } catch (e) { results.alertEmail = e.message; }
  if (settings.autoReply !== false) {
    const msg = `Hi ${l.name ? l.name.split(" ")[0] : "there"}, thanks for contacting ${config.company.name}! We got your request and will call you shortly. Questions? ${config.company.phone}`;
    try { if (l.phone && settings.autoReplySms) await sendSms({ to: l.phone, body: msg, customer: id, kind: "auto-reply" }); } catch (e) { results.replySms = e.message; }
    try { if (l.email) await sendEmail({ to: l.email, subject: `Thanks for contacting ${config.company.name}`, text: msg, customer: id, kind: "auto-reply" }); } catch (e) { results.replyEmail = e.message; }
  }
  return { ...results, lead: lead.id };
}
