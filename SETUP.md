# Going live

About an hour of clicking. Each service has a free or pay-as-you-go plan. Do the steps in order;
every key goes into Vercel under **Project → Settings → Environment Variables**, then redeploy.
Make long random strings with `openssl rand -hex 32` (or any password generator).

## 1. Hosting and database (Vercel + Neon)

1. Sign in at vercel.com with GitHub and **Add New → Project → import `protec-crm`**. Framework: *Other*. Deploy.
2. In the project, **Storage → Create Database → Neon (Postgres)** and connect it. That adds `DATABASE_URL`.
3. Add variables:
   - `APP_URL`: the site address, e.g. `https://protec-crm.vercel.app` (or your own domain, see step 7)
   - `SESSION_SECRET`: a long random string
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: the owner's first login (change the password after signing in)
   - `COMPANY_NAME`, `COMPANY_PHONE`, `COMPANY_EMAIL`, `GOOGLE_REVIEW_URL`
   - `OFFICE_ALERT_PHONE`, `OFFICE_ALERT_EMAIL`: who hears about new web leads and approved estimates
   - `LEAD_INTAKE_KEY`, `CRON_SECRET`: two more long random strings
4. Redeploy, open the site and sign in. Tables are created automatically on first use.
5. In **Setup → Staff logins**, add the office staff and technicians. Technicians can work jobs but can't delete records or change prices.

The daily job in `vercel.json` runs at 16:00 UTC (8 AM Pacific in winter, 9 AM in summer): appointment reminders for tomorrow,
membership visit reminders, overdue invoice reminders and a QuickBooks sync. Vercel sends `CRON_SECRET` automatically.

## 2. Website leads (Gravity Forms)

1. Upload `wordpress/protec-crm-leads.php` to `wp-content/mu-plugins/` on protecfresno.com (create the folder if it isn't there).
2. Add to `wp-config.php`, above "That's all, stop editing":
   ```php
   define( 'PROTEC_CRM_INTAKE_URL', 'https://YOUR-APP-URL/api/leads/intake' );
   define( 'PROTEC_CRM_INTAKE_KEY', 'same value as LEAD_INTAKE_KEY' );
   ```
3. Submit the contact form once. The lead shows in **Pipeline**, the office gets a text/email, and the visitor gets a thank-you email.

Any other form tool can post JSON to the same URL with the `X-Intake-Key` header. Field labels such as
Name, Phone, Email, Address and Message are recognized; anything else is kept in the lead's notes.

## 3. Card payments (Stripe)

1. Create the account at stripe.com and finish business verification (bank account for payouts).
2. **Developers → API keys**: copy the *Secret key* into `STRIPE_SECRET_KEY`.
3. **Developers → Webhooks → Add endpoint**: URL `https://YOUR-APP-URL/api/stripe/webhook`,
   events `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Copy the *Signing secret* into `STRIPE_WEBHOOK_SECRET`.
4. Optional: **Settings → Payment methods**: turn on Apple Pay, Google Pay and ACH bank transfer (lower fees for big installs).

Use test keys (`sk_test_…`) first and pay with card 4242 4242 4242 4242 to see the payment land on the invoice.

## 4. Texting (Twilio)

1. Create the account at twilio.com and buy a local 559 number.
2. US business texting requires **A2P 10DLC registration** (Messaging → Regulatory compliance). Register the brand and a
   "customer care / account notifications" campaign. Approval usually takes a few days; texts may be blocked until then.
3. Copy *Account SID* and *Auth Token* into `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, and the number (`+1559…`) into
   `TWILIO_FROM_NUMBER` (or the Messaging Service SID into `TWILIO_MESSAGING_SERVICE_SID`).
4. On the number's settings, set **A message comes in** to Webhook, POST, `https://YOUR-APP-URL/api/twilio/inbound`.
   Customer replies then show under the customer's Messages tab and on the Today screen; replying **C** confirms their next appointment and **STOP** opts them out.

## 5. Email (SendGrid)

1. Create the account at sendgrid.com. **Settings → Sender authentication**: authenticate the protecfresno.com domain (adds DNS records) or at least verify a single sender.
2. **Settings → API Keys → Create** (Mail Send permission) into `SENDGRID_API_KEY`; the verified address into `SENDGRID_FROM_EMAIL`.

## 6. QuickBooks Online

1. At developer.intuit.com create an app with the **Accounting** scope.
2. Under *Keys and credentials* add the redirect URI `https://YOUR-APP-URL/api/qbo/callback`.
3. Put the keys in `QBO_CLIENT_ID` and `QBO_CLIENT_SECRET`. Start with `QBO_ENVIRONMENT=sandbox`; switch to `production`
   with the production keys after Intuit's app assessment questionnaire.
4. In the CRM, **Setup → Connect QuickBooks**, sign in to the company, then **Sync to QuickBooks now**.

What syncs (CRM → QuickBooks, once per record): customers, invoices (lines post to a "CRM sales" service item, sales tax as
its own line) and payments, applied to their invoice. Edits made later in the CRM are not pushed again, so fix posted invoices
in QuickBooks. Ask the bookkeeper whether they want tax posted this way or through QuickBooks' automated sales tax.

## 7. Own domain (optional)

In Vercel **Settings → Domains** add e.g. `crm.protecfresno.com` and create the CNAME it shows at the domain's DNS host.
Then update `APP_URL`, the Stripe webhook, Twilio webhook and QuickBooks redirect URI to the new address.

## Moving data from the preview app

The earlier preview kept its data in Claude. Ask Claude to export it, then import with the API, or re-enter the pricebook
in **Pricebook** (prices there were samples anyway).
