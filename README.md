# AI Chatbot for Banking Modules

React implementation of the BCA project "AI Chatbot for Banking Modules"
(First Security Bank). Everything runs in the browser; data is kept in
`localStorage`, so no backend or database setup is needed.

## Run

```bash
npm install
npm run dev        # http://localhost:3140
npm test           # NLP + dialogue + validation tests
npm run build      # production build in dist/
```

## Demo logins

| Role     | User name  | Password  |
|----------|------------|-----------|
| Admin    | `admin`    | `admin123`|
| Customer | `nanmalar` | `user123` |
| Customer | `dhinesh`  | `user123` |

`kannan` exists but is Inactive, to show the login check.
"Reset demo data" in the admin sidebar restores everything.

## What maps to the report

| Report module          | Where |
|------------------------|-------|
| Context recognition    | `src/lib/speech.js` (mic → text, replies read aloud) |
| Preprocessing          | `src/lib/nlp.js` `preprocess()` (normalize, stopwords, stemming) |
| Intent classification  | `src/lib/nlp.js` `classify()` (banking actions + Q&A dataset similarity) |
| Entity extraction      | `src/lib/nlp.js` `extractEntities()` (amounts, account numbers) |
| Context reset          | `src/lib/bot.js` (say "bye" or start a new chat) |
| `account` table        | Admin → Customer registration / Customer list |
| `Qto_answer` table     | Admin → Questions & answers |

| Synopsis feature       | Where |
|------------------------|-------|
| Bill payment + status  | `bot.js` bill flow, `db.js` `payBill()` / `paymentStatus()` (Processing → Success after 90 s) |
| OTP / 2-step security  | `bot.js` `issueOtp()` — 6-digit code, 5 min expiry, 3 tries, 2 resends; shown as a simulated SMS |
| Loan eligibility       | `src/lib/loan.js` (FOIR + EMI formula, per-loan limits, age and income rules) |
| Personalised advice    | `src/lib/insights.js` (30-day spending by category + saving tips) |
| Change password        | Customer header → Password, or ask the bot |
| Multilingual           | `src/lib/i18n.js` + Tamil lexicon in `nlp.js`; type in Tamil or switch EN / த |
| Fraud detection        | `src/lib/fraud.js` (risk score) → warning to customer, Admin → Fraud alerts |

Customers can check balance, see a mini statement, transfer money (confirm +
OTP), pay bills and track their status, check loan eligibility, get a spending
summary, block a lost card, change their password and ask any question in the
admin-maintained dataset — in English or Tamil. Risky transfers show a
security warning and raise an admin alert; a burst of transfers is stopped.
Questions the bot can't answer show up under Admin → Unanswered queries,
where one click turns them into new answers (with an optional Tamil answer).

Try: "pay my electricity bill", "check my loan eligibility", "where did my
money go", "send 80000 to 12345" (high-risk warning), "இருப்பு எவ்வளவு".

The OTP is not sent to a real phone: it appears as an SMS notification inside
the chat. Voice input needs Chrome or Edge (Web Speech API); Tamil speech
needs a Tamil voice installed on the device.

## Shared database (Neon Postgres) and hosting (Vercel)

When the app is hosted, every browser shares one database instead of each keeping its own copy:

- The files in `api/` are Vercel serverless functions. They connect to Neon with `@neondatabase/serverless`
  using `DATABASE_URL` (the Vercel ↔ Neon integration sets this; prefixed names such as `NEON_DATABASE_URL` also work).
- `api/session.js` signs people in and out. The browser gets a random token that is valid for 12 hours.
- `api/state.js` answers only with that token. An admin gets everything except passwords; a customer gets their own
  account and sends single actions (`server/ops.js`) that the server checks and carries out.
- Passwords are stored hashed. An account that still has a plain password is converted the next time it signs in.
- `server/state.js` creates the tables (in their own `fsb` schema) on first use and reads/writes them:
  `account`, `transactions`, `qto_answer`, `unanswered_query`, `bills`, `fraud_alerts`, plus `app_meta`
  (a revision number used so two people saving at once cannot overwrite each other).
- `src/lib/sync.js` loads the shared data after sign-in, saves every change, and checks for other
  people's changes every 8 seconds while the tab is visible.
- The first sign-in on an empty database fills it with the demo data.
- With plain `npm run dev` there is no `/api`, so the app keeps working on its own in the browser, as before.

Run the database tests against a local Postgres:

```bash
createdb fsb_test && TEST_DATABASE_URL=postgres:///fsb_test npm test
```

> Demo only: the admin and demo passwords above are public. Set `FSB_ADMIN_PASSWORD` in Vercel to replace the
> built-in admin password, and don't put real customer data in it.
