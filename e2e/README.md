# Browser walk-through (e2e)

Drives both apps the way people use them, in headless Chromium, with a screenshot of each key screen. It covers
the whole credit path on a fresh database:

| Script | What it does |
|---|---|
| `t16-staff-pages.mjs` | Run after the others: for each development staff member, every page in their menu (built from the permission matrix) and the first item of each list opens without an API error, a script error or overflow at 1280 px |
| `t0-phone-fit.mjs` | Run after the others: every applicant page at phone width (390 px) must fit the screen — a wider page makes phones zoom out |
| `t1.mjs` | Applicant (phone size): login with OTP, national code, create the company, purpose, KYB with an introduction letter, submit with OTP |
| `t2.mjs` | Compliance officer (staff app): KYB review and approval |
| `t3.mjs` | Applicant: bank account (OTP), a guarantee request letter signed with OTP (this opens the case, doc 09 S6), all 9 form sections, three years of figures, every document slot, case submitted with OTP |
| `t4.mjs` | Analyst: document and form review, a figure corrected and locked, visit proposed; applicant confirms; technical expert reports and records originals; analyst scores (live preview) and sends; fund manager approves with OTP; applicant sees the limit |
| `t6.mjs` | Credit manager assigns the case; fund manager grants a fee exemption and adjusts the limit (live preview, OTP); applicant sees the revised limit |
| `t7.mjs` | Support ticket both ways; analyst writes to the company and an internal note on a document (the company must not see the note); inquiry; existing guarantee added and released; held-deposits page |
| `t8.mjs` | Members and devices; a held deposit (simulated through the development-only route) credited by compliance; rate policy and scoring method published with OTP; operations page. With `SHOTS_DIR` set it also saves phone and desktop screenshots |
| `t9-services.mjs` | Applicant (phone size, doc 09): home v2, facilities hub, the Ghazal inquiry, the guarantee letter after the limit and its worksheet (the fund's form, a document, sent with OTP), an investment request, the assets tab |
| `t5.mjs` | Applicant: investment request; the fund manager selects it for crowdfunding (staff «درخواست‌های سرمایه‌گذاری»); crowdfunding application (5 steps, evidence of start) submitted with OTP; analyst screens it and runs the limit check |
| `t5b-offering.mjs` | Fund manager records the committee's approval; tokenisation officer prepares the offering terms (keep what is raised) and sends them; fund manager publishes (doc 09 S14–S15) |
| `RUN=investor t1.mjs`, `RUN=investor t2.mjs` | A second company, registered and approved (kept in `run-investor.json`) |
| `t10-invest.mjs` | The second company's deposit (credited by compliance), opportunities, subscribe and approve with OTP (money reserved), the assets tab; the project company sees only the amount raised; the fund manager sees the subscription |
| `t12-fund-services.mjs` | Fund panel (doc 09 S25–S26): the analyst records Ghazal and opens routes; the guarantee from t9 through screening, limit check and visit; the fund manager's committee; the contract steps, deposit and issue; the credit manager completes; the fund manager changes a rate with OTP and the company sees it |
| `t13-consultation.mjs` | Consultation (doc 09 S27): the company books a day and an hour on the Solar Hijri calendar; the analyst confirms with a message; the fund manager adds a holiday; the company sees the confirmation |
| `t14-vp.mjs` | VP letter (doc 09 S28): the analyst registers it for the investor company; the company sends the short case with OTP; approved; the improver named and accepted; the company starts the request at the worksheet |
| `t18-contracts.mjs` | Doc 10: contract settings; an internal facility with a multiple-use contract from the letter to the payout, its second payment stage (returned once), ending the rest, the late instalment, calling the debt, new dates, a forgiven penalty and settlement from the wallet; a guarantee under its own multiple-use contract and a second one from its ceiling; registers, a returned guarantee, ticket files both ways, the messages tab |
| `t20-flexible.mjs` | A facility with the profit every three months and the principal at the end, an instalment paid by bank transfer and confirmed by the finance manager, and a new facility whose payout settles part of the old debt |
| `t21-contract-types.mjs` | The contract library: a credit-line type copied from another, edited on the page and in Word, its rules, returned once, approved with OTP, made the default; a second type offered to the committee |
| `t22-contract-text.mjs` | One company's contract: a locked amount refused, a clause added, the approver's difference; the access check, a role made from the auditor, a permission that brings its page |
| `t23-addenda.mjs` | An addendum of a signed contract: a clause replaced, one added, new instalments; returned, approved, declined, a second one signed on both sides, and the loan follows it |
| `t24-fields.mjs` | Fields: digits typed on a Latin keyboard show in Persian and are sent as Latin; the date in three boxes (typed in a row, with slashes, pasted, wrong) |
| `t19-debt.mjs` | Debt purchase: scoring, committee, rate, two cheques with images, one fixed, the contract, signing, the payout of the price, and the cheques collected or bounced (waits a minute for the code's resend time) |
| `crowd-contract.mjs` | Run by t5b before publishing: the contract of a crowdfunding application, from the fund manager's numbers to signing in person |
| `t17-withdrawal.mjs` | Withdrawals (D24): the investor company adds a verified account, requests and approves (OTP) a withdrawal; finance queues and sends it (OTP); the mock bank pays (`dev/cobank/settle`, development only); both sides see it completed. Needs `BANK_COOLING_OFF_HOURS=0`, which `run-all.sh` sets |
| `t15-access.mjs` | Staff administration (doc 09 S29): the fund manager adds a person, makes a custom role, records a substitute with the letter (the substitute sees the banner), views chains and rules, ends the substitution |
| `t11-issuance.mjs` | The chain queue run; the fund manager closes early and confirms issuance; token and units on-chain; finance prepares the disbursement, the fund manager approves, finance sends; the project company repays part from its wallet with OTP; the investor sees its units (doc 09 S17–S19) |

## Run

One command — builds, starts the API on a fresh in-memory database and both apps, runs every script in order, stops
everything, and stops at the first failure with the tail of its output (about 9 minutes):

```bash
cd e2e && npm install && npx playwright install chromium   # once
npm run full              # or ./run-all.sh;  SKIP_BUILD=1 reuses the last build
```

It refuses to start while something else holds ports 3000–3002 (an old API would answer with old code). By hand:

```bash
# 1. API in development mode on an in-memory database, logging OTPs to a file the scripts read
cd apps/api
APP_ENV=development DATABASE_URL=pglite: \
DEV_STAFF="09350000001:analyst,finance_officer;09350000002:fund_manager,technical_expert;09350000003:compliance_officer,super_admin;09350000004:credit_manager;09350000005:tokenisation_officer;09350000006:finance_manager;09350000007:finance_officer" \
DEV_FUND_BALANCE=10000000000000 BANK_COOLING_OFF_HOURS=0 \
npm run dev > /tmp/tp-api.log 2>&1 &

# 2. Both apps (build once, then start)
npm run build -w @tp/web && npm run start -w @tp/web &      # :3001
npm run build -w @tp/admin && npm run start -w @tp/admin &  # :3002

# 3. The walk-through
cd e2e && npm install && npx playwright install chromium
npm test                       # screenshots in /tmp/tp-e2e/shots
```

`t1` also fills the company facts (sales, knowledge-based status, province). Set `CHROME_PATH` to use an installed Chromium
instead of Playwright's own. `npm test` runs them in this order: t1–t5, t5b, the investor's t1 and t2, t10, t11, t6–t9, t12, t13, t14, t18, t19, t20, t21, t22, t23, t24, t15, t17, t16, t0.

Each run uses a new company and new mobile numbers. Settings: `API_LOG` (default `/tmp/tp-api.log`), `E2E_DIR`
(default `/tmp/tp-e2e`), `WEB_URL`, `ADMIN_URL`. Run the scripts in order: each continues from the previous one (`npm test` runs them in order against servers you started).
The API throttles login codes, so the scripts log in once per user and reuse the saved session.
