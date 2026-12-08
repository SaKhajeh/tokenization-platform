# apps/web — applicant and investor app (PWA)

Next.js 16 (app router), Farsi RTL, Vazirmatn, Persian digits, Jalali dates; mobile-first (390 px) with a side rail
from 1024 px. Screens follow UX spec §4 (A-*); the credit-case screens follow doc 07 §11. Design system: `packages/ui`;
API client and hooks: `packages/client`. The browser only talks to this app's origin: `/api/v1/*` is proxied to the
API (`API_URL`, default `http://localhost:3000`).

| Route | Screen |
|---|---|
| `/login` | OTP login / sign-up (A-02, A-03) |
| `/onboarding` | National code (Shahkar), create the company, purpose, company facts (A-04, A-05, A-05b; doc 09) |
| `/kyb` | Company verification: registry record, contact details, documents, submit with OTP (A-07 … A-08) |
| `/` | Home v2 (doc 09 S10): one next step, four tiles (facilities, guarantee, investment, consultation), requests in progress, help |
| `/services`, `/services/[service]` | Facilities hub with the journey; one page per service (seven routes and the guarantee) |
| `/services/inquiry` | The Ghazal inquiry and its result; reassessment |
| `/services/requests/[id]` | Request letter (amount, offered collateral, preview, OTP signature), state, short-limit options, history; the worksheet wizard, the review tracker, the committee's decision and the commitments (doc 09 S21–S24) |
| `/services/invest`, `/services/consult`, `/services/vp`, `/services/faq` | Investment requests; consultation booking on the Solar Hijri calendar (doc 09 S27); VP letters (short case, improver, start the request; doc 09 S28); frequent questions |
| `/requests` | All service requests |
| `/opportunities`, `/opportunities/[code]` | Investment opportunities: offerings, subscribe, approve with OTP, cancel (doc 09 S16) |
| `/account` | Company facts (sales, knowledge-based status, province, field, email, how they heard) |
| `/bank` | Bank accounts: add with OTP, default, remove (A-09) |
| `/wallet` | «دارایی»: balances, deposit by payment ID, withdrawals (prepare → approve with OTP), statement, investments: units, minting, subscriptions, payouts (A-20 … A-26) |
| `/financing` | Credit case, crowdfunding applications and repayments from the wallet (A-40; doc 09 S19) |
| `/case` | Credit case home: progress, blockers in plain Farsi, fee, submit, site visit (A-70) |
| `/case/form/[section]` | The 9 sections of the information form, live completeness check (A-71) |
| `/case/financials` | Three years of figures in million rials, automatic totals and balance check (A-72) |
| `/case/documents` | The checklist: one slot per person / year / location / bank account; the fund's form for 1-2; review notes and the conversation with the fund per document (A-73) |
| `/limit` | Credit limit, validity, usage, ceilings with other collateral, the fund's note (A-74) |
| `/applications/new`, `/applications/[id]` | Crowdfunding application wizard (5 steps; only after the fund opens crowdfunding) and tracker (A-42 … A-44) |
| `/tickets`, `/tickets/[id]` | Support tickets: new, conversation, close |
| `/more`, `/notifications` | Organisation, members and invitations, account, sign out; notifications |

Not built yet (no backend): offerings, subscriptions, portfolio, the public fund site (W-*).

```bash
npm run dev -w @tp/web      # :3001 (the API on :3000)
npm run build -w @tp/web && npm run start -w @tp/web
```
