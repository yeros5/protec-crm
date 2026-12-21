# Protec CRM

Field service CRM for Protec Security, a security camera installer in Fresno, CA.
It covers what small installers use ServiceTitan or Jobber for:

- **Book a call**: phone intake that finds the customer or creates a lead and books the job
- **Dispatch board**: a column per technician per day, drag and drop, status buttons
- **Pipeline** of leads, from the website form, calls and referrals
- **Customers** with sites, installed equipment and serial numbers, full history and two-way texts
- **Good / better / best estimates** that customers can view and approve online
- **Jobs** with clock in/out, confirmation and on-my-way texts, review requests
- **Invoices** with online card payment (Stripe), manual payments, overdue aging and reminders
- **Memberships** (maintenance plans) with visit and renewal reminders
- **Pricebook** with costs, margins and stock
- **Team** timesheets and **Reports**
- **QuickBooks Online** sync of customers, invoices and payments

## How it's built

- `public/index.html`: the whole staff app (plain HTML, CSS and JavaScript, no build step)
- `api/index.js` + `lib/`: one Node serverless function (Vercel) with the API, webhooks and customer pages
- Postgres: every record is a JSON document in one `docs` table, plus `users` and `kv`
- Stripe, Twilio, SendGrid and QuickBooks are called over their REST APIs; the only dependencies are `pg` and `bcryptjs`

## Run it locally

```bash
npm install
cp .env.example .env      # fill in DATABASE_URL, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm run migrate
npm run dev               # http://localhost:3000
```

Tests use a real Postgres and a fake Stripe/Twilio/SendGrid/QuickBooks:

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/crm_test npm test
```

Going live, step by step: see [SETUP.md](SETUP.md).

## Demo data

Setup → **Load demo data** fills the app with made-up Fresno customers, jobs, estimates and invoices
(all fictional, phone numbers 555-01xx). **Remove demo data** deletes only those records.
From the command line: `CRM_URL=... CRM_EMAIL=... CRM_PASSWORD=... node scripts/seed-demo.js`.
