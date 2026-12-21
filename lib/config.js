// All settings come from environment variables. See .env.example and SETUP.md.
const e = process.env;
export const config = {
  appUrl: (e.APP_URL || "http://localhost:3000").replace(/\/$/, ""),
  databaseUrl: e.DATABASE_URL || "",
  sessionSecret: e.SESSION_SECRET || "",
  adminEmail: e.ADMIN_EMAIL || "",
  adminPassword: e.ADMIN_PASSWORD || "",
  intakeKey: e.LEAD_INTAKE_KEY || "",
  cronSecret: e.CRON_SECRET || "",
  company: {
    name: e.COMPANY_NAME || "Protec Security",
    phone: e.COMPANY_PHONE || "(559) 259-0745",
    email: e.COMPANY_EMAIL || "",
    reviewUrl: e.GOOGLE_REVIEW_URL || "",
  },
  stripe: {
    secretKey: e.STRIPE_SECRET_KEY || "",
    webhookSecret: e.STRIPE_WEBHOOK_SECRET || "",
    apiBase: e.STRIPE_API_BASE || "https://api.stripe.com",
  },
  twilio: {
    sid: e.TWILIO_ACCOUNT_SID || "",
    token: e.TWILIO_AUTH_TOKEN || "",
    from: e.TWILIO_FROM_NUMBER || "",
    messagingServiceSid: e.TWILIO_MESSAGING_SERVICE_SID || "",
    apiBase: e.TWILIO_API_BASE || "https://api.twilio.com",
  },
  sendgrid: {
    key: e.SENDGRID_API_KEY || "",
    from: e.SENDGRID_FROM_EMAIL || "",
    apiBase: e.SENDGRID_API_BASE || "https://api.sendgrid.com",
  },
  qbo: {
    clientId: e.QBO_CLIENT_ID || "",
    clientSecret: e.QBO_CLIENT_SECRET || "",
    environment: e.QBO_ENVIRONMENT === "production" ? "production" : "sandbox",
    authBase: e.QBO_AUTH_BASE || "https://appcenter.intuit.com/connect/oauth2",
    tokenUrl: e.QBO_TOKEN_URL || "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
    apiBase: e.QBO_API_BASE || "",
    minorVersion: e.QBO_MINOR_VERSION || "75",
  },
};
config.qbo.apiBase ||= config.qbo.environment === "production"
  ? "https://quickbooks.api.intuit.com"
  : "https://sandbox-quickbooks.api.intuit.com";

export const integrations = () => ({
  stripe: !!(config.stripe.secretKey && config.stripe.webhookSecret),
  twilio: !!(config.twilio.sid && config.twilio.token && (config.twilio.from || config.twilio.messagingServiceSid)),
  sendgrid: !!(config.sendgrid.key && config.sendgrid.from),
  qbo: !!(config.qbo.clientId && config.qbo.clientSecret),
  intake: !!config.intakeKey,
});
