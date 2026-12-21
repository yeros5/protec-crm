import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { putDoc } from "./db.js";
import { uid, esc } from "./http.js";

// US numbers in, E.164 out: "(559) 259-0745" -> "+15592590745".
export function toE164(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  if (String(phone || "").trim().startsWith("+") && d.length >= 8) return "+" + d;
  return null;
}

async function logMessage(m) {
  const id = uid();
  return putDoc("messages", id, { id, at: new Date().toISOString(), ...m });
}

export async function sendSms({ to, body, customer = "", kind = "manual", user = "" }) {
  const { sid, token, from, messagingServiceSid, apiBase } = config.twilio;
  if (!sid || !token || !(from || messagingServiceSid)) throw new Error("Texting is not set up yet (Twilio keys missing)");
  const num = toE164(to);
  if (!num) throw new Error("That phone number doesn't look valid");
  const form = new URLSearchParams({ To: num, Body: body });
  if (messagingServiceSid) form.set("MessagingServiceSid", messagingServiceSid); else form.set("From", from);
  form.set("StatusCallback", `${config.appUrl}/api/twilio/status`);
  const r = await fetch(`${apiBase}/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    await logMessage({ channel: "sms", direction: "out", to: num, body, customer, kind, user, status: "failed", error: data.message || r.statusText });
    throw new Error("Text failed: " + (data.message || r.statusText));
  }
  return logMessage({ channel: "sms", direction: "out", to: num, body, customer, kind, user, status: data.status || "queued", providerId: data.sid });
}

export async function sendEmail({ to, subject, text, html, customer = "", kind = "manual", user = "" }) {
  const { key, from, apiBase } = config.sendgrid;
  if (!key || !from) throw new Error("Email is not set up yet (SendGrid keys missing)");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to || ""))) throw new Error("That email address doesn't look valid");
  html ||= `<div style="font:15px/1.5 Arial,sans-serif;color:#111;max-width:640px">${esc(text).replace(/\n/g, "<br>")}</div>`;
  const r = await fetch(`${apiBase}/v3/mail/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: from, name: config.company.name },
      ...(config.company.email ? { reply_to: { email: config.company.email } } : {}),
      subject,
      content: [{ type: "text/plain", value: text }, { type: "text/html", value: html }],
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    await logMessage({ channel: "email", direction: "out", to, subject, body: text, customer, kind, user, status: "failed", error: t.slice(0, 300) });
    throw new Error("Email failed: " + (t.slice(0, 200) || r.statusText));
  }
  return logMessage({ channel: "email", direction: "out", to, subject, body: text, customer, kind, user, status: "sent", providerId: r.headers.get("x-message-id") || "" });
}

// Points the Twilio number's incoming-text webhook at this app, so customer replies arrive here.
export async function configureTwilioNumber() {
  const { sid, token, from, apiBase } = config.twilio;
  if (!sid || !token || !from) throw new Error("Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER first");
  const auth = { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64") };
  const list = await fetch(`${apiBase}/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(toE164(from) || from)}`, { headers: auth });
  const data = await list.json().catch(() => ({}));
  if (!list.ok) throw new Error("Twilio: " + (data.message || list.statusText));
  const num = data.incoming_phone_numbers?.[0];
  if (!num) throw new Error(`Twilio has no number ${from} on this account`);
  const smsUrl = `${config.appUrl}/api/twilio/inbound`;
  const r = await fetch(`${apiBase}/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers/${num.sid}.json`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ SmsUrl: smsUrl, SmsMethod: "POST" }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Twilio: " + (out.message || r.statusText));
  return { number: num.phone_number, smsUrl };
}

// https://www.twilio.com/docs/usage/security#validating-requests
export function validTwilioSignature(url, params, signature) {
  if (!config.twilio.token || !signature) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const want = Buffer.from(createHmac("sha1", config.twilio.token).update(data).digest("base64"));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

// Ready-made texts, matching ServiceTitan's customer notifications.
export const templates = {
  confirm: ({ name, date, window, company }) =>
    `Hi ${name || "there"}, this is ${company}. You're booked for ${date}${window ? " between " + window : ""}. Reply C to confirm or call us to reschedule.`,
  reminder: ({ name, date, window, company }) =>
    `Reminder from ${company}: we'll see you tomorrow, ${date}${window ? ", " + window : ""}. Reply C to confirm.`,
  onMyWay: ({ name, tech, company, eta }) =>
    `Hi ${name || "there"}, ${tech || "your technician"} from ${company} is on the way${eta ? " and should arrive in about " + eta : ""}.`,
  invoice: ({ name, number, amount, link, company }) =>
    `Hi ${name || "there"}, here is invoice #${number} from ${company} for ${amount}. View and pay securely: ${link}`,
  estimate: ({ name, number, link, company }) =>
    `Hi ${name || "there"}, your security camera estimate #${number} from ${company} is ready. View your options and approve online: ${link}`,
  receipt: ({ name, amount, number, company }) =>
    `Thank you ${name || ""}! ${company} received your payment of ${amount} for invoice #${number}.`,
  review: ({ name, company, url }) =>
    `Hi ${name || "there"}, thanks for choosing ${company}! If you're happy with the work, would you leave us a quick review?${url ? " " + url : ""} It really helps a local business.`,
  membership: ({ name, company, date }) =>
    `Hi ${name || "there"}, your ${company} maintenance visit is due around ${date}. Reply or call us to pick a time.`,
  overdue: ({ name, number, amount, link, company }) =>
    `Hi ${name || "there"}, a friendly reminder from ${company}: invoice #${number} has ${amount} due. Pay here: ${link}`,
};
